import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'identity-creation-tests.js'));
require('reflect-metadata');
const { PeopleService } = require(path.join(build, 'people/people.service.js'));
const { DepartmentManagementService } = require(path.join(build, 'people/department-management.service.js'));
const tenantId = randomUUID(), legalEntityId = randomUUID(), operatingUnitId = randomUUID();
const actor = { tenantId, userId: randomUUID(), roles: [{ dataScope: 'TENANT', permissionCodes: ['organization.create'] }] };
const input = { code: 'NEW', name: 'New', type: 'COMPANY', reason: 'Identity binding', legalEntityId, operatingUnitId };
function fixture() {
  const organizations = [], versions = [], audits = [];
  const identities = [{ id: legalEntityId, tenantId, kind: 'LEGAL_ENTITY', code: 'LEGAL', version: 1 }, { id: operatingUnitId, tenantId, kind: 'OPERATING_UNIT', code: 'OPS', version: 1 }];
  const identityVersions = identities.map(identity => ({ id: randomUUID(), tenantId, identityId: identity.id, name: identity.code, active: true, validFrom: new Date('2020-01-01'), validTo: null, recordedTo: null }));
  const tx = {
    orgUnit: { findMany: async () => organizations, create: async ({ data }) => { const row = { id: randomUUID(), ...data }; organizations.push(row); return row; } },
    orgUnitVersion: { findMany: async () => versions, create: async ({ data }) => { const row = { validTo: null, ...data }; versions.push(row); return row; } },
    costCenter: { findMany: async () => [] },
    organizationIdentity: { findFirst: async ({ where }) => identities.find(identity => identity.id === where.id && identity.tenantId === where.tenantId && (!where.kind || identity.kind === where.kind)) ?? null },
    organizationIdentityVersion: { findMany: async ({ where }) => identityVersions.filter(version => version.identityId === where.identityId) },
    auditLog: { create: async ({ data }) => audits.push(data) },
  };
  const prisma = { $transaction: async fn => fn(tx) };
  return { people: new PeopleService(prisma), departments: new DepartmentManagementService(prisma), identities, identityVersions, organizations, versions, audits, tx };
}
test('both organization creation entries retain explicit identity IDs in master and version', async () => {
  for (const entry of ['people', 'departments']) {
    const f = fixture();
    const result = await f[entry][entry === 'people' ? 'createOrgUnit' : 'create'](actor, input);
    assert.equal(result.legalEntityId, legalEntityId);
    assert.equal(result.operatingUnitId, operatingUnitId);
    assert.equal(f.versions[0].legalEntityId, legalEntityId);
    assert.equal(f.versions[0].operatingUnitId, operatingUnitId);
  }
});
test('invalid kind, foreign identity and future coverage gaps reject before organization writes', async () => {
  for (const entry of ['people', 'departments']) for (const mutate of [f => { f.identities[0].kind = 'OPERATING_UNIT'; }, f => { f.identities[0].tenantId = randomUUID(); }, f => { f.identityVersions[0].validTo = new Date('2099-01-01'); }]) {
    const f = fixture(); mutate(f);
    await assert.rejects(f[entry][entry === 'people' ? 'createOrgUnit' : 'create'](actor, input));
    assert.equal(f.organizations.length, 0);
    assert.equal(f.versions.length, 0);
    assert.equal(f.audits.length, 0);
  }
});
test('identity configuration cannot borrow tenant scope from an unrelated permission', async () => {
  const narrow = { ...actor, roles: [{ dataScope: 'ORG_SUBTREE', orgUnitIds: [], permissionCodes: ['organization.create'] }, { dataScope: 'TENANT', permissionCodes: ['directory.read'] }] };
  for (const entry of ['people', 'departments']) {
    const f = fixture();
    await assert.rejects(f[entry][entry === 'people' ? 'createOrgUnit' : 'create'](narrow, { ...input, legalEntityId: null, operatingUnitId: null }), e => e.getStatus() === 403);
    assert.equal(f.organizations.length, 0);
  }
});
test('import validates every identity before writing any row and retains nullable explicit assignments', async () => {
  const f = fixture();
  const { reason, ...row } = input;
  const result = await f.departments.import(actor, { reason: 'Import identities', rows: [row] });
  assert.equal(result.createdCount, 1);
  assert.equal(f.organizations[0].legalEntityId, legalEntityId);
  assert.equal(f.versions[0].operatingUnitId, operatingUnitId);
  const g = fixture();
  await assert.rejects(g.departments.import(actor, { reason: 'Atomic import', rows: [{ code: 'FIRST', name: 'First', type: 'COMPANY' }, { code: 'BAD', name: 'Bad', type: 'COMPANY', legalEntityId: operatingUnitId }] }));
  assert.equal(g.organizations.length, 0); assert.equal(g.versions.length, 0); assert.equal(g.audits.length, 0);
});
test('omitted or explicit null identity references stay unknown without querying identity DAOs', async () => {
  for (const entry of ['people', 'departments']) for (const references of [{}, { legalEntityId: null, operatingUnitId: null }]) {
    const f = fixture();
    delete f.tx.organizationIdentity;
    delete f.tx.organizationIdentityVersion;
    const { legalEntityId: unusedLegal, operatingUnitId: unusedOperating, ...plain } = input;
    const result = await f[entry][entry === 'people' ? 'createOrgUnit' : 'create'](actor, { ...plain, ...references });
    assert.equal(result.legalEntityId, null); assert.equal(result.operatingUnitId, null);
  }
});
test('a child does not inherit its administrative parent identity', async () => {
  for (const entry of ['people', 'departments']) {
    const f = fixture(), parentId = randomUUID();
    f.organizations.push({ id: parentId, tenantId, code: 'PARENT', type: 'COMPANY', legalEntityId });
    f.versions.push({ orgUnitId: parentId, parentOrgUnitId: null, type: 'COMPANY', active: true, validFrom: new Date('2020-01-01'), validTo: null, legalEntityId });
    const result = await f[entry][entry === 'people' ? 'createOrgUnit' : 'create'](actor, { code: 'CHILD', name: 'Child', type: 'DEPARTMENT', parentId, reason: 'Explicit unknown' });
    assert.equal(result.legalEntityId, null); assert.equal(result.operatingUnitId, null);
    assert.equal(f.versions[1].legalEntityId, null);
  }
});
