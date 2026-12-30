import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync } from 'fflate';
import { parsePayrollRows, rejectFormulaCells } from '../components/payroll-import.ts';

test('payroll workbook requires unique headers, one period/currency and keeps net amount independent', () => {
  const payload = parsePayrollRows([
    ['employee_no', 'period', 'currency', 'net_amount', 'Base pay', 'Bonus'],
    ['E1', '2026-11', 'BRL', 1234.5, 1200, 34.5],
    ['E2', '2026-11', 'BRL', '100.00', null, null],
  ]);
  assert.equal(payload.rows[0].netAmount, '1234.5');
  assert.deepEqual(payload.rows[0].lines, [{ itemName: 'Base pay', amount: '1200' }, { itemName: 'Bonus', amount: '34.5' }]);
  assert.deepEqual(payload.rows[1].lines, []);
});

test('payroll workbook rejects missing or duplicate headers, duplicate employees and mixed batches', () => {
  const required = ['employee_no', 'period', 'currency', 'net_amount'];
  assert.throws(() => parsePayrollRows([['employee_no', 'period', 'currency']]), /必须包含/);
  assert.throws(() => parsePayrollRows([['employee_no', ...required.slice(1), 'employee_no']]), /不能重复/);
  assert.throws(() => parsePayrollRows([required, ['E1', '2026-11', 'BRL', 10], ['E1', '2026-11', 'BRL', 11]]), /重复/);
  assert.throws(() => parsePayrollRows([required, ['E1', '2026-11', 'BRL', 10], ['E2', '2026-12', 'BRL', 11]]), /期间和一种币种/);
});

test('payroll workbook rejects invalid amount precision and formula cells', () => {
  const required = ['employee_no', 'period', 'currency', 'net_amount'];
  assert.throws(() => parsePayrollRows([required, ['E1', '2026-11', 'BRL', '1.001']]), /最多12位整数/);
  const workbook = zipSync({ 'xl/worksheets/sheet1.xml': new TextEncoder().encode('<worksheet><sheetData><row><c r="A1"><f>1+1</f><v>2</v></c></row></sheetData></worksheet>') });
  assert.throws(() => rejectFormulaCells(workbook), /不能包含公式/);
});

test('payroll workbook errors follow the Portuguese UI', () => {
  const required = ['employee_no', 'period', 'currency', 'net_amount'];
  assert.throws(() => parsePayrollRows([['employee_no', 'period', 'currency']], 'pt-BR'), /deve conter as colunas/);
  assert.throws(() => parsePayrollRows([required, ['E1', '2026/11', 'BRL', 10]], 'pt-BR'), /Linha 2: period deve estar no formato AAAA-MM/);
  assert.throws(() => parsePayrollRows([required, ['E1', '2026-11', 'BRL', '1.001']], 'pt-BR'), /Linha 2: net_amount deve ser um valor/);
  assert.throws(() => parsePayrollRows([required, ['E1', '2026-11', 'BRL', 10], ['E2', '2026-12', 'BRL', 11]], 'pt-BR'), /uma única competência/);
  const workbook = zipSync({ 'xl/worksheets/sheet1.xml': new TextEncoder().encode('<worksheet><sheetData><row><c r="A1"><f>1+1</f><v>2</v></c></row></sheetData></worksheet>') });
  assert.throws(() => rejectFormulaCells(workbook, undefined, 'pt-BR'), /A planilha da folha não pode conter fórmulas/);
});
