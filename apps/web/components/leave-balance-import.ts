export type OpeningBalanceRow = { employeeNo: string; leaveTypeCode: string; unit: string; amount: string };
type ImportLocale = 'pt-BR' | 'zh-CN';

const l = (locale: ImportLocale, zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;

function parseCsv(text: string, locale: ImportLocale): unknown[][] {
  const matrix: string[][] = [], row: string[] = [];
  let field = '', quoted = false;
  const finishField = () => { row.push(field); field = ''; };
  const finishRow = () => { finishField(); matrix.push([...row]); row.length = 0; };
  const source = text.replace(/^\uFEFF/, '');
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') { field += '"'; index++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field.length === 0) quoted = true;
    else if (char === ',') finishField();
    else if (char === '\n') finishRow();
    else if (char === '\r') { if (source[index + 1] === '\n') index++; finishRow(); }
    else field += char;
  }
  if (quoted) throw new Error(l(locale, 'CSV 文件包含未闭合的引号。', 'O arquivo CSV tem aspas sem fechamento.'));
  if (field.length || row.length || (source.length > 0 && !/[\r\n]$/.test(source))) finishRow();
  return matrix;
}

export function parseOpeningBalanceRows(source: unknown[][], locale: ImportLocale = 'zh-CN'): OpeningBalanceRow[] {
  const header = source[0]?.map(value => String(value ?? '').trim().replace(/^\uFEFF/, '')) ?? [];
  if (!header.length || header.some(value => !value)) throw new Error(l(locale, '文件需要完整表头。', 'O arquivo precisa de um cabeçalho completo.'));
  if (new Set(header).size !== header.length) throw new Error(l(locale, '表头不能重复。', 'O cabeçalho não pode ter colunas repetidas.'));
  const required = ['employee_no', 'leave_type_code', 'unit', 'amount'];
  if (required.some(name => !header.includes(name))) throw new Error(l(locale, '必须包含 employee_no、leave_type_code、unit、amount 四列。', 'O arquivo deve conter as colunas employee_no, leave_type_code, unit e amount.'));
  if (header.some(name => !required.includes(name))) throw new Error(l(locale, '只支持 employee_no、leave_type_code、unit、amount 四列。', 'Somente as colunas employee_no, leave_type_code, unit e amount são aceitas.'));
  const index = Object.fromEntries(header.map((name, position) => [name, position]));
  const rows = source.slice(1).filter(row => row.some(value => value !== null && value !== undefined && value !== ''));
  if (rows.length < 1 || rows.length > 500) throw new Error(l(locale, '余额数据行数必须为1至500行。', 'O arquivo deve ter de 1 a 500 linhas de saldo.'));
  return rows.map((row, offset) => {
    const rowNumber = offset + 2, employeeValue = row[index.employee_no];
    const at = (column: string) => l(locale, `第${rowNumber}行 ${column}`, `Linha ${rowNumber}: ${column}`);
    if (typeof employeeValue === 'number') throw new Error(l(locale, `${at('employee_no')} 必须是文本，避免工号前导零丢失。`, `${at('employee_no')} deve ser texto para não perder zeros à esquerda da matrícula.`));
    const employeeNo = String(employeeValue ?? '').trim(), leaveTypeCode = String(row[index.leave_type_code] ?? '').trim();
    const unit = String(row[index.unit] ?? '').trim().toUpperCase();
    const rawAmount = row[index.amount], amount = typeof rawAmount === 'number' && Number.isFinite(rawAmount) ? String(rawAmount) : String(rawAmount ?? '').trim();
    if (!employeeNo || employeeNo.length > 100) throw new Error(l(locale, `${at('employee_no')} 无效。`, `${at('employee_no')} inválido.`));
    if (!leaveTypeCode || leaveTypeCode.length > 40) throw new Error(l(locale, `${at('leave_type_code')} 无效。`, `${at('leave_type_code')} inválido.`));
    if (!['WORKDAY', 'HALF_DAY', 'HOUR'].includes(unit)) throw new Error(l(locale, `${at('unit')} 必须为 WORKDAY、HALF_DAY 或 HOUR。`, `${at('unit')} deve ser WORKDAY, HALF_DAY ou HOUR.`));
    if (!/^(?:0|[1-9]\d{0,7})(?:\.\d{1,4})?$/.test(amount) || Number(amount) <= 0) throw new Error(l(locale, `${at('amount')} 必须为正数，最多8位整数和4位小数。`, `${at('amount')} deve ser positivo, com até 8 dígitos inteiros e 4 casas decimais.`));
    return { employeeNo, leaveTypeCode, unit, amount };
  });
}

export function parseOpeningBalanceCsv(text: string, locale: ImportLocale = 'zh-CN'): OpeningBalanceRow[] {
  return parseOpeningBalanceRows(parseCsv(text, locale), locale);
}
