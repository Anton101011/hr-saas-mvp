import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire, Module } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'certificate-tests.js'));
require('reflect-metadata');
function load(relative) {
  const source = new URL(`../src/${relative}.ts`, import.meta.url);
  const filename = path.join(build, `${relative}.js`);
  const mod = new Module(filename); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod._compile(require('typescript').transpileModule(readFileSync(source, 'utf8'), { compilerOptions: { module: 1, target: 9, experimentalDecorators: true, emitDecoratorMetadata: true } }).outputText, filename);
  return mod.exports;
}
const { CertificatesService } = load('certificates/certificates.service');
const tenantId = 'tenant', employeeId = 'employee', userId = 'employee-user';
const self = { tenantId, userId, employeeId, permissionCodes: ['certificates.read_self', 'certificates.request_self'], roles: [] };
const manager = { tenantId, userId: 'hr', employeeId: null, permissionCodes: ['certificates.manage'], roles: [{ dataScope: 'TENANT', orgUnitIds: [], permissionCodes: ['certificates.manage'] }] };
const request = { id: 'request', tenantId, employeeId, requesterUserId: userId, type: 'EMPLOYMENT', status: 'PENDING', sourcePayslipId: null, version: 1, createdAt: new Date('2026-01-01Z'), employee: { employeeNo: 'E1', fullName: 'Employee', status: 'ACTIVE', hireDate: new Date('2020-02-03Z') } };

function issueFixture({ legalEntityId = 'legal-entity' } = {}) {
  const writes = [], positionReads = [];
  const tx = {
    certificateRequest: { findFirst: async () => request, updateMany: async q => { writes.push(['request', q]); return { count: 1 }; } },
    employmentAssignment: { findFirst: async q => { positionReads.push(q); return { position: { versions: [{ title: 'Analista', orgUnitId: 'unit' }] } }; } },
    orgUnitVersion: { findFirst: async () => ({ name: 'Unidade', legalEntityId }) },
    organizationIdentity: { findFirst: async () => legalEntityId ? { id: legalEntityId, code: 'ORG-01' } : null },
    organizationIdentityVersion: { findFirst: async () => legalEntityId ? { id: 'identity-version', name: 'Empresa Exemplo Ltda.', versionNo: 3 } : null },
    certificateIssue: { create: async q => { writes.push(['issue', q]); return { id: 'issue', ...q.data }; } },
    auditLog: { create: async q => { writes.push(['audit', q]); } },
  };
  const prisma = { $transaction: async fn => fn(tx) };
  return { service: new CertificatesService(prisma), tx, writes, positionReads };
}

test('self certificate request binds to the signed-in employee and only accepts a published own payslip source', async () => {
  const calls = [], tx = { employee: { findFirst: async q => { calls.push(['employee', q]); return { id: employeeId }; } }, payslip: { findFirst: async q => { calls.push(['slip', q]); return { id: 'slip' }; } }, certificateRequest: { create: async q => { calls.push(['request', q]); return q.data; } }, auditLog: { create: async q => calls.push(['audit', q]) } };
  const service = new CertificatesService({ $transaction: async fn => fn(tx) });
  await service.createRequest(self, { type: 'PAYROLL', sourcePayslipId: 'slip' });
  assert.equal(calls.find(([key]) => key === 'employee')[1].where.userId, userId);
  assert.equal(calls.find(([key]) => key === 'slip')[1].where.status, 'PUBLISHED');
  assert.equal(calls.find(([key]) => key === 'slip')[1].where.employeeId, employeeId);
  assert.equal(calls.find(([key]) => key === 'request')[1].data.employeeId, employeeId);
  assert.equal(calls.find(([key]) => key === 'request')[1].data.requesterUserId, userId);
});

test('certificate request refuses a payslip that is missing or not published without writing', async () => {
  let created = false;
  const tx = { employee: { findFirst: async () => ({ id: employeeId }) }, payslip: { findFirst: async () => null }, certificateRequest: { create: async () => { created = true; } } };
  const service = new CertificatesService({ $transaction: async fn => fn(tx) });
  await assert.rejects(service.createRequest(self, { type: 'PAYROLL', sourcePayslipId: 'foreign-or-draft' }), error => error.getStatus?.() === 404);
  assert.equal(created, false);
});

test('employment issue snapshots verified employee and authorized legal identity facts in one immutable issue', async () => {
  const f = issueFixture();
  const issue = await f.service.issue(manager, 'request', { expectedVersion: 1, note: 'Verified in HR records' });
  const data = f.writes.find(([key]) => key === 'issue')[1].data;
  assert.equal(data.type, 'EMPLOYMENT');
  assert.equal(data.issuerIdentityId, 'legal-entity');
  assert.equal(data.issuerIdentityVersionId, 'identity-version');
  assert.equal(data.sourcePayslipId, undefined);
  assert.deepEqual(data.snapshot, {
    kind: 'EMPLOYMENT', employeeNo: 'E1', fullName: 'Employee', hireDate: '2020-02-03', positionTitle: 'Analista', organizationName: 'Unidade',
    issuerName: 'Empresa Exemplo Ltda.', issuerCode: 'ORG-01', issuerIdentityVersion: 3,
    issuedAt: data.snapshot.issuedAt,
    text: `Declaramos que Employee, identificado(a) pelo registro E1, mantém vínculo empregatício ativo desde 2020-02-03, no cargo de Analista, na unidade Unidade. Documento emitido por Empresa Exemplo Ltda. (código ORG-01) em ${data.snapshot.issuedAt.slice(0, 10)}.`,
  });
  assert.equal(f.writes.find(([key]) => key === 'request')[1].where.version, 1);
  assert.equal(f.writes.find(([key]) => key === 'request')[1].data.status, 'ISSUED');
  assert.ok(issue.id);
  assert.equal(JSON.stringify(f.writes.find(([key]) => key === 'audit')[1].data.summary).includes('Employee'), false);
});

test('certificate is not issued if the effective organization has no legal issuer', async () => {
  const f = issueFixture({ legalEntityId: null });
  await assert.rejects(f.service.issue(manager, 'request', { expectedVersion: 1 }), error => error.getStatus?.() === 409);
  assert.equal(f.writes.some(([key]) => key === 'issue'), false);
  assert.equal(f.writes.some(([key]) => key === 'request'), false);
});

test('stale certificate review version returns a conflict and preserves the pending request', async () => {
  const f = issueFixture();
  f.tx.certificateRequest.updateMany = async () => ({ count: 0 });
  await assert.rejects(f.service.reject(manager, 'request', { expectedVersion: 2 }), error => error.getStatus?.() === 409);
  assert.equal(f.writes.some(([key]) => key === 'audit'), false);
});
