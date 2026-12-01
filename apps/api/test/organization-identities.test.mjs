import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'test.js')); require('reflect-metadata');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const actor = { tenantId: id(1), userId: id(2), roles: [{ dataScope: 'TENANT', permissionCodes: ['organization.read', 'organization.create', 'organization.update'] }] };
const start = new Date('2026-01-01T00:00:00Z'), split = new Date('2099-01-01T00:00:00Z');
test('context-only organization ancestors hide both identity IDs and metadata', () => {
  const { projectScopedOrganizationSnapshot } = require(path.join(build, 'platform/organization-access.service.js'));
  const result = projectScopedOrganizationSnapshot({ ...actor, roles: [{ dataScope: 'ORG_SUBTREE', orgUnitIds: [id(4)], permissionCodes: ['organization.read'] }] }, { units: [{ id: id(3), parentId: null, legalEntityId: id(5), operatingUnitId: id(6), legalEntity: { name: 'secret' }, operatingUnit: { name: 'secret' } }, { id: id(4), parentId: id(3), leadership: [], capacity: {} }], positions: [], migrationIssues: [], pendingRequestHc: null });
  for (const key of ['legalEntityId', 'operatingUnitId', 'legalEntity', 'operatingUnit']) assert.equal(result.units[0][key], null);
});
test('identity range rejects a gap, wrong kind and foreign tenant; null IDs never query', async () => {
  const { assertOrganizationIdentityRange } = require(path.join(build, 'platform/organization-identity-policy.js'));
  const tx = { organizationIdentity: { findFirst: async () => ({ id: id(5), kind: 'LEGAL_ENTITY' }) }, organizationIdentityVersion: { findMany: async () => [{ active: true, validFrom: start, validTo: split }] } };
  await assert.rejects(assertOrganizationIdentityRange(tx, actor.tenantId, id(5), 'LEGAL_ENTITY', start, null), e => e.getStatus() === 409);
  await assert.rejects(assertOrganizationIdentityRange(tx, actor.tenantId, id(5), 'OPERATING_UNIT', start, split), e => e.getStatus() === 400);
  tx.organizationIdentity.findFirst = async () => null;
  await assert.rejects(assertOrganizationIdentityRange(tx, actor.tenantId, id(5), 'LEGAL_ENTITY', start, split), e => e.getStatus() === 400);
  await assert.rejects(assertOrganizationIdentityRange(tx, actor.tenantId, '', 'LEGAL_ENTITY', start, split), e => e.getStatus() === 400);
  await assertOrganizationIdentityRange({}, actor.tenantId, null, 'LEGAL_ENTITY', start, null);
});
test('identity listing shows no current version before its first effective version', async () => {
  const { OrganizationIdentityService } = require(path.join(build, 'people/organization-identity.service.js'));
  let query;
  const service = new OrganizationIdentityService({ organizationIdentity: { findMany: async args => { query = args; return [{ id: id(5), kind: 'LEGAL_ENTITY', code: 'LEGAL', version: 2, versions: [] }]; } } });
  const result = await service.list(actor, { kind: 'LEGAL_ENTITY', asOf: start.toISOString() });
  assert.equal(result.items[0].effectiveVersion, null);
  assert.equal(query.where.tenantId, actor.tenantId);
  assert.equal(result.items[0].masterVersion, 2);
});
function governanceFixture() {
  const master = { id: id(5), tenantId: actor.tenantId, kind: 'LEGAL_ENTITY', code: 'LEGAL', version: 1 };
  const versions = [{ id: id(10), tenantId: actor.tenantId, identityId: master.id, versionNo: 1, name: 'Original', active: true, validFrom: start, validTo: null, recordedFrom: start, recordedTo: null, reason: 'initial' }];
  let change, reviewersQuery, referenced = 0;
  const notifications = [], events = [];
  const tx = {
    organizationIdentity: { findFirst: async () => master, updateMany: async () => { master.version++; return { count: 1 }; } },
    organizationIdentityVersion: {
      findFirst: async () => versions.filter(row => !row.recordedTo).sort((a,b) => b.validFrom - a.validFrom)[0],
      findMany: async () => versions.filter(row => !row.recordedTo),
      update: async ({ where, data }) => Object.assign(versions.find(row => row.id === where.id), data),
      create: async ({ data }) => { const row = { id: id(10 + versions.length), validTo: null, recordedTo: null, ...data }; versions.push(row); return row; },
    },
    orgUnitVersion: { count: async () => referenced },
    organizationChange: {
      findFirst: async () => structuredClone(change),
      create: async ({ data }) => { change = { id: id(20), status: 'DRAFT', version: 1, ...data }; return change; },
      update: async ({ data }) => { change = { ...change, ...data, version: change.version + 1 }; return change; },
    },
    user: { findMany: async query => { reviewersQuery = query; return []; } },
    notification: { create: async args => notifications.push(args), createMany: async args => notifications.push(args) },
    organizationEvent: { create: async args => events.push(args) },
    auditLog: { create: async () => ({}) },
  };
  const { OrganizationTemporalService } = require(path.join(build, 'people/organization-temporal.service.js'));
  return { service: new OrganizationTemporalService({ $transaction: async fn => fn(tx) }, {}, {}, {}, {}), tx, master, versions, notifications, events, get change() { return change; }, get reviewersQuery() { return reviewersQuery; }, set referenced(value) { referenced = value; } };
}
test('identity changes preserve knowledge history and allow an independent approval-only reviewer', async () => {
  const f = governanceFixture();
  await f.service.save(actor, { kind: 'ORG_IDENTITY', resourceId: id(5), reason: 'rename', effectiveAt: split.toISOString(), payload: { name: 'New name' } });
  await f.service.decide(actor, id(20), 'submit', { expectedVersion: 1 });
  const reviewer = { ...actor, userId: id(9), roles: [{ dataScope: 'TENANT', permissionCodes: ['organization.changes.approve'] }] };
  await assert.rejects(f.service.decide(actor, id(20), 'approve', { expectedVersion: 2 }), e => e.getStatus() === 403);
  assert.equal((await f.service.decide(reviewer, id(20), 'approve', { expectedVersion: 2 })).status, 'PUBLISHED');
  assert.equal(f.master.version, 2);
  assert.ok(f.versions[0].recordedTo instanceof Date);
  assert.equal(f.versions[0].validTo, null);
  assert.equal(f.versions[1].versionNo, 1);
  assert.equal(f.versions[1].validTo.getTime(), split.getTime());
  assert.equal(f.versions[2].versionNo, 2);
  assert.equal(f.events[0].data.type, 'ORG_IDENTITY_PUBLISHED');
});
test('organization review notifications require an active approval role', async () => {
  const f = governanceFixture();
  await f.service.save(actor, { kind: 'ORG_IDENTITY', resourceId: id(5), reason: 'rename', payload: { name: 'New' } });
  await f.service.decide(actor, id(20), 'submit', { expectedVersion: 1 });
  assert.equal(f.reviewersQuery.where.roleAssignments.some.role.active, true);
});
test('identity deactivation and out-of-order publication reject before any writes', async () => {
  const { publishOrganizationIdentity } = require(path.join(build, 'platform/organization-identity-policy.js'));
  const f = governanceFixture(); f.referenced = 1;
  await assert.rejects(publishOrganizationIdentity(f.tx, actor.tenantId, id(5), { active: false }, split, 'close'), e => e.getStatus() === 409);
  assert.equal(f.master.version, 1); assert.equal(f.versions.length, 1);
  await assert.rejects(publishOrganizationIdentity(f.tx, actor.tenantId, id(5), { name: 'backdate' }, start, 'bad'), e => e.getStatus() === 409);
  assert.equal(f.versions.length, 1);
});
test('identity governance and global catalog cannot borrow tenant scope from another action', async () => {
  const { OrganizationIdentityService } = require(path.join(build, 'people/organization-identity.service.js'));
  const narrow = { ...actor, roles: [{ dataScope: 'ORG_SUBTREE', orgUnitIds: [id(4)], permissionCodes: ['organization.read', 'organization.update'] }, { dataScope: 'TENANT', permissionCodes: ['payroll.import'] }] };
  await assert.rejects(new OrganizationIdentityService({}).list(narrow, {}), e => e.getStatus() === 403);
  await assert.rejects(governanceFixture().service.save(narrow, { kind: 'ORG_IDENTITY', resourceId: id(5), reason: 'x', payload: { name: 'x' } }), e => e.getStatus() === 403);
});
test('snapshot metadata uses the same business and knowledge instants and skips empty references', async () => {
  const { organizationIdentityMetadata } = require(path.join(build, 'platform/organization-identity-policy.js'));
  assert.equal((await organizationIdentityMetadata({}, actor.tenantId, [], split)).size, 0);
  let query;
  const knownAt = new Date('2026-10-01T00:00:00Z');
  const metadata = await organizationIdentityMetadata({ organizationIdentityVersion: { findMany: async args => { query = args; return [{ id: id(10), identityId: id(5), identity: { id: id(5), code: 'LEGAL' }, name: 'Known name', active: true, versionNo: 1 }]; } } }, actor.tenantId, [id(5)], split, knownAt);
  assert.equal(query.where.tenantId, actor.tenantId);
  assert.equal(query.where.AND[0].validFrom.lte, split);
  assert.equal(query.where.AND[1].recordedFrom.lte, knownAt);
  assert.equal(query.where.AND[1].OR[1].recordedTo.gt, knownAt);
  assert.deepEqual(metadata.get(id(5)), { id: id(5), code: 'LEGAL', name: 'Known name', active: true, versionId: id(10), versionNo: 1 });
});
test('ORG rename preserves identity bindings in both cloned history and the new version', async () => {
  const { OrganizationTemporalService } = require(path.join(build, 'people/organization-temporal.service.js'));
  const f = governanceFixture();
  const orgs = [{ id: id(30), tenantId: actor.tenantId, orgUnitId: id(31), parentOrgUnitId: null, type: 'COMPANY', name: 'Old organization', active: true, costCenterId: null, legalEntityId: id(5), operatingUnitId: null, validFrom: start, validTo: null, recordedTo: null, revision: 1, reason: 'initial' }];
  f.tx.orgUnitVersion = {
    findFirst: async () => orgs[0], findMany: async () => orgs.filter(row => !row.recordedTo),
    update: async ({ data }) => Object.assign(orgs[0], data),
    create: async ({ data }) => { const row = { id: id(30 + orgs.length), validTo: null, recordedTo: null, ...data }; orgs.push(row); return row; },
  };
  const service = new OrganizationTemporalService({}, {}, { assertTimeline: async () => {} }, {}, {});
  await service.publishPlanOperationInTransaction(f.tx, actor, { kind: 'ORG_UPDATE', resourceId: id(31), payload: { name: 'New organization' } }, split, 'rename');
  assert.equal(orgs[1].legalEntityId, id(5)); assert.equal(orgs[2].legalEntityId, id(5));
  assert.equal(orgs[2].operatingUnitId, null); assert.equal(orgs[2].name, 'New organization');
});
test('scoped maintenance tolerates unchanged identity fields but rejects actual reassignment', async () => {
  const { OrganizationTemporalService } = require(path.join(build, 'people/organization-temporal.service.js'));
  const org = { id: id(30), orgUnitId: id(31), parentOrgUnitId: null, type: 'COMPANY', active: true, legalEntityId: id(5), operatingUnitId: null, validFrom: start, validTo: null };
  const tx = { orgUnit: { findFirst: async () => ({ id: org.orgUnitId }) }, orgUnitVersion: { findFirst: async () => org, findMany: async () => [org] }, positionVersion: { findMany: async () => [] }, orgLeadershipBinding: { findMany: async () => [] }, positionReportingRelation: { findMany: async () => [] }, assignmentReportingOverride: { findMany: async () => [] }, organizationChange: { create: async ({ data }) => ({ id: id(20), ...data }) }, auditLog: { create: async () => ({}) } };
  const scoped = { ...actor, roles: [{ dataScope: 'ORG_SUBTREE', orgUnitIds: [id(31)], permissionCodes: ['organization.update'] }] };
  const service = new OrganizationTemporalService({ $transaction: async fn => fn(tx) }, {}, {}, {}, {});
  const input = { kind: 'ORG', resourceId: id(31), reason: 'name', effectiveAt: split.toISOString(), payload: { name: 'New', legalEntityId: id(5), operatingUnitId: null } };
  assert.equal((await service.save(scoped, input)).resourceId, id(31));
  await assert.rejects(service.save(scoped, { ...input, payload: { legalEntityId: null } }), e => e.getStatus() === 403);
});
