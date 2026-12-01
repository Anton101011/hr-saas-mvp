import test from 'node:test';
import assert from 'node:assert/strict';
import { payrollLabel, payrollStatus } from '../../../packages/i18n/src/payroll.ts';

test('payroll copy and batch statuses follow the selected Brazilian Portuguese or Chinese locale', () => {
  assert.equal(payrollLabel('pt-BR', 'title'), 'Folha e resultados salariais');
  assert.equal(payrollLabel('pt-BR', 'preview_ok', { count: 4 }), 'Validação aprovada: 4 linha(s)');
  assert.equal(payrollStatus('pt-BR', 'IMPORTED'), 'Importado');
  assert.equal(payrollLabel('zh-CN', 'title'), '工资单与薪酬结果');
  assert.equal(payrollLabel('zh-CN', 'preview_ok', { count: 4 }), '校验通过：4行');
  assert.equal(payrollStatus('zh-CN', 'IMPORTED'), '待发布');
});
