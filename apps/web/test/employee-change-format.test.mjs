import test from 'node:test';
import assert from 'node:assert/strict';
import { changeStatusLabel, separationLabel, formatChangeState, formatChangeBusinessField } from '../components/employee-change-format.ts';

test('employment change statuses and snapshots are localized without changing their business values', () => {
  assert.equal(changeStatusLabel('PENDING', 'pt-BR'), 'Pendente');
  assert.equal(changeStatusLabel('APPROVED', 'zh-CN'), '已批准并生效');
  assert.equal(separationLabel('VOLUNTARY', 'pt-BR'), 'Desligamento voluntário');
  assert.equal(formatChangeState({ orgUnitName: 'Operações', positionTitle: 'Analista', status: 'ACTIVE' }, 'pt-BR'), 'Organização: Operações · Cargo: Analista · Ativo');
  assert.equal(formatChangeBusinessField('type', 'TRANSFER', 'pt-BR'), 'Transferência');
  assert.equal(formatChangeBusinessField('effectiveOn', null, 'pt-BR'), 'Entra em vigor após a aprovação');
});
