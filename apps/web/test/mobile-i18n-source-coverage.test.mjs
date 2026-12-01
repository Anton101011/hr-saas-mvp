import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { scanTree } from './i18n-source-scanner.mjs';

const root = path.resolve(import.meta.dirname, '../../mobile');

test('Mobile production UI has localized copy and locale-aware formatting', () => {
  const findings = scanTree(root, ['app', 'components']);
  assert.equal(findings.length, 0, findings.map(item => `${item.file}:${item.line} ${item.kind}: ${item.text}`).join('\n'));
});
