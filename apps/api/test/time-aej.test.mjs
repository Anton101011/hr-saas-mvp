import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'time-aej-tests.js'));
const A=require(path.join(build,'attendance/aej.js'));
const D=require(path.join(build,'attendance/br-documents.js'));
const E=require(path.join(build,'attendance/time-engine.js'));
const B=require(path.join(build,'attendance/time-bank.js'));
const AEJ=require(path.join(build,'attendance/time-aej.service.js'));

test('CNPJ check digits: classic numeric and the Receita Federal alphanumeric example', () => {
  assert.equal(D.isValidCnpj('11.222.333/0001-81'), true);
  assert.equal(D.isValidCnpj('11222333000182'), false);
  assert.equal(D.isValidCnpj('12.ABC.345/01DE-35'), true);
  assert.equal(D.isValidCnpj('12ABC34501DE36'), false);
  assert.equal(D.isValidCnpj('00000000000000'), false);
  assert.equal(D.isValidCnpj('12ABC34501DEAB'), false, 'check digits stay numeric');
});

test('CPF check digits and employer document type', () => {
  assert.equal(D.isValidCpf('529.982.247-25'), true);
  assert.equal(D.isValidCpf('52998224724'), false);
  assert.equal(D.isValidCpf('11111111111'), false);
  assert.equal(D.employerDocumentType('11222333000181'), '1');
  assert.equal(D.employerDocumentType('52998224725'), '2');
  assert.equal(D.employerDocumentType('123'), null);
});

test('AEJ DH field carries the local offset (layout example format)', () => {
  assert.equal(A.aejDateTime(new Date('2021-04-27T19:44:00Z'), 'America/Sao_Paulo'), '2021-04-27T16:44:00-0300');
  assert.equal(A.aejDateTime(new Date('2021-04-27T19:44:00Z'), 'UTC'), '2021-04-27T19:44:00+0000');
  assert.equal(A.aejDateTime(new Date('2021-04-27T19:44:00Z'), 'America/Manaus'), '2021-04-27T15:44:00-0400');
});

test('AEJ day labelling alternates E/S per pair and keeps disregarded marks as D', () => {
  const at = h => new Date(`2026-12-14T${h}:00-03:00`);
  const out = A.labelDayMarks([{at:at('12:00'),valid:true},{at:at('08:00'),valid:true},{at:at('08:01'),valid:false},{at:at('13:00'),valid:true},{at:at('17:00'),valid:true}]);
  assert.deepEqual(out.map(m => `${m.kind}${m.seq}`), ['E1','D1','S1','E2','S2']);
});

test('AEJ text strips separators, line breaks and non-Latin-1 characters', () => {
  assert.equal(A.aejText('João | Silva\r\nfilho', 150), 'João Silva filho');
  assert.equal(A.aejText('Zé 😀', 150), 'Zé ??');
  assert.equal(A.aejText('x'.repeat(200), 150).length, 150);
});

test('AEJ file follows the Anexo VI record order, separators, trailer counts and signature line', () => {
  const content = A.buildAej({
    employer: { document: '11222333000181', name: 'Expresso Ltda' }, from: '2026-12-01', to: '2026-12-31', generatedAt: new Date('2027-01-02T12:00:00Z'), zone: 'America/Sao_Paulo',
    reps: [{ id: 1, type: 3, number: 'BR 51 2026 000123-4' }],
    links: [{ id: 1, cpf: '52998224725', name: 'Ana Souza' }],
    schedules: [{ code: 'T0817', durationMinutes: 480, pairs: [['08:00','12:00'],['13:00','17:00']] }],
    marks: [
      { linkId: 1, at: new Date('2026-12-14T11:00:00Z'), zone: 'America/Sao_Paulo', repId: 1, kind: 'E', seq: 1, source: 'O', scheduleCode: 'T0817', reason: null },
      { linkId: 1, at: new Date('2026-12-14T15:00:00Z'), zone: 'America/Sao_Paulo', repId: 1, kind: 'S', seq: 1, source: 'O', scheduleCode: 'T0817', reason: null },
      { linkId: 1, at: new Date('2026-12-14T16:00:00Z'), zone: 'America/Sao_Paulo', repId: null, kind: 'E', seq: 2, source: 'I', scheduleCode: 'T0817', reason: 'Esqueceu de marcar' },
      { linkId: 1, at: new Date('2026-12-14T15:00:30Z'), zone: 'America/Sao_Paulo', repId: 1, kind: 'D', seq: 2, source: 'O', scheduleCode: 'T0817', reason: 'Marcação em duplicidade' },
    ],
    absences: [{ linkId: 1, type: 1, date: '2026-12-13' }, { linkId: 1, type: 3, date: '2026-12-14', minutes: 45, bankMove: 1 }],
    program: { name: 'Northstar HR', version: '1.0', developerDocument: '11222333000181', developerName: 'Expresso Ltda', developerEmail: 'dev@example.com' },
  });
  assert.ok(content.endsWith('\r\n'));
  const lines = content.slice(0, -2).split('\r\n');
  assert.equal(lines.some(line => line === ''), false, 'no blank lines');
  assert.deepEqual(lines.slice(0, -1).map(line => line.slice(0, 2)), ['01','02','03','04','05','05','05','05','07','07','08','99']);
  assert.equal(lines[0], '01|1|11222333000181|||Expresso Ltda|2026-12-01|2026-12-31|2027-01-02T09:00:00-0300|002');
  assert.equal(lines[1], '02|1|3|00005120260001234');
  assert.equal(lines[2], '03|1|52998224725|Ana Souza');
  assert.equal(lines[3], '04|T0817|480|0800|1200|1300|1700');
  assert.equal(lines[4], '05|1|2026-12-14T08:00:00-0300|1|E|001|O|T0817|', 'first entry carries the contractual schedule');
  assert.equal(lines[5], '05|1|2026-12-14T12:00:00-0300|1|S|001|O||');
  assert.equal(lines[6], '05|1|2026-12-14T12:00:00-0300|1|D|002|O||Marcação em duplicidade', 'disregarded marks need a reason');
  assert.equal(lines[7], '05|1|2026-12-14T13:00:00-0300||E|002|I||Esqueceu de marcar', 'included marks have no REP and need a reason');
  assert.equal(lines[8], '07|1|1|2026-12-13||');
  assert.equal(lines[9], '07|1|3|2026-12-14|45|1');
  assert.equal(lines[10], '08|Northstar HR|1.0|1|11222333000181|Expresso Ltda|dev@example.com');
  assert.equal(lines[11], '99|1|1|1|1|4|0|2|1');
  assert.equal(lines[12], A.AEJ_SIGNATURE_LINE);
  assert.equal(lines[12].length, 100);
  for (const line of lines.slice(0, -1)) assert.equal(line.endsWith('|') && line.startsWith('99'), false);
});

