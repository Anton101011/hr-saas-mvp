import test from 'node:test'; import assert from 'node:assert/strict'; import path from 'node:path'; import { createRequire } from 'node:module';
const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist'); const require = createRequire(path.join(build, 'check.js')); require('reflect-metadata');
const { WorkflowService } = require(path.join(build, 'workflows/workflow.service.js'));
const actor = { tenantId: 't', userId: 'requester', roles: [], permissionCodes: [] };

test('a template keeps its carbon-copy list, and every copied user must be an active account of the tenant', async () => {
  let created;
  const tx = { workflowTemplate: { findFirst: async () => null, updateMany: async () => ({}), create: async ({ data }) => (created = data, { id: 'tpl', version: 1, ...data }) }, auditLog: { create: async () => ({}) } };
  const active = new Set(['boss', 'hr', 'finance']);
  const db = { role: { findMany: async () => [] }, user: { findMany: async ({ where }) => where.id.in.filter(id => active.has(id)).map(id => ({ id })) }, $transaction: async fn => fn(tx) };
  const service = new WorkflowService(db, {});
  await service.upsertTemplate(actor, { businessType: 'LEAVE_REQUEST', name: 'Leave', steps: [{ stepOrder: 1, approverUserId: 'boss' }], ccUserIds: ['hr', 'finance', 'hr'] });
  assert.deepEqual(created.ccUserIds, ['hr', 'finance'], 'duplicates collapse');
  await assert.rejects(service.upsertTemplate(actor, { businessType: 'LEAVE_REQUEST', name: 'Leave', steps: [{ stepOrder: 1, approverUserId: 'boss' }], ccUserIds: ['gone'] }), e => e.getStatus?.() === 400);
  await service.upsertTemplate(actor, { businessType: 'LEAVE_REQUEST', name: 'Leave', steps: [{ stepOrder: 1, approverUserId: 'boss' }] });
  assert.deepEqual(created.ccUserIds, [], 'no list means no copies');
});

test('submitting copies the active users of the template, never the requester, and notifies them', async () => {
  const ccRows = [], notices = [];
  const tx = {
    workflowTemplate: { findFirst: async () => ({ id: 'tpl', ccUserIds: ['hr', 'requester', 'left'], ccRoleIds: [], ccSupervisor: false, steps: [{ stepOrder: 1, approverUserId: 'boss', approverRoleId: null, approverOrgLeader: false }] }) },
    workflowInstance: { create: async ({ data }) => ({ id: 'wf', ...data }) },
    workflowTask: { createMany: async () => ({}) }, workflowAction: { create: async () => ({}) },
    workflowCc: { createMany: async ({ data, skipDuplicates }) => { assert.equal(skipDuplicates, true); ccRows.push(...data); return { count: data.length }; } },
    user: { findMany: async ({ where }) => where.status === 'ACTIVE' ? where.id.in.filter(id => id !== 'left').map(id => ({ id })) : where.id.in.map(id => ({ id, uiLocale: 'ZH_CN' })) },
    notification: { create: async ({ data }) => notices.push(data), createMany: async ({ data }) => notices.push(...data) },
  };
  const service = new WorkflowService({}, {});
  service.resolveAssignees = async () => ['boss'];
  service.businessContext = async () => ({ orgUnitId: 'org', beneficiaryUserId: null });
  await service.startInTransaction(tx, actor, 'LEAVE_REQUEST', 'leave-1');
  assert.deepEqual(ccRows, [{ tenantId: 't', instanceId: 'wf', userId: 'hr' }]);
  assert.deepEqual(notices.map(notice => [notice.recipientUserId, notice.eventType]), [['boss', 'APPROVAL_REQUIRED'], ['hr', 'APPROVAL_CC']]);
  assert.match(notices[1].title, /抄送/);
});

