import test from 'node:test';
import assert from 'node:assert/strict';
import { parseOpeningBalanceCsv, parseOpeningBalanceRows } from '../components/leave-balance-import.ts';

const header = ['employee_no', 'leave_type_code', 'unit', 'amount'];

test('opening balance import parses CSV quoting and decimals while preserving employee numbers', () => {
  const rows = parseOpeningBalanceCsv('\uFEFFemployee_no,leave_type_code,unit,amount\r\n"E,001",ANNUAL,workday,10.2500\r\n');
  assert.deepEqual(rows, [{ employeeNo: 'E,001', leaveTypeCode: 'ANNUAL', unit: 'WORKDAY', amount: '10.2500' }]);
});

test('opening balance import rejects incomplete, duplicate and ambiguous rows', () => {
  assert.throws(() => parseOpeningBalanceRows([['employee_no', 'unit', 'amount']]), /必须包含/);
  assert.throws(() => parseOpeningBalanceRows([header, [123, 'ANNUAL', 'WORKDAY', 10]]), /必须是文本/);
  assert.throws(() => parseOpeningBalanceRows([header, ['E1', 'ANNUAL', 'VACATION', 10]]), /unit 必须/);
  assert.throws(() => parseOpeningBalanceRows([header, ['E1', 'ANNUAL', 'WORKDAY', '1.00001']]), /amount 必须/);
  assert.throws(() => parseOpeningBalanceRows([header, ['E1', 'ANNUAL', 'WORKDAY', 10], ['E2', 'ANNUAL', 'WORKDAY', 20], ...Array.from({ length: 499 }, (_, i) => [`E${i + 3}`, 'ANNUAL', 'WORKDAY', 1])]), /1至500/);
});

test('opening balance import errors follow the Portuguese UI', () => {
  assert.throws(() => parseOpeningBalanceCsv('employee_no,leave_type_code,unit,amount\n"E1,ANNUAL,WORKDAY,1\n', 'pt-BR'), /aspas sem fechamento/);
  assert.throws(() => parseOpeningBalanceRows([header, [123, 'ANNUAL', 'WORKDAY', 10]], 'pt-BR'), /Linha 2: employee_no deve ser texto/);
  assert.throws(() => parseOpeningBalanceRows([header, ['E1', 'ANNUAL', 'VACATION', 10]], 'pt-BR'), /Linha 2: unit deve ser WORKDAY, HALF_DAY ou HOUR/);
});