test('AEJ program identification comes from deployment settings', () => {
  const program = AEJ.aejProgram({ PTRP_DEVELOPER_DOCUMENT: '11.222.333/0001-81', PTRP_DEVELOPER_NAME: 'Matriz', PTRP_DEVELOPER_EMAIL: 'ti@example.com' });
  assert.equal(program.developerDocument, '11222333000181');
  assert.equal(program.name, 'Northstar HR');
  assert.equal(AEJ.aejProgram({}).developerDocument, '');
});

test('CCT pay premiums: CLT floors by default, validated ranges and tier order', () => {
  const rules = E.normalizeRuleParams({});
  assert.equal(rules.overtimePremiumPercent, 50);
  assert.equal(rules.nightPremiumPercent, 20);
  assert.equal(rules.restDayPremiumPercent, 100);
  assert.equal(rules.overtimeTier2AfterMinutes, 0);
  assert.equal(E.normalizeRuleParams({ overtimePremiumPercent: 60, overtimeTier2AfterMinutes: 120, overtimeTier2PremiumPercent: 100 }).overtimeTier2AfterMinutes, 120);
  assert.throws(() => E.normalizeRuleParams({ overtimePremiumPercent: 40 }), /overtimePremiumPercent/);
  assert.throws(() => E.normalizeRuleParams({ nightPremiumPercent: 10 }), /nightPremiumPercent/);
  assert.throws(() => E.normalizeRuleParams({ overtimePremiumPercent: 80, overtimeTier2PremiumPercent: 70 }), /must not be below/);
});

test('Paid overtime is split at the CCT daily tier threshold; bank members are paid only the excess over the legal limit', () => {
  const day = (workDate, overtimeMinutes) => ({ workDate, dayType: 'WORK', status: 'NORMAL', overtimeMinutes, restDayWorkMinutes: 0, lateMinutes: 0, earlyLeaveMinutes: 0, absenceMinutes: 0, compensationMinutes: 480 });
  const days = [day('2026-12-01', 150), day('2026-12-02', 60), day('2026-12-03', 200)];
  const paid = B.planPeriodBank({ mode: 'NONE', rules: B.DEFAULT_BANK_RULES, days, maxBankableMinutes: 120, prior: [], periodEnd: '2026-12-31', tier2AfterMinutes: 120 });
  assert.equal(paid.payOvertimeMinutes, 410);
  assert.equal(paid.payOvertimeTier2Minutes, 30 + 80);
  const mixed = B.planPeriodBank({ mode: 'MONTHLY', rules: B.DEFAULT_BANK_RULES, days, maxBankableMinutes: 120, prior: [], periodEnd: '2026-12-15', tier2AfterMinutes: 120 });
  assert.deepEqual([mixed.payOvertimeMinutes, mixed.payOvertimeTier2Minutes, mixed.bankedMinutes], [110, 110, 300]);
  assert.equal(B.planPeriodBank({ mode: 'NONE', rules: B.DEFAULT_BANK_RULES, days, maxBankableMinutes: 120, prior: [], periodEnd: '2026-12-31' }).payOvertimeTier2Minutes, 0);
});
