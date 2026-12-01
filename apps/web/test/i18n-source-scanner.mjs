import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(path.resolve(import.meta.dirname, '../../package.json'));
const ts = require('typescript');
const cjk = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const localizedCalls = new Set(['t', 'label', 'localized', 'L', 'l', 'translate']);

function literalText(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isJsxText(node)) return node.getText().trim();
  return '';
}

function stringLiterals(node, output = []) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) output.push(node.text);
  ts.forEachChild(node, child => { stringLiterals(child, output); });
  return output;
}

function pairedTranslations(node) {
  if (!ts.isArrayLiteralExpression(node) || node.elements.length !== 2) return false;
  const values = node.elements.map(element => ts.isStringLiteral(element) || ts.isNoSubstitutionTemplateLiteral(element) ? element.text : '');
  if (values.some(value => !value)) return false;
  const translated = values.find(value => !cjk.test(value));
  return values.some(value => cjk.test(value)) && !!translated && translated.length >= 4 && !/^[A-Z\d_]+$/.test(translated);
}

function localizedContext(node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isCallExpression(parent) && ts.isIdentifier(parent.expression) && localizedCalls.has(parent.expression.text) && parent.arguments.some(argument => argument === node || argument.pos <= node.pos && argument.end >= node.end)) {
      return true;
    }
    if (ts.isConditionalExpression(parent) && parent.pos <= node.pos && parent.end >= node.end && /\b(locale|portuguese|pt)\b/i.test(parent.condition.getText())) {
      const branches = [...stringLiterals(parent.whenTrue), ...stringLiterals(parent.whenFalse)];
      if (branches.some(value => cjk.test(value)) && branches.some(value => value && !cjk.test(value))) return true;
    }
    if (ts.isArrayLiteralExpression(parent) && parent.pos <= node.pos && parent.end >= node.end && pairedTranslations(parent)) return true;
  }
  return false;
}

function internalIdentifier(node) {
  const parent = node.parent;
  if (parent && ts.isLiteralTypeNode(parent) && parent.literal === node) return true;
  if (parent && ts.isPropertyAssignment(parent) && parent.name === node) return true;
  if (parent && ts.isArrayLiteralExpression(parent)) {
    const owner = parent.parent;
    if (ts.isVariableDeclaration(owner) && ts.isIdentifier(owner.name) && owner.name.text === 'tabs') return true;
  }
  if (parent && ts.isCallExpression(parent) && parent.arguments.includes(node) && ts.isIdentifier(parent.expression) && ['setTab', 'useState'].includes(parent.expression.text)) return true;
  if (parent && ts.isBinaryExpression(parent) && (parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken || parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken)) {
    const other = parent.left === node ? parent.right : parent.right === node ? parent.left : null;
    if (other && ts.isIdentifier(other) && other.text === 'tab') return true;
  }
  return false;
}

function fixedLocaleCall(node) {
  if (!ts.isCallExpression(node) && !ts.isNewExpression(node)) return false;
  const expression = node.expression;
  const method = ts.isPropertyAccessExpression(expression) ? expression.name.text : '';
  const args = node.arguments ?? [];
  if (['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'].includes(method)) {
    return args.length === 0 || !!args[0] && ts.isStringLiteral(args[0]);
  }
  if (ts.isPropertyAccessExpression(expression) && ts.isIdentifier(expression.expression) && expression.expression.text === 'Intl' && ['DateTimeFormat', 'NumberFormat'].includes(expression.name.text)) {
    if (!args.length) {
      const usedForTimeZone = ts.isPropertyAccessExpression(node.parent) && node.parent.name.text === 'resolvedOptions';
      return !usedForTimeZone;
    }
    return ts.isStringLiteral(args[0]);
  }
  return false;
}

export function scanI18nSource(source, filename = 'source.tsx') {
  const sourceFile = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true, filename.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const findings = [];
  const add = (node, kind, text = literalText(node)) => {
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    findings.push({ file: filename, line: line + 1, start: node.getStart(sourceFile), end: node.end, kind, text: text.replace(/\s+/g, ' ').slice(0, 120) });
  };
  const visit = node => {
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      if (fixedLocaleCall(node)) add(node, 'fixed-format-locale', node.getText(sourceFile));
    }
    if (ts.isJsxText(node) && cjk.test(literalText(node))) add(node, 'raw-jsx-text');
    else if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && cjk.test(node.text) && !localizedContext(node) && !internalIdentifier(node)) {
      const inAttribute = !!node.parent && ts.isJsxAttribute(node.parent);
      add(node, inAttribute ? 'hardcoded-jsx-attribute' : 'hardcoded-cjk');
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return findings;
}

export function scanTree(root, directories) {
  const files = [];
  const collect = directory => {
    for (const name of readdirSync(directory)) {
      if (['node_modules', '.next', 'dist', 'test', '__tests__'].includes(name)) continue;
      const filename = path.join(directory, name), info = statSync(filename);
      if (info.isDirectory()) collect(filename);
      else if (/\.tsx?$/.test(name)) files.push(filename);
    }
  };
  for (const directory of directories) collect(path.join(root, directory));
  return files.flatMap(filename => scanI18nSource(readFileSync(filename, 'utf8'), path.relative(root, filename)))
    .sort((left, right) => left.file.localeCompare(right.file) || left.line - right.line || left.kind.localeCompare(right.kind));
}
