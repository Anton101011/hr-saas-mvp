import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'notification-tests.js'));
require('reflect-metadata');
const { notificationCopy, writeLocalizedNotifications } = require(path.join(build, 'notifications/notification-writer.js'));

test('notification copy uses recipient locale and contains only safe fixed text', () => {
  const pt = notificationCopy('pt-BR', 'APPROVAL_REQUIRED', 'LEAVE_REQUEST');
  const zh = notificationCopy('zh-CN', 'APPROVAL_REQUIRED', 'LEAVE_REQUEST');
  assert.deepEqual(pt, { title: 'Aprovação pendente', body: 'Há uma nova solicitação de licença para revisar.' });
  assert.deepEqual(zh, { title: '有审批待处理', body: '有一项请假申请等待你审核。' });
  assert.doesNotMatch(JSON.stringify(pt), /motivo|reason|sensitive/i);
});

test('notification writer selects per-recipient locale and drops caller-provided content', async () => {
  const writes = [], lookups = [];
  const tx = {
    user: { findMany: async query => { lookups.push(query); return [{ id: 'pt-user', uiLocale: 'PT_BR' }, { id: 'zh-user', uiLocale: 'ZH_CN' }]; } },
    notification: { createMany: async query => { writes.push(query.data); return { count: query.data.length }; }, create: async query => { writes.push([query.data]); return query.data; } },
  };
  await writeLocalizedNotifications(tx, ['pt-user', 'zh-user'].map(recipientUserId => ({ tenantId: 'tenant', recipientUserId, eventType: 'PRIVATE_HR_RECORD', businessType: 'WARNING_RECORD', businessId: 'record' })));
  assert.deepEqual(lookups[0].where, { tenantId: 'tenant', id: { in: ['pt-user', 'zh-user'] } });
  assert.equal(writes[0][0].title, 'Registro confidencial disponível');
  assert.equal(writes[0][1].title, '有一条保密人事记录');
  assert.doesNotMatch(JSON.stringify(writes), /details|warning subject|confidential text/i);
});
