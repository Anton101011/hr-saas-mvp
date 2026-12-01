import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'test-entry.js'));
require('reflect-metadata');
const { OrganizationCatalogService } = require(path.join(build, 'people/organization-catalog.service.js'));

test('ending a membership ends its FTE descendants while preserving an independent later membership', async () => {
  const now = new Date();
  const future = new Date(now.getTime() + 86400000);
  const rows = [
    { id: 'root', employeeId: 'employee', virtualOrgId: 'project', version: 2, seriesId: null, plannedFte: 0.5, validFrom: new Date('2000-01-01'), validTo: future, cancelledAt: null },
    { id: 'child', employeeId: 'employee', virtualOrgId: 'project', version: 1, seriesId: 'root', plannedFte: 0.4, validFrom: future, validTo: null, cancelledAt: null },
    { id: 'independent', employeeId: 'employee', virtualOrgId: 'project', version: 1, seriesId: null, plannedFte: null, validFrom: new Date('2099-01-01'), validTo: null, cancelledAt: null },
  ];
  const tx = { virtualOrgMembership: {
    findFirst: async () => rows[0],
    findMany: async () => rows.filter(row => row.id !== 'independent'),
    update: async ({ where, data }) => Object.assign(rows.find(row => row.id === where.id), data),
    updateMany: async ({ where, data }) => {
      for (const row of rows.filter(row => where.id.in.includes(row.id))) {
        if (where.validFrom.gte && row.validFrom < where.validFrom.gte) continue;
        if (where.validFrom.lt && row.validFrom >= where.validFrom.lt) continue;
        Object.assign(row, data);
      }
      return { count: 1 };
    },
    findUniqueOrThrow: async ({ where }) => rows.find(row => row.id === where.id),
  }, auditLog: { create: async () => {} } };
  const service = new OrganizationCatalogService({ $transaction: async work => work(tx) }, {});
  const actor = { tenantId: 'tenant', userId: 'hr', roles: [{ dataScope: 'TENANT', permissionCodes: ['organization.update'] }] };
  await service.end(actor, 'member', 'root');
  assert.ok(rows[0].validTo < future);
  assert.ok(rows[1].cancelledAt, 'Scheduled FTE descendants must be cancelled');
  assert.equal(rows[2].cancelledAt, null);
});
