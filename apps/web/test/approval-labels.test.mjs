import test from 'node:test';
import assert from 'node:assert/strict';
import { approvalLabel } from '../../../packages/i18n/src/approval.ts';

test('approval labels cover Brazilian Portuguese and Chinese for core task states and salary fields', () => {
  assert.equal(approvalLabel('pt-BR', 'title'), 'Aprovações atribuídas a mim');
  assert.equal(approvalLabel('pt-BR', 'status.PENDING'), 'Pendente');
  assert.equal(approvalLabel('pt-BR', 'field.oldAmount'), 'Valor anterior');
  assert.equal(approvalLabel('zh-CN', 'title'), '分配给我的审批');
  assert.equal(approvalLabel('zh-CN', 'status.PENDING'), '待审批');
  assert.equal(approvalLabel('zh-CN', 'field.oldAmount'), '调整前金额');
  assert.equal(approvalLabel('pt-BR', 'unknown'), 'unknown');
});