test('the copy list shows only my copies; marking read is mine only and idempotent', async () => {
  const rows = new Map([['c1', { id: 'c1', tenantId: 't', userId: 'requester', instanceId: 'wf', readAt: null, instance: { businessType: 'LEAVE_REQUEST', businessId: 'b', status: 'PENDING', submittedAt: new Date('2026-12-20T10:00:00Z'), requester: { displayName: 'Ana' } } }], ['c2', { id: 'c2', tenantId: 't', userId: 'someone', readAt: null }]]);
  const match = where => [...rows.values()].filter(row => row.tenantId === where.tenantId && row.userId === where.userId && (!where.id || row.id === where.id) && (where.readAt !== null || row.readAt === null));
  const db = { workflowCc: {
    findMany: async ({ where }) => match(where),
    updateMany: async ({ where, data }) => { const hit = match(where); hit.forEach(row => Object.assign(row, data)); return { count: hit.length }; },
    count: async ({ where }) => match({ ...where, readAt: undefined }).length,
  } };
  const service = new WorkflowService(db, {});
  const list = await service.listMyCc(actor);
  assert.deepEqual(list.map(item => [item.id, item.requesterName, item.businessType, item.readAt]), [['c1', 'Ana', 'LEAVE_REQUEST', null]]);
  assert.deepEqual(await service.markCcRead(actor, 'c1'), { id: 'c1', read: true });
  assert.ok(rows.get('c1').readAt instanceof Date);
  assert.deepEqual(await service.markCcRead(actor, 'c1'), { id: 'c1', read: true }, 'reading twice is fine');
  await assert.rejects(service.markCcRead(actor, 'c2'), e => e.getStatus?.() === 404, 'someone else\'s copy is not found');
});

test('dynamic copies: the supervisor and roles covering the organization, never the requester or the employee concerned', async () => {
  const roles = [
    { id: 'hr', dataScope: 'TENANT', orgScopes: [], assignments: [{ userId: 'hr1' }, { userId: 'requester' }, { userId: 'subject' }, { userId: 'boss' }] },
    { id: 'branch', dataScope: 'SELECTED_ORGS', orgScopes: [{ orgUnitId: 'other-org' }], assignments: [{ userId: 'far-away' }] },
    { id: 'head', dataScope: 'ORG_SUBTREE', orgScopes: [{ orgUnitId: 'root' }], assignments: [{ userId: 'direct-head' }] },
  ];
  const tx = {
    employee: { findFirst: async ({ where }) => (assert.equal(where.userId, 'requester'), { supervisorUserId: 'boss' }) },
    role: { findMany: async ({ where }) => roles.filter(role => where.id.in.includes(role.id)) },
    orgUnitVersion: { findMany: async () => [{ orgUnitId: 'org', parentOrgUnitId: 'root' }, { orgUnitId: 'root', parentOrgUnitId: null }] },
    user: { findMany: async ({ where }) => where.id.in.map(id => ({ id })) },
  };
  const service = new WorkflowService({}, {});
  service.businessContext = async () => ({ orgUnitId: 'org', beneficiaryUserId: 'subject' });
  service.positionApprovers = async (_tx, _tenant, permission, _ancestors, _at, roleId) => (assert.deepEqual([permission, roleId], [null, 'head']), ['position-head']);
  const copy = template => service.copyRecipients(tx, 't', { ccUserIds: [], ccRoleIds: [], ccSupervisor: false, ...template }, 'requester', 'SALARY_CHANGE', 'b');
  assert.deepEqual(await copy({ ccSupervisor: true }), ['boss']);
  assert.deepEqual(await copy({ ccSupervisor: true, ccRoleIds: ['hr', 'branch', 'head'] }), ['boss', 'hr1', 'direct-head', 'position-head'], 'one copy per person');
  assert.deepEqual(await copy({ ccUserIds: ['subject'] }), [], 'the employee concerned is not copied even when named');
  assert.deepEqual(await copy({}), []);
});

test('a copied role must be active and cover an organization', async () => {
  const service = new WorkflowService({ role: { findMany: async () => [], count: async ({ where }) => (assert.deepEqual(where.dataScope, { not: 'SELF' }), 0) }, user: { findMany: async () => [{ id: 'boss' }] } }, {});
  await assert.rejects(service.upsertTemplate(actor, { businessType: 'LEAVE_REQUEST', name: 'Leave', steps: [{ stepOrder: 1, approverUserId: 'boss' }], ccRoleIds: ['employee'] }), e => e.getStatus?.() === 400);
});

test('my requests are scoped to the requester', async () => {
  let query; await new WorkflowService({ workflowInstance: { findMany: async args => (query = args, []) } }, {}).listMine(actor);
  assert.deepEqual(query.where, { tenantId: 't', requesterUserId: 'requester' });
});
