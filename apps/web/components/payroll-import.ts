import { unzipSync } from 'fflate';

export type PayrollImportPayload = {
  period: string;
  currency: string;
  rows: { employeeNo: string; netAmount: string; lines: { itemName: string; amount: string }[] }[];
};
export type ImportLocale = 'pt-BR' | 'zh-CN';

const l = (locale: ImportLocale, zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;

export function rejectFormulaCells(file: Uint8Array, documentName?: string, locale: ImportLocale = 'zh-CN') {
  const workbook = unzipSync(file);
  const decoder = new TextDecoder();
  const name = documentName ?? l(locale, '工资表', 'A planilha da folha');
  for (const [entry, contents] of Object.entries(workbook)) {
    if (/^xl\/worksheets\/sheet\d+\.xml$/.test(entry) && /<f(?:\s|>)/i.test(decoder.decode(contents))) {
      throw new Error(l(locale, `${name}不能包含公式，请先将结果另存为数值后导入。`, `${name} não pode conter fórmulas. Salve os resultados como valores antes de importar.`));
    }
  }
}

const text = (value: unknown) => typeof value === 'string' ? value.trim() : value instanceof Date ? value.toISOString().slice(0, 10) : '';
function decimal(value: unknown, label: string, locale: ImportLocale) {
  const result = typeof value === 'number' && Number.isFinite(value) ? String(value) : text(value);
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(result)) throw new Error(l(locale, `${label}必须是最多12位整数、2位小数的非负金额。`, `${label} deve ser um valor não negativo com até 12 dígitos inteiros e 2 casas decimais.`));
  return result;
}

export function parsePayrollRows(source: unknown[][], locale: ImportLocale = 'zh-CN'): PayrollImportPayload {
  const header = source[0]?.map(text) ?? [];
  if (header.some(name => !name)) throw new Error(l(locale, '表头不能为空。', 'O cabeçalho não pode ter colunas vazias.'));
  if (new Set(header).size !== header.length) throw new Error(l(locale, '表头不能重复。', 'O cabeçalho não pode ter colunas repetidas.'));
  const required = ['employee_no', 'period', 'currency', 'net_amount'];
  if (required.some(name => !header.includes(name))) throw new Error(l(locale, '必须包含 employee_no、period、currency、net_amount 四列。', 'A planilha deve conter as colunas employee_no, period, currency e net_amount.'));
  const index = Object.fromEntries(header.map((name, position) => [name, position]));
  const lineNames = header.filter(name => !required.includes(name));
  if (lineNames.length > 30) throw new Error(l(locale, '工资明细列不能超过30列。', 'São permitidas no máximo 30 colunas de rubricas.'));
  const values = source.slice(1).filter(row => row.some(value => value !== null && value !== undefined && value !== ''));
  if (values.length < 1 || values.length > 500) throw new Error(l(locale, '工资数据行数必须为1至500行。', 'A planilha deve ter de 1 a 500 linhas de dados.'));
  const periods = new Set<string>(), currencies = new Set<string>(), employees = new Set<string>();
  const rows = values.map((row, offset) => {
    const rowNumber = offset + 2;
    const at = (column: string) => l(locale, `第${rowNumber}行 ${column}`, `Linha ${rowNumber}: ${column}`);
    const employeeNo = text(row[index.employee_no]);
    const period = text(row[index.period]);
    const currency = text(row[index.currency]);
    if (!employeeNo || employeeNo.length > 100) throw new Error(l(locale, `${at('employee_no')} 无效。`, `${at('employee_no')} inválido.`));
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new Error(l(locale, `${at('period')} 格式应为 YYYY-MM。`, `${at('period')} deve estar no formato AAAA-MM.`));
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error(l(locale, `${at('currency')} 应为3位大写代码。`, `${at('currency')} deve ser um código de 3 letras maiúsculas.`));
    if (employees.has(employeeNo)) throw new Error(l(locale, `第${rowNumber}行员工编号重复：${employeeNo}。`, `Linha ${rowNumber}: matrícula repetida (${employeeNo}).`));
    employees.add(employeeNo); periods.add(period); currencies.add(currency);
    const netAmount = decimal(row[index.net_amount], at('net_amount'), locale);
    const lines = lineNames.flatMap(itemName => {
      const value = row[index[itemName]];
      return value === null || value === undefined || value === '' ? [] : [{ itemName, amount: decimal(value, at(itemName), locale) }];
    });
    return { employeeNo, netAmount, lines };
  });
  if (periods.size !== 1 || currencies.size !== 1) throw new Error(l(locale, '同一批次只能包含一个期间和一种币种。', 'Cada lote deve conter uma única competência e uma única moeda.'));
  return { period: [...periods][0], currency: [...currencies][0], rows };
}
