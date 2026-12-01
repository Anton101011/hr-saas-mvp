import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'plan-identity-tests.js'));
require('reflect-metadata');
const { normalizePlanOperations } = require(path.join(build, 'people/organization-plan.policy.js'));
const { OrganizationPlanService } = require(path.join(build, 'people/organization-plan.service.js'));
const org = '00000000-0000-4000-8000-000000000001', identity = '00000000-0000-4000-8000-000000000002';
const actor = { tenantId: 'tenant', userId: 'author', roles: [{ dataScope: 'TENANT', permissionCodes: ['organization.read', 'organization.update', 'organization.create'] }] };
const operations = [{ kind: 'ORG_UPDATE', resourceId: org, payload: { legalEntityId: identity, operatingUnitId: null } }];
test('plan accepts existing identity UUIDs and null but never resolves new-subject references', () => {
  assert.equal(normalizePlanOperations(operations)[0].payload.legalEntityId, identity);
  assert.equal(normalizePlanOperations(operations)[0].payload.operatingUnitId, null);
  assert.throws(() => normalizePlanOperations([{ kind: 'ORG_CREATE', clientKey: 'org', payload: { code: 'ORG', name: 'Org', type: 'COMPANY', legalEntityId: '$org' } }]), /UUID/);
});
function fixture(currentIdentity = null) {
  let identityVersion = 1, plan;
  const tx = {
    orgUnit: { findFirst: async () => ({ id: org, code: 'ORG', legalEntityId: currentIdentity }) },
    orgUnitVersion: { findMany: async () => [{ id: 'org-v1', orgUnitId: org, parentOrgUnitId: null, legalEntityId: currentIdentity, validFrom: new Date('2020-01-01'), validTo: null }] },
    organizationIdentity: { findFirst: async () => ({ id: identity, kind: 'LEGAL_ENTITY', code: 'LEGAL', version: identityVersion }) },
    organizationIdentityVersion: { findMany: async () => [{ id: `identity-v${identityVersion}`, identityId: identity, name: `Identity ${identityVersion}`, active: true, versionNo: identityVersion, validFrom: new Date('2020-01-01'), validTo: null, recordedFrom: new Date('2020-01-01'), recordedTo: null }] },
    organizationPlan: { findFirst: async () => plan, create: async ({ data }) => (plan = { id: 'plan', status: 'DRAFT', version: 1, ...data }) },
    auditLog: { create: async () => {} },
  };
  const service = new OrganizationPlanService({ $transaction: async fn => fn(tx) }, { read: async () => ({ units: [{ id: org, legalEntityId: currentIdentity, operatingUnitId: null, legalEntity: currentIdentity ? { id: identity, code: 'LEGAL', name: 'Identity 1' } : null, operatingUnit: null }], positions: [] }) }, {});
  return { service, bump: () => { identityVersion++; }, pending: () => { plan.status = 'PENDING'; }, getPlan: () => plan };
}
test('plan baseline captures referenced identity versions and rejects a changed identity before preview', async () => {
  const f = fixture();
  const plan = await f.service.save(actor, { name: 'Binding', reason: 'Bind existing legal entity', operations });
  assert.ok(JSON.stringify(plan.baseline).includes('identity-v1'));
  f.bump();
  await assert.rejects(f.service.preview(actor, plan.id, { expectedVersion: 1 }), e => e.getStatus() === 409);
});
test('unchanged organization identity is still a baseline dependency and projection keeps assignment metadata', async () => {
  const f = fixture(identity);
  const plan = await f.service.save(actor, { name: 'Rename', reason: 'Preserve assignment', operations: [{ kind: 'ORG_UPDATE', resourceId: org, payload: { name: 'Renamed' } }] });
  assert.ok(JSON.stringify(plan.baseline).includes('identity-v1'));
  assert.equal(plan.baseline.snapshot.units[0].legalEntityId, identity);
  assert.equal(plan.baseline.snapshot.units[0].legalEntity.name, 'Identity 1');
  f.bump();
  await assert.rejects(f.service.decide(actor, plan.id, 'submit', { expectedVersion: 1 }), e => e.getStatus() === 409);
});
test('identity changes block an independent approval and preserve its pending plan', async () => {
  const f = fixture(identity);
  const plan = await f.service.save(actor, { name: 'Pending binding', reason: 'Review existing binding', operations });
  f.pending(); f.bump();
  const reviewer = { ...actor, userId: 'reviewer', roles: [{ dataScope: 'TENANT', permissionCodes: ['organization.changes.approve'] }] };
  await assert.rejects(f.service.decide(reviewer, plan.id, 'approve', { expectedVersion: 1 }), e => e.getStatus() === 409);
  assert.equal(f.getPlan().status, 'PENDING'); assert.equal(f.getPlan().version, 1);
});
