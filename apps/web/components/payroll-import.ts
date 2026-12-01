import { unzipSync } from 'fflate';

export type PayrollImportPayload = {
  period: string;
  currency: string;
  rows: { employeeNo: string; netAmount: string; lines: { itemName: string; amount: string }[] }[];
};

export function rejectFormulaCells(file: Uint8Array, documentName = '工资表') {
  const workbook = unzipSync(file);
  const decoder = new TextDecoder();
  for (const [name, contents] of Object.entries(workbook)) {
    if (/^xl\/worksheets\/sheet\d+\.xml$/.test(name) && /<f(?:\s|>)/i.test(decoder.decode(contents))) {
      throw new Error(`${documentName}不能包含公式，请先将结果另存为数值后导入。`);
    }
  }
}

const text = (value: unknown) => typeof value === 'string' ? value.trim() : value instanceof Date ? value.toISOString().slice(0, 10) : '';
function decimal(value: unknown, label: string) {
  const result = typeof value === 'number' && Number.isFinite(value) ? String(value) : text(value);
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(result)) throw new Error(`${label}必须是最多12位整数、2位小数的非负金额。`);
  return result;
}

export function parsePayrollRows(source: unknown[][]): PayrollImportPayload {
  const header = source[0]?.map(text) ?? [];
  if (header.some(name => !name)) throw new Error('表头不能为空。');
  if (new Set(header).size !== header.length) throw new Error('表头不能重复。');
  const required = ['employee_no', 'period', 'currency', 'net_amount'];
  if (required.some(name => !header.includes(name))) throw new Error('必须包含 employee_no、period、currency、net_amount 四列。');
  const index = Object.fromEntries(header.map((name, position) => [name, position]));
  const lineNames = header.filter(name => !required.includes(name));
  if (lineNames.length > 30) throw new Error('工资明细列不能超过30列。');
  const values = source.slice(1).filter(row => row.some(value => value !== null && value !== undefined && value !== ''));
  if (values.length < 1 || values.length > 500) throw new Error('工资数据行数必须为1至500行。');
  const periods = new Set<string>(), currencies = new Set<string>(), employees = new Set<string>();
  const rows = values.map((row, offset) => {
    const rowNumber = offset + 2;
    const employeeNo = text(row[index.employee_no]);
    const period = text(row[index.period]);
    const currency = text(row[index.currency]);
    if (!employeeNo || employeeNo.length > 100) throw new Error(`第${rowNumber}行 employee_no 无效。`);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new Error(`第${rowNumber}行 period 格式应为 YYYY-MM。`);
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error(`第${rowNumber}行 currency 应为3位大写代码。`);
    if (employees.has(employeeNo)) throw new Error(`第${rowNumber}行员工编号重复：${employeeNo}。`);
    employees.add(employeeNo); periods.add(period); currencies.add(currency);
    const netAmount = decimal(row[index.net_amount], `第${rowNumber}行 net_amount`);
    const lines = lineNames.flatMap(itemName => {
      const value = row[index[itemName]];
      return value === null || value === undefined || value === '' ? [] : [{ itemName, amount: decimal(value, `第${rowNumber}行 ${itemName}`) }];
    });
    return { employeeNo, netAmount, lines };
  });
  if (periods.size !== 1 || currencies.size !== 1) throw new Error('同一批次只能包含一个期间和一种币种。');
  return { period: [...periods][0], currency: [...currencies][0], rows };
}
