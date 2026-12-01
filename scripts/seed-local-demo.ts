// Explicit development fixture; never call as part of production bootstrap.
import { PrismaClient } from '@prisma/client';
import { randomBytes, scryptSync } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const prisma = new PrismaClient();
const state = resolve(process.cwd(), '.local');
const credentialPath = resolve(state, 'demo-accounts.json');
const hash = (password: string) => { const salt = randomBytes(16).toString('hex'); return `scrypt$${salt}$${scryptSync(password, salt, 64).toString('hex')}`; };
async function main() {
  if (process.env.ALLOW_LOCAL_DEMO_SEED !== 'yes' || !process.env.DATABASE_URL?.includes('@127.0.0.1:55432/')) throw new Error('This fixture is restricted to the isolated local development database');
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { slug: process.env.BOOTSTRAP_TENANT_SLUG } });
  await mkdir(state, { recursive: true, mode: 0o700 });
  let accounts: Record<string, { email: string; password: string }> = {};
  try { accounts = JSON.parse(await readFile(credentialPath, 'utf8')).accounts; } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  const now = new Date();
  const company = await prisma.orgUnit.upsert({ where: { tenantId_code: { tenantId: tenant.id, code: 'LOCAL-HQ' } }, create: { tenantId: tenant.id, code: 'LOCAL-HQ', name: 'Northstar 本地开发企业', type: 'COMPANY' }, update: {} });
  const department = await prisma.orgUnit.upsert({ where: { tenantId_code: { tenantId: tenant.id, code: 'LOCAL-RD' } }, create: { tenantId: tenant.id, parentId: company.id, code: 'LOCAL-RD', name: '产品研发部', type: 'DEPARTMENT' }, update: {} });
  const job = await prisma.job.upsert({ where: { tenantId_code: { tenantId: tenant.id, code: 'LOCAL-ENGINEER' } }, create: { tenantId: tenant.id, code: 'LOCAL-ENGINEER', title: '软件工程师' }, update: {} });
  if (!await prisma.jobVersion.count({ where: { tenantId: tenant.id, jobId: job.id } })) await prisma.jobVersion.create({ data: { tenantId: tenant.id, jobId: job.id, title: job.title, description: '', validFrom: now, reason: 'Explicit local development fixture' } });
  const position = await prisma.position.upsert({ where: { tenantId_code: { tenantId: tenant.id, code: 'LOCAL-RD-POS' } }, create: { tenantId: tenant.id, orgUnitId: department.id, jobId: job.id, code: 'LOCAL-RD-POS', title: '研发工程师', maxOccupants: 5 }, update: {} });
  if (!await prisma.positionVersion.count({ where: { tenantId: tenant.id, positionId: position.id } })) await prisma.positionVersion.create({ data: { tenantId: tenant.id, positionId: position.id, orgUnitId: department.id, jobId: job.id, title: position.title, allowMultipleHolders: true, validFrom: now, reason: 'Explicit local development fixture' } });
  if (!await prisma.positionCapacity.count({ where: { tenantId: tenant.id, positionId: position.id } })) await prisma.positionCapacity.create({ data: { tenantId: tenant.id, positionId: position.id, approvedHc: 5, approvedFte: 5, validFrom: now, reason: 'Explicit local development fixture' } });
  for (const key of ['manager', 'approver']) {
    const email = `${key}@northstar.local`;
    const existing = await prisma.user.findUnique({ where: { tenantId_email: { tenantId: tenant.id, email } } });
    if (existing && !accounts[key]) throw new Error(`Account ${key} already exists without its development credential file; refusing to reset it`);
    if (!accounts[key]) accounts[key] = { email, password: randomBytes(24).toString('base64url') };
    const user = existing ?? await prisma.user.create({ data: { tenantId: tenant.id, email, displayName: key === 'manager' ? '研发主管（本地）' : 'HC审批人（本地）', passwordHash: hash(accounts[key].password) } });
    const permissions = key === 'manager' ? ['hc.read', 'hc.create', 'hc.submit', 'workflows.instances.read'] : ['hc.read', 'hc.approve', 'workflows.instances.read', 'workflows.tasks.read_self', 'workflows.tasks.decide'];
    const role = await prisma.role.upsert({ where: { tenantId_code: { tenantId: tenant.id, code: `local_${key}` } }, create: { tenantId: tenant.id, code: `local_${key}`, name: `本地${key}`, dataScope: 'ORG_SUBTREE' }, update: {} });
    await prisma.rolePermission.createMany({ data: permissions.map(permissionCode => ({ tenantId: tenant.id, roleId: role.id, permissionCode })), skipDuplicates: true });
    await prisma.roleOrgScope.upsert({ where: { tenantId_roleId_orgUnitId: { tenantId: tenant.id, roleId: role.id, orgUnitId: department.id } }, create: { tenantId: tenant.id, roleId: role.id, orgUnitId: department.id }, update: {} });
    await prisma.userRole.upsert({ where: { tenantId_userId_roleId: { tenantId: tenant.id, userId: user.id, roleId: role.id } }, create: { tenantId: tenant.id, userId: user.id, roleId: role.id }, update: {} });
    if (key === 'manager') {
      const employee = await prisma.employee.upsert({ where: { tenantId_employeeNo: { tenantId: tenant.id, employeeNo: 'LOCAL-M001' } }, create: { tenantId: tenant.id, userId: user.id, employeeNo: 'LOCAL-M001', fullName: user.displayName, orgUnitId: department.id, positionId: position.id, status: 'ACTIVE' }, update: {} });
      if (!await prisma.employmentAssignment.count({ where: { tenantId: tenant.id, employeeId: employee.id } })) await prisma.employmentAssignment.create({ data: { tenantId: tenant.id, employeeId: employee.id, positionId: position.id, kind: 'PRIMARY', validFrom: now, workloadFte: 1, hcUnits: 1, reason: 'Explicit local development fixture' } });
    }
  }
  const isolatedTenant = await prisma.tenant.upsert({ where: { slug: 'local-isolation-probe' }, create: { slug: 'local-isolation-probe', name: 'Local isolation test fixture' }, update: {} });
  await prisma.orgUnit.upsert({ where: { tenantId_code: { tenantId: isolatedTenant.id, code: 'ISOLATION-ONLY' } }, create: { tenantId: isolatedTenant.id, code: 'ISOLATION-ONLY', name: '隔离探针组织', type: 'COMPANY' }, update: {} });
  await prisma.user.upsert({ where: { tenantId_email: { tenantId: isolatedTenant.id, email: 'isolation-probe@northstar.local' } }, create: { tenantId: isolatedTenant.id, email: 'isolation-probe@northstar.local', displayName: 'Isolation probe', passwordHash: hash(randomBytes(32).toString('hex')) }, update: {} });
  const admin = { email: process.env.BOOTSTRAP_ADMIN_EMAIL!, password: process.env.BOOTSTRAP_ADMIN_PASSWORD! };
  await writeFile(credentialPath, JSON.stringify({ tenantSlug: tenant.slug, apiBase: 'http://127.0.0.1:4000/api/v1', accounts: { admin, ...accounts } }, null, 2), { mode: 0o600 });
  console.log('Local development fixture is ready. Credentials are in .local/demo-accounts.json (not printed).');
}
main().finally(() => prisma.$disconnect());
