import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'test-entry.js'));
require('reflect-metadata');
const { UserPreferencesService } = require(path.join(build, 'auth/user-preferences.service.js'));
const { UserPreferencesDto } = require(path.join(build, 'auth/user-preferences.dto.js'));
const { CurrentUserController } = require(path.join(build, 'auth/current-user.controller.js'));
const { plainToInstance } = require('class-transformer');
const { validateSync } = require('class-validator');

test('updates only the authenticated tenant user and records an audit entry', async () => {
  const calls = [];
  const tx = {
    user: { update: async (query) => calls.push(['user', query]) },
    auditLog: { create: async (query) => calls.push(['audit', query]) },
  };
  const prisma = { $transaction: async (fn) => fn(tx) };
  const actor = { tenantId: 'tenant-1', userId: 'user-1' };
  const result = await new UserPreferencesService(prisma).updateLocale(actor, 'zh-CN');
  assert.deepEqual(result, { uiLocale: 'zh-CN' });
  assert.deepEqual(calls[0][1].where, { tenantId_id: { tenantId: 'tenant-1', id: 'user-1' } });
  assert.equal(calls[0][1].data.uiLocale, 'ZH_CN');
  assert.equal(calls[1][1].data.tenantId, 'tenant-1');
  assert.equal(calls[1][1].data.actorUserId, 'user-1');
  assert.equal(calls[1][1].data.resourceId, 'user-1');
});

test('accepts only the supported UI locales', () => {
  for (const uiLocale of ['pt-BR', 'zh-CN']) assert.equal(validateSync(plainToInstance(UserPreferencesDto, { uiLocale })).length, 0);
  assert.ok(validateSync(plainToInstance(UserPreferencesDto, { uiLocale: 'en-US' })).length > 0);
});

test('current user context exposes only the authenticated user locale', async () => {
  let query;
  const controller = new CurrentUserController({ user: { findUnique: async (input) => { query = input; return { uiLocale: 'PT_BR' }; } } });
  const result = await controller.getCurrentUser({ tenantId: 'tenant-2', userId: 'user-2', displayName: 'Ana', employeeId: null, orgUnitId: null, roles: [], permissionCodes: [] });
  assert.deepEqual(query.where.tenantId_id, { tenantId: 'tenant-2', id: 'user-2' });
  assert.equal(result.user.uiLocale, 'pt-BR');
});
