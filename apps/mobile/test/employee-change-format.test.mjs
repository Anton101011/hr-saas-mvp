import test from 'node:test';
import assert from 'node:assert/strict';
import { changeStatusLabel, changeFieldLabel, formatChangeBusinessField, formatChangeState } from '../components/employee-change-format.ts';

test('mobile employee change labels and snapshots support Portuguese and Chinese', () => {
  assert.equal(changeStatusLabel('PENDING', 'pt-BR'), 'Pendente');
  assert.equal(changeFieldLabel('targetPosition', 'pt-BR'), 'Cargo de destino');
  assert.equal(formatChangeBusinessField('type', 'TRANSFER', 'pt-BR'), 'Transferência');
  assert.equal(formatChangeState({ orgUnitName: 'Operações', positionTitle: 'Analista', status: 'ACTIVE' }, 'pt-BR'), 'Organização: Operações · Cargo: Analista · Ativo');
  assert.equal(changeStatusLabel('APPROVED', 'zh-CN'), '已批准并生效');
});
