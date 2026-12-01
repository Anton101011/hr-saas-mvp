import test from 'node:test';
import assert from 'node:assert/strict';
import { scanI18nSource } from './i18n-source-scanner.mjs';

test('scanner accepts locale pairs and rejects raw UI text and fixed format locales', () => {
  const source = `
    const label = (locale) => locale === 'pt-BR' ? 'Salvo' : '已保存';
    const statusLabels = [['草稿', 'Rascunho'], ['已发布', 'Publicado']];
    const mixedCodes = ['阻断', 'HC'];
    const translated = label(locale);
    const hardcoded = '读取失败';
    const date = new Date().toLocaleString('zh-CN');
    const dynamicDate = new Date().toLocaleString(locale);
    const view = <><span>正在加载</span><button aria-label="关闭">{translated}</button></>;
  `;
  const findings = scanI18nSource(source, 'sample.tsx');
  assert.deepEqual(findings.map(item => item.kind), [
    'hardcoded-cjk', 'hardcoded-cjk', 'fixed-format-locale', 'raw-jsx-text', 'hardcoded-jsx-attribute',
  ]);
});

test('scanner ignores internal route identifiers while still reporting untranslated labels', () => {
  const findings = scanI18nSource(`
    type Tab = '首页' | '考勤';
    const tabLabels = { '首页': 'home.tab' };
    const tabs = ['首页', '组织'];
    const [tab, setTab] = useState('首页');
    const open = () => setTab('考勤');
    const selected = tab === '首页';
    const label = '仍未翻译';
  `, 'routes.tsx');
  assert.deepEqual(findings.map(item => item.text), ['仍未翻译']);
});
