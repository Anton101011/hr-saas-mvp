import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'check.js'));
require('reflect-metadata');
const base = new Date('2026-01-01T00:00:00Z'), at = new Date('2099-01-01T00:00:00Z'), future = new Date('2100-01-01T00:00:00Z');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const row = (n, type, parent = null, from = base, to = null) => ({ orgUnitId: id(n), parentOrgUnitId: parent === null ? null : id(parent), type, active: true, validFrom: from, validTo: to });
const actor = { userId: id(90), tenantId: id(91), roles: [{ dataScope: 'TENANT', permissionCodes: ['organization.read', 'organization.create', 'organization.update'] }] };
test('department create rejects TEAM parent without any writes', async () => {
  const { DepartmentManagementService } = require(path.join(build, 'people/department-management.service.js'));
  let writes = 0;
  const tx = { orgUnit: { findMany: async () => [{ id: id(1), code: 'TEAM' }], create: async () => { writes++; return {}; } }, orgUnitVersion: { findMany: async () => [row(1, 'TEAM')], create: async () => ({}) }, costCenter: { findMany: async () => [] }, auditLog: { create: async () => ({}) } };
  const service = new DepartmentManagementService({ $transaction: async fn => fn(tx) }, {});
  await assert.rejects(service.create(actor, { code: 'D', name: 'Department', type: 'DEPARTMENT', parentId: id(1), effectiveAt: at.toISOString(), reason: 'new' }), e => e.getStatus() === 409);
  assert.equal(writes, 0);
});
test('fixed matrix supports forests, BU/company mutual nesting, and explicit OTHER', () => {
  const { organizationTypeAllowsParent } = require(path.join(build, 'platform/organization-type-policy.js'));
  for (const type of ['GROUP', 'COMPANY', 'BUSINESS_UNIT', 'BUSINESS_DIVISION', 'DEPARTMENT', 'TEAM', 'OTHER']) assert.equal(organizationTypeAllowsParent(type, null), true);
  assert.equal(organizationTypeAllowsParent('COMPANY', 'BUSINESS_UNIT'), true);
  assert.equal(organizationTypeAllowsParent('BUSINESS_UNIT', 'COMPANY'), true);
  assert.equal(organizationTypeAllowsParent('GROUP', 'OTHER'), false);
  assert.equal(organizationTypeAllowsParent('DEPARTMENT', 'TEAM'), false);
  assert.equal(organizationTypeAllowsParent('OTHER', 'TEAM'), true);
});
test('type validation checks affected children and future edges but ignores unrelated legacy edges', () => {
  const { assertOrganizationTypeTimeline } = require(path.join(build, 'platform/organization-type-policy.js'));
  const versions = [row(1, 'COMPANY'), row(2, 'TEAM', 1), row(3, 'DEPARTMENT', 2), row(4, 'TEAM', 1), row(5, 'DEPARTMENT', 4, future)];
  assert.doesNotThrow(() => assertOrganizationTypeTimeline(versions, [{ orgUnitId: id(1), validFrom: at, validTo: null }]));
  assert.throws(() => assertOrganizationTypeTimeline(versions, [{ orgUnitId: id(4), validFrom: at, validTo: null }]), /type/i);
  assert.doesNotThrow(() => assertOrganizationTypeTimeline(versions, [{ orgUnitId: id(4), validFrom: at, validTo: future }]));
  assert.throws(() => assertOrganizationTypeTimeline(versions, [{ orgUnitId: id(2), validFrom: at, validTo: null }]), /type/i);
});
test('batch import validates references within the same batch before creating any row', async () => {
  const { DepartmentManagementService } = require(path.join(build, 'people/department-management.service.js'));
  let writes = 0;
  const tx = { orgUnit: { findMany: async () => [], create: async () => { writes++; return {}; } }, orgUnitVersion: { findMany: async () => [], create: async () => ({}) }, costCenter: { findMany: async () => [] }, auditLog: { create: async () => ({}) } };
  await assert.rejects(new DepartmentManagementService({ $transaction: async fn => fn(tx) }, {}).import(actor, { reason: 'batch', rows: [{ code: 'D', name: 'D', type: 'DEPARTMENT', parentCode: 'T' }, { code: 'T', name: 'T', type: 'TEAM' }] }), e => e.getStatus() === 409);
  assert.equal(writes, 0);
});
test('static type rules accept scoped readers while diagnostics require the same tenant-wide organization action', async () => {
  const { OrganizationTypeRulesService } = require(path.join(build, 'people/organization-type-rules.service.js'));
  let reads=0;
  const service=new OrganizationTypeRulesService({orgUnitVersion:{findMany:async()=>{reads++;return [];}}});
  const narrow={...actor,roles:[{dataScope:'ORG_SUBTREE',permissionCodes:['organization.read']},{dataScope:'TENANT',permissionCodes:['hc.read']}]};
  assert.equal(service.list(narrow).dimension,'ADMINISTRATIVE');
  await assert.rejects(service.audit(narrow),e=>e.getStatus()===403);
  assert.equal(reads,0);
});
test('type diagnostics filter the tenant and business instant and never mutate legacy relations', async () => {
  const { OrganizationTypeRulesService } = require(path.join(build, 'people/organization-type-rules.service.js'));
  let query;
  const versions=[{...row(1,'TEAM'),name:'Legacy team'},{...row(2,'COMPANY',1),name:'Legacy company'}];
  const original=structuredClone(versions);
  const service=new OrganizationTypeRulesService({orgUnitVersion:{findMany:async input=>{query=input;return versions;}}});
  const result=await service.audit(actor,at.toISOString());
  assert.equal(query.where.tenantId,actor.tenantId);assert.equal(query.where.recordedTo,null);
  assert.equal(query.where.validFrom.lte.toISOString(),at.toISOString());
  assert.equal(result.total,1);assert.equal(result.issues[0].orgUnitName,'Legacy company');
  assert.deepEqual(versions,original);
  await assert.rejects(service.audit(actor,'2026-01-01'),e=>e.getStatus()===400);
});
