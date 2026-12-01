import test from 'node:test';
import assert from 'node:assert/strict';
import { t, formatDate, formatNumber, apiErrorMessage } from '../dist/index.js';

test('uses the selected catalog and interpolates named values', () => {
  assert.equal(t('pt-BR', 'nav.attendance'), 'Ponto e férias');
  assert.equal(t('zh-CN', 'nav.attendance'), '考勤与假期');
  assert.equal(t('pt-BR', 'leave.employee', { name: 'Ana' }), 'Pessoa: Ana');
});

test('falls back to the key when a translation is missing', () => {
  assert.equal(t('zh-CN', 'missing.key'), 'missing.key');
});

test('formats dates and numbers with the selected locale', () => {
  const date = new Date('2026-11-29T12:00:00.000Z');
  assert.notEqual(formatDate('pt-BR', date), formatDate('zh-CN', date));
  assert.notEqual(formatNumber('pt-BR', 1234.5), formatNumber('zh-CN', 1234.5));
});

test('maps stable API error codes to safe messages in the selected locale', () => {
  assert.equal(apiErrorMessage('pt-BR', 'CONFLICT'), 'Os dados foram alterados. Atualize a página e tente novamente.');
  assert.equal(apiErrorMessage('zh-CN', 'CONFLICT'), '数据已发生变化，请刷新后重试。');
  assert.equal(apiErrorMessage('pt-BR', 'INTERNAL_ERROR'), 'Não foi possível concluir a solicitação. Tente novamente mais tarde.');
  assert.equal(apiErrorMessage('zh-CN', 'UNAUTHENTICATED'), '登录状态已失效，请重新登录。');
  assert.doesNotMatch(apiErrorMessage('zh-CN', 'INTERNAL_ERROR'), /password|token|stack|sql/i);
});
