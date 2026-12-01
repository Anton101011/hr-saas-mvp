/* Opt-in, local-only consistent backup and disposable database restore drill. */
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { promises: files } = fs;
const { createRequire } = require('node:module');
const { randomUUID, createHash } = require('node:crypto');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const secrets = [];
function safe(value) {
  let text = String(value);
  for (const secret of secrets.filter(Boolean)) text = text.split(secret).join('[redacted]');
  return text.replace(/postgres(?:ql)?:\/\/[^\s]+/g, '[database redacted]').replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[token redacted]').slice(0, 1600);
}
function milestone(label) { console.log(`MILESTONE: ${label} PASS`); }
async function restoreCostConstraintProbe(restored) {
  async function fixture(tx, tenantId, balanced) {
    const employeeId = randomUUID(), orgUnitId = randomUUID(), positionId = randomUUID();
    await tx.tenant.create({ data: { id: tenantId, slug: `restore-cost-${tenantId}`, name: 'Restore constraint probe' } });
    const requester = await tx.user.create({ data: { tenantId, email: 'restore-probe@example.invalid', displayName: 'Restore probe', passwordHash: 'synthetic-probe-only' } });
    await tx.orgUnit.create({ data: { id: orgUnitId, tenantId, type: 'COMPANY', code: 'PROBE', name: 'Probe organization' } });
    await tx.position.create({ data: { id: positionId, tenantId, orgUnitId, code: 'PROBE', title: 'Probe position' } });
    await tx.employee.create({ data: { id: employeeId, tenantId, employeeNo: 'PROBE', fullName: 'Probe employee', orgUnitId, positionId } });
    const change = await tx.organizationChange.create({ data: { tenantId, requestedById: requester.id, kind: 'COST_ALLOCATION', payload: { resourceId: employeeId }, effectiveAt: new Date('2026-01-01T00:00:00Z'), reason: 'Restore constraint execution probe' } });
    const profile = await tx.employeeCostAllocationProfile.create({ data: { tenantId, employeeId } });
    const allocation = await tx.employeeCostAllocation.create({ data: { tenantId, employeeId, profileId: profile.id, versionNo: 1, changeId: change.id, validFrom: new Date('2026-01-01T00:00:00Z'), reason: 'Restore constraint execution probe' } });
    if (!balanced) return allocation;
    for (const [index, basisPoints] of [6000, 4000].entries()) {
      const center = await tx.costCenter.create({ data: { tenantId, code: `PROBE-${index}`, name: `Probe center ${index}`, active: true } });
      await tx.employeeCostAllocationLine.create({ data: { tenantId, allocationId: allocation.id, costCenterId: center.id, basisPoints, codeSnapshot: center.code, nameSnapshot: center.name } });
    }
    return allocation;
  }
  const invalidTenantId = randomUUID();
  let invalidCallbackCompleted = false;
  await assert.rejects(restored.$transaction(async tx => {
    await fixture(tx, invalidTenantId, false);
    invalidCallbackCompleted = true;
  }), error => /10000/.test(String(error.message)), 'Restored deferred cost constraint must reject an empty allocation at commit');
  assert.ok(invalidCallbackCompleted, 'Empty allocation must reach commit before deferred validation fails');
  assert.equal(await restored.tenant.count({ where: { id: invalidTenantId } }), 0, 'Deferred failure must roll back every fixture row');
  const validTenantId = randomUUID();
  const allocation = await restored.$transaction(tx => fixture(tx, validTenantId, true));
  const lines = await restored.employeeCostAllocationLine.findMany({ where: { tenantId: validTenantId, allocationId: allocation.id } });
  assert.equal(lines.length, 2);
  assert.equal(lines.reduce((sum, line) => sum + line.basisPoints, 0), 10000);
  await assert.rejects(restored.employeeCostAllocationLine.update({ where: { id: lines[0].id }, data: { nameSnapshot: 'Forbidden snapshot mutation' } }), error => /immutable/.test(String(error.message)), 'Restored cost line immutability trigger must execute');
  assert.equal((await restored.employeeCostAllocationLine.findUniqueOrThrow({ where: { id: lines[0].id } })).nameSnapshot, lines[0].nameSnapshot);
}
async function run() {
  const dependencyRoot = [path.join(root, '.local/runtime'), '/tmp/hr-org-tools'].find(directory => fs.existsSync(path.join(directory, 'node_modules/@prisma/client/package.json')));
  assert.ok(dependencyRoot, 'Local Prisma runtime dependencies are required');
  const runtimeRequire = createRequire(path.join(dependencyRoot, 'backup-loader.cjs'));
  runtimeRequire('dotenv').config({ path: path.join(root, '.env'), quiet: true });
  secrets.push(process.env.DATABASE_URL, process.env.JWT_ACCESS_SECRET);
  assert.equal(process.env.ALLOW_LOCAL_BACKUP_RESTORE, 'yes', 'Set ALLOW_LOCAL_BACKUP_RESTORE=yes to authorize the local backup/restore drill');
  const sourceUrl = new URL(process.env.DATABASE_URL);
  const sourceDatabase = decodeURIComponent(sourceUrl.pathname.slice(1));
  assert.ok(['postgres:', 'postgresql:'].includes(sourceUrl.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(sourceUrl.hostname) && sourceUrl.port === '55432' && sourceDatabase === 'northstar_hr', 'Backup drill requires loopback PostgreSQL55432 database northstar_hr');
  const sourcePassword = decodeURIComponent(sourceUrl.password); secrets.push(sourcePassword);
  const postgresBin = process.env.POSTGRES_BIN || '/opt/homebrew/opt/postgresql@16/bin';
  assert.ok(path.isAbsolute(postgresBin), 'POSTGRES_BIN must be an absolute directory');
  for (const executable of ['pg_dump', 'pg_restore', 'createdb', 'dropdb']) await files.access(path.join(postgresBin, executable), fs.constants.X_OK);
  const childEnvironment = database => ({ ...process.env, PGHOST: sourceUrl.hostname.replace(/^\[|\]$/g, ''), PGPORT: sourceUrl.port, PGUSER: decodeURIComponent(sourceUrl.username), PGPASSWORD: sourcePassword, PGDATABASE: database, PGCONNECT_TIMEOUT: '5' });
  function command(executable, args, database) {
    return new Promise((resolve, reject) => {
      const child = spawn(path.join(postgresBin, executable), args, { env: childEnvironment(database), stdio: ['ignore', 'pipe', 'pipe'] });
      let stderr = '';
      child.stdout.resume();
      child.stderr.on('data', chunk => { if (stderr.length < 20000) stderr += chunk.toString(); });
      child.once('error', error => reject(new Error(`${executable} could not start: ${safe(error.message)}`)));
      child.once('close', code => code === 0 ? resolve() : reject(new Error(`${executable} failed (${code}): ${safe(stderr)}`)));
    });
  }
  const { PrismaClient, Prisma } = runtimeRequire('@prisma/client');
  const source = new PrismaClient({ datasources: { db: { url: sourceUrl.href } } });
  let restored;
  const runId = randomUUID().replace(/-/g, '').slice(0, 12);
  const restoredDatabase = `northstar_restore_${runId}`;
  assert.match(restoredDatabase, /^northstar_restore_[0-9a-f]{12}$/);
  assert.notEqual(restoredDatabase, sourceDatabase);
  let createdDatabase = false, backupCreated = false, failure;
  const directory = path.join(root, '.local/backups');
  await files.mkdir(directory, { recursive: true, mode: 0o700 });
  const directoryInfo = await files.lstat(directory);
  assert.ok(directoryInfo.isDirectory() && !directoryInfo.isSymbolicLink(), 'Backup directory must be a real local directory');
  await files.chmod(directory, 0o700);
  const basename = `northstar_hr_${new Date().toISOString().replace(/[:.]/g, '-')}_${runId}`;
  const dumpFile = path.join(directory, `${basename}.dump`), manifestFile = path.join(directory, `${basename}.manifest.json`);
  const manifest = { formatVersion: 1, environment: 'local-development', sourceDatabase, restoredDatabase, startedAt: new Date().toISOString(), status: 'STARTED' };
  const modelNames = Prisma.dmmf.datamodel.models.map(model => model.name).sort();
  async function evidence(client) {
    const counts = {};
    for (const name of modelNames) counts[name] = await client[name[0].toLowerCase() + name.slice(1)].count();
    const constraints = await client.$queryRaw`SELECT conname AS name, contype AS type, pg_get_constraintdef(oid, true) AS definition FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY conname, contype, pg_get_constraintdef(oid, true)`;
    const roleActive = await client.$queryRaw`SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'Role' AND column_name = 'active'`;
    assert.equal(roleActive.length, 1, 'Role.active must exist');
    assert.equal(roleActive[0].data_type, 'boolean'); assert.equal(roleActive[0].is_nullable, 'NO'); assert.equal(roleActive[0].column_default, 'true');
    assert.ok(constraints.some(constraint => constraint.name === 'assignment_no_duplicate_position_period' && constraint.type === 'x'), 'Assignment period exclusion constraint must exist');
    for (const type of ['p', 'f', 'c', 'x']) assert.ok(constraints.some(constraint => constraint.type === type), `Expected PostgreSQL constraint type ${type}`);
    const uniqueIndexes = await client.$queryRaw`SELECT indexname AS name, indexdef AS definition FROM pg_indexes WHERE schemaname = 'public' AND indexdef LIKE 'CREATE UNIQUE INDEX%' ORDER BY indexname`;
    assert.ok(uniqueIndexes.some(index => index.name === 'Role_tenantId_code_key'), 'Tenant role code unique index must be restored');
    const statusTriggers = await client.$queryRaw`SELECT tgname AS name, pg_get_triggerdef(oid) AS definition FROM pg_trigger WHERE tgrelid = 'public."Employee"'::regclass AND NOT tgisinternal ORDER BY tgname`;
    assert.ok(statusTriggers.some(trigger => /status/i.test(trigger.name + trigger.definition)), 'Employee status history trigger must be restored');
    const userTriggers = await client.$queryRaw`SELECT c.relname AS table_name, t.tgname AS name, t.tgenabled AS enabled, pg_get_triggerdef(t.oid, true) AS definition, pg_get_functiondef(t.tgfoid) AS function_definition FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relnamespace = 'public'::regnamespace AND NOT t.tgisinternal ORDER BY c.relname, t.tgname`;
    for (const name of ['organization_identity_immutable', 'organization_identity_version_immutable', 'org_unit_identity_kinds', 'org_unit_version_identity_kinds']) assert.ok(userTriggers.some(trigger => trigger.name === name && trigger.enabled !== 'D'), `Identity trigger must be present and enabled: ${name}`);
    for (const name of ['cost_allocation_header_immutable_trigger', 'cost_allocation_line_immutable_trigger', 'cost_allocation_header_complete_trigger', 'cost_allocation_line_complete_trigger']) assert.ok(userTriggers.some(trigger => trigger.name === name && trigger.enabled !== 'D'), `Cost allocation trigger must be present and enabled: ${name}`);
    return { counts, roleActive, constraints, uniqueIndexes, statusTriggers, userTriggers };
  }
  try {
    const file = await files.open(dumpFile, 'wx', 0o600); await file.close(); backupCreated = true;
    const result = await source.$transaction(async tx => {
      const rows = await tx.$queryRaw`SELECT pg_export_snapshot() AS snapshot, clock_timestamp() AS captured_at`;
      const snapshotId = rows[0].snapshot;
      assert.match(snapshotId, /^[0-9A-Fa-f-]+$/);
      const sourceEvidence = await evidence(tx);
      manifest.snapshotCapturedAt = rows[0].captured_at.toISOString(); manifest.snapshotId = snapshotId;
      manifest.dumpStartedAt = new Date().toISOString();
      await command('pg_dump', ['--format=custom', '--no-owner', '--no-acl', '--snapshot', snapshotId, '--file', dumpFile], sourceDatabase);
      manifest.dumpCompletedAt = new Date().toISOString();
      return sourceEvidence;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 120000, maxWait: 10000 });
    await files.chmod(dumpFile, 0o600);
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(dumpFile)) hash.update(chunk);
    manifest.dumpFile = path.basename(dumpFile); manifest.dumpSha256 = hash.digest('hex'); manifest.dumpBytes = (await files.stat(dumpFile)).size;
    manifest.modelCounts = result.counts;
    manifest.schemaSha256 = createHash('sha256').update(JSON.stringify({ roleActive: result.roleActive, constraints: result.constraints, uniqueIndexes: result.uniqueIndexes, statusTriggers: result.statusTriggers, userTriggers: result.userTriggers })).digest('hex');
    manifest.constraintCount = result.constraints.length; manifest.uniqueIndexCount = result.uniqueIndexes.length; manifest.employeeStatusTriggerCount = result.statusTriggers.length; manifest.userTriggerCount = result.userTriggers.length;
    assert.ok(manifest.dumpBytes > 0);
    milestone('备份一致性');
    const existing = await source.$queryRaw`SELECT count(*)::int AS count FROM pg_database WHERE datname = ${restoredDatabase}`;
    assert.equal(existing[0].count, 0, 'This run must never replace an existing database');
    await command('createdb', ['--maintenance-db=postgres', '--template=template0', '--encoding=UTF8', restoredDatabase], 'postgres');
    createdDatabase = true;
    await command('pg_restore', ['--exit-on-error', '--no-owner', '--no-acl', '--dbname', restoredDatabase, dumpFile], restoredDatabase);
    const restoredUrl = new URL(sourceUrl.href); restoredUrl.pathname = `/${restoredDatabase}`; secrets.push(restoredUrl.href);
    restored = new PrismaClient({ datasources: { db: { url: restoredUrl.href } } });
    manifest.restoredAt = new Date().toISOString();
    milestone('隔离恢复');
    const comparison = await restored.$transaction(tx => evidence(tx), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 120000, maxWait: 10000 });
    assert.deepEqual(comparison, result, 'Restored model counts, role state column, constraints, user triggers and their functions must match the exported snapshot');
    manifest.restoredModelCounts = comparison.counts;
    milestone('对账');
    await restoreCostConstraintProbe(restored);
    manifest.constraintExecutionPassed = true; manifest.status = 'PASS';
    milestone('恢复后成本约束执行');
  } catch (error) {
    failure = error; manifest.status = 'FAILED'; manifest.error = safe(error.message);
  } finally {
    if (restored) await restored.$disconnect().catch(error => { failure ??= error; });
    if (createdDatabase) {
      try {
        assert.equal(restoredDatabase, `northstar_restore_${runId}`); assert.match(restoredDatabase, /^northstar_restore_[0-9a-f]{12}$/); assert.notEqual(restoredDatabase, sourceDatabase);
        await command('dropdb', ['--if-exists', '--force', '--maintenance-db=postgres', restoredDatabase], 'postgres');
        const remaining = await source.$queryRaw`SELECT count(*)::int AS count FROM pg_database WHERE datname = ${restoredDatabase}`;
        assert.equal(remaining[0].count, 0); manifest.restoredDatabaseRemoved = true;
      } catch (error) { failure = new Error(`${failure ? safe(failure.message) + '; ' : ''}Isolated restore cleanup failed: ${safe(error.message)}`); manifest.restoredDatabaseRemoved = false; }
    }
    manifest.finishedAt = new Date().toISOString(); manifest.elapsedMs = Date.parse(manifest.finishedAt) - Date.parse(manifest.startedAt);
    if (failure) { manifest.status = 'FAILED'; manifest.error = safe(failure.message); }
    if (backupCreated) {
      await files.chmod(dumpFile, 0o600);
      await files.writeFile(manifestFile, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
      console.log(`Backup manifest: ${path.relative(root, manifestFile)}`);
    }
    await source.$disconnect();
  }
  if (failure) throw failure;
}
run().catch(error => { console.error(`Backup/restore drill failed: ${safe(error.message)}`); process.exitCode = 1; });
