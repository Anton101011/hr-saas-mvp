/**
 * Brazilian monthly payroll (CLT) as a pure calculation. All money is in integer centavos; every line is rounded
 * half-up to the centavo. Tables are effective-dated and must be confirmed by the company's accountant before use.
 */

export type InssBracket = { upTo: number; rate: number };
export type IrrfBracket = { upTo: number | null; rate: number; deduct: number };
export type IrrfReduction = { fullUpTo: number; partialUpTo: number; constant: number; factor: number; base: 'GROSS_TAXABLE' | 'CALCULATION_BASE' };

export type BrPayrollTables = {
  minimumWage: number;
  inss: InssBracket[];
  irrf: IrrfBracket[];
  irrfDependentDeduction: number;
  irrfSimplifiedDeduction: number;
  irrfReduction: IrrfReduction | null;
  fgtsPercent: number;
  salarioFamilia: { incomeLimit: number; quota: number };
  transportVoucherPercent: number;
};

/** Values published for 2026: INSS by Portaria Interministerial MPS/MF 13/2026; IRRF by Lei 15.270/2025. */
export const BR_DEFAULT_TABLES: { effectiveFrom: string; source: string; tables: BrPayrollTables }[] = [{
  effectiveFrom: '2026-01-01',
  source: 'Portaria Interministerial MPS/MF 13/2026; Lei 9.250/1995 com Lei 15.270/2025',
  tables: {
    minimumWage: 162100,
    inss: [{ upTo: 162100, rate: 7.5 }, { upTo: 290284, rate: 9 }, { upTo: 435427, rate: 12 }, { upTo: 847555, rate: 14 }],
    irrf: [{ upTo: 242880, rate: 0, deduct: 0 }, { upTo: 282665, rate: 7.5, deduct: 18216 }, { upTo: 375105, rate: 15, deduct: 39416 }, { upTo: 466468, rate: 22.5, deduct: 67549 }, { upTo: null, rate: 27.5, deduct: 90873 }],
    irrfDependentDeduction: 18959,
    irrfSimplifiedDeduction: 60720,
    irrfReduction: { fullUpTo: 500000, partialUpTo: 735000, constant: 97862, factor: 0.133145, base: 'GROSS_TAXABLE' },
    fgtsPercent: 8,
    salarioFamilia: { incomeLimit: 198038, quota: 6754 },
    transportVoucherPercent: 6,
  },
}];

const cents = (value: number): number => Math.round(value + Number.EPSILON * Math.sign(value));
const isInt = (value: unknown, min = 0): value is number => typeof value === 'number' && Number.isInteger(value) && value >= min;
const isPercent = (value: unknown, max = 100): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max;

/** Validates a tables object (from defaults or a tenant override) and returns it, or throws with the first problem. */
export function normalizeTables(raw: unknown): BrPayrollTables {
  const t = raw as Partial<BrPayrollTables> | null;
  const fail = (field: string): never => { throw new Error(`Invalid payroll table field: ${field}`); };
  if (!t || typeof t !== 'object') fail('tables');
  if (!isInt(t!.minimumWage, 1)) fail('minimumWage');
  if (!Array.isArray(t!.inss) || !t!.inss.length) fail('inss');
  t!.inss!.forEach((row, i) => { if (!isInt(row?.upTo, 1) || !isPercent(row.rate, 50) || (i > 0 && row.upTo <= t!.inss![i - 1].upTo)) fail(`inss[${i}]`); });
  if (!Array.isArray(t!.irrf) || !t!.irrf.length) fail('irrf');
  t!.irrf!.forEach((row, i) => {
    const last = i === t!.irrf!.length - 1;
    if (!isPercent(row?.rate, 50) || !isInt(row.deduct) || (last ? row.upTo !== null : !isInt(row.upTo, 1)) || (i > 0 && !last && (row.upTo as number) <= (t!.irrf![i - 1].upTo as number))) fail(`irrf[${i}]`);
  });
  if (!isInt(t!.irrfDependentDeduction)) fail('irrfDependentDeduction');
  if (!isInt(t!.irrfSimplifiedDeduction)) fail('irrfSimplifiedDeduction');
  const r = t!.irrfReduction;
  if (r !== null && (typeof r !== 'object' || !isInt(r?.fullUpTo) || !isInt(r.partialUpTo) || r.partialUpTo < r.fullUpTo || !isInt(r.constant) || !isPercent(r.factor, 1) || !['GROSS_TAXABLE', 'CALCULATION_BASE'].includes(r.base))) fail('irrfReduction');
  if (!isPercent(t!.fgtsPercent, 20)) fail('fgtsPercent');
  if (!t!.salarioFamilia || !isInt(t!.salarioFamilia.incomeLimit) || !isInt(t!.salarioFamilia.quota)) fail('salarioFamilia');
  if (!isPercent(t!.transportVoucherPercent, 6)) fail('transportVoucherPercent');
  return t as BrPayrollTables;
}

/** Progressive INSS: each slice of the contribution base is charged at its bracket rate; nothing above the ceiling. */
export function inssContribution(base: number, brackets: InssBracket[]): number {
  let total = 0, floor = 0;
  for (const bracket of brackets) {
    if (base <= floor) break;
    total += (Math.min(base, bracket.upTo) - floor) * bracket.rate / 100;
    floor = bracket.upTo;
  }
  return cents(total);
}

/** Monthly IRRF: table tax on the calculation base, then the 2026 reduction (never below zero). */
export function irrfTax(input: { grossTaxable: number; inss: number; dependents: number; alimony?: number; allowSimplified?: boolean }, tables: BrPayrollTables): { base: number; deduction: 'LEGAL' | 'SIMPLIFIED'; tableTax: number; reduction: number; tax: number } {
  const legal = input.inss + input.dependents * tables.irrfDependentDeduction + (input.alimony ?? 0);
  // The simplified monthly discount applies to monthly pay only; the 13th salary is taxed exclusively with legal deductions.
  const simplified = input.allowSimplified === false ? 0 : tables.irrfSimplifiedDeduction;
  const deduction = simplified > legal ? 'SIMPLIFIED' as const : 'LEGAL' as const;
  const base = Math.max(0, input.grossTaxable - Math.max(legal, simplified));
  const bracket = tables.irrf.find(row => row.upTo === null || base <= row.upTo) ?? tables.irrf[tables.irrf.length - 1];
  const tableTax = Math.max(0, cents(base * bracket.rate / 100 - bracket.deduct));
  let reduction = 0;
  const r = tables.irrfReduction;
  if (r && tableTax > 0) {
    const reference = r.base === 'GROSS_TAXABLE' ? input.grossTaxable : base;
    if (reference <= r.fullUpTo) reduction = tableTax;
    else if (reference <= r.partialUpTo) reduction = Math.min(tableTax, Math.max(0, cents(r.constant - r.factor * reference)));
  }
  return { base, deduction, tableTax, reduction, tax: tableTax - reduction };
}

export type PayLineKind = 'EARNING' | 'DEDUCTION' | 'INFO';
export type PayLine = { code: string; kind: PayLineKind; reference: string | null; amount: number };

export type BrPayInput = {
  period: { start: string; end: string };
  salary: { type: 'MONTHLY' | 'HOURLY'; amount: number; monthlyHours: number };
  /** Admission inside the month prorates a monthly salary by commercial days (30-day month). */
  hireDate: string | null;
  /** Working days and paid rest days (Sundays and holidays) of the month, for the DSR on variable pay. */
  calendar: { businessDays: number; restDays: number };
  attendance: {
    workedMinutes: number; overtimeMinutes: number; restDayWorkMinutes: number; nightReducedMinutes: number;
    payOvertimeMinutes: number; payOvertimeTier2Minutes: number; payRestDayMinutes: number;
    unpaidShortfallMinutes: number; dsrLossWeeks: number;
  } | null;
  premiums: { overtime: number; overtimeTier2: number; restDay: number; night: number };
  /** Approved vacation days in this month (paid on the vacation receipt) and their INSS competence share. */
  vacation?: { days: number; coversMonth: boolean; remuneration: number; inss: number } | null;
  profile: { irrfDependents: number; salarioFamiliaChildren: number; transportVoucher: boolean; transportVoucherCost: number | null; alimonyPercent: number };
  tables: BrPayrollTables;
};

export type BrPayResult = {
  lines: PayLine[];
  gross: number;
  deductions: number;
  net: number;
  inssBase: number;
  inss: number;
  irrfBase: number;
  irrf: number;
  fgtsBase: number;
  fgts: number;
  hourlyRate: number;
  warnings: string[];
};

const days = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
const hours = (minutes: number): string => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;

/** Calculates one employee's monthly payslip. */
export function calculateBrPayslip(input: BrPayInput): BrPayResult {
  const { salary, tables, profile, premiums } = input;
  const a = input.attendance;
  const warnings: string[] = [];
  const lines: PayLine[] = [];
  const add = (code: string, kind: PayLineKind, reference: string | null, amount: number): void => { if (amount > 0) lines.push({ code, kind, reference, amount }); };
  if (!a) warnings.push('NO_ATTENDANCE');
  const hourlyRate = salary.type === 'MONTHLY' ? salary.amount / salary.monthlyHours : salary.amount;
  const minuteValue = (minutes: number, factor: number): number => cents(hourlyRate * factor * minutes / 60);

  // Base pay
  let basePay: number, baseReference: string;
  if (salary.type === 'MONTHLY') {
    const hiredInside = input.hireDate !== null && input.hireDate > input.period.start && input.hireDate <= input.period.end;
    // Commercial month (30 days): an admission on day D pays 30 - (D - 1) days, at least one.
    let paidDays = hiredInside ? Math.max(1, Math.min(30, 30 - (days(input.period.start, input.hireDate!) - 1))) : 30;
    // Days on vacation were paid on the vacation receipt; a month spent entirely on vacation pays no salary.
    const vacation = input.vacation;
    if (vacation && vacation.days > 0) { paidDays = vacation.coversMonth ? 0 : Math.max(0, paidDays - vacation.days); warnings.push('ON_VACATION'); }
    basePay = paidDays === 30 ? salary.amount : cents(salary.amount * paidDays / 30);
    baseReference = `${paidDays}d`;
    if (hiredInside) warnings.push('PRORATED_ADMISSION');
  } else {
    const ordinary = a ? Math.max(0, a.workedMinutes - a.overtimeMinutes - a.restDayWorkMinutes) : 0;
    basePay = minuteValue(ordinary, 1);
    baseReference = hours(ordinary);
  }
  add('SALARIO', 'EARNING', baseReference, basePay);
  if (salary.type === 'HOURLY' && input.calendar.businessDays > 0) add('DSR_HORISTA', 'EARNING', `${input.calendar.restDays}/${input.calendar.businessDays}`, cents(basePay * input.calendar.restDays / input.calendar.businessDays));

  // Variable pay from the closed attendance period
  let variable = 0;
  if (a) {
    const tier2 = Math.min(a.payOvertimeTier2Minutes, a.payOvertimeMinutes), tier1 = a.payOvertimeMinutes - tier2;
    const items: [string, number, number, number][] = [
      ['HORA_EXTRA', tier1, 1 + premiums.overtime / 100, premiums.overtime],
      ['HORA_EXTRA_FAIXA2', tier2, 1 + premiums.overtimeTier2 / 100, premiums.overtimeTier2],
      ['HORA_EXTRA_DSR_FERIADO', a.payRestDayMinutes, 1 + premiums.restDay / 100, premiums.restDay],
      ['ADICIONAL_NOTURNO', a.nightReducedMinutes, premiums.night / 100, premiums.night],
    ];
    for (const [code, minutes, factor, percent] of items) {
      const value = minuteValue(minutes, factor);
      add(code, 'EARNING', `${hours(minutes)} @${percent}%`, value);
      variable += minutes > 0 ? value : 0;
    }
    // Reflexo of habitual overtime and night premium on the paid weekly rest (Lei 605/1949, TST Súmula 172).
    if (variable > 0 && input.calendar.businessDays > 0) add('DSR_VARIAVEIS', 'EARNING', `${input.calendar.restDays}/${input.calendar.businessDays}`, cents(variable * input.calendar.restDays / input.calendar.businessDays));
  }
  const taxableEarnings = lines.filter(line => line.kind === 'EARNING').reduce((sum, line) => sum + line.amount, 0);

  // Absences reduce the contribution and tax base
  let absences = 0;
  if (a && salary.type === 'MONTHLY') {
    const shortfall = minuteValue(a.unpaidShortfallMinutes, 1);
    add('FALTAS_ATRASOS', 'DEDUCTION', hours(a.unpaidShortfallMinutes), shortfall);
    const dsrLoss = cents(salary.amount / 30 * a.dsrLossWeeks);
    add('DSR_PERDIDO', 'DEDUCTION', `${a.dsrLossWeeks}`, dsrLoss);
    absences = (a.unpaidShortfallMinutes > 0 ? shortfall : 0) + (a.dsrLossWeeks > 0 ? dsrLoss : 0);
  }
  const remuneration = Math.max(0, taxableEarnings - absences);
  if (remuneration < taxableEarnings && absences > taxableEarnings) warnings.push('ABSENCES_EXCEED_PAY');

  // Salário-família is paid by the employer and offset against INSS; it is not remuneration.
  if (profile.salarioFamiliaChildren > 0 && remuneration <= tables.salarioFamilia.incomeLimit) add('SALARIO_FAMILIA', 'EARNING', `${profile.salarioFamiliaChildren}`, tables.salarioFamilia.quota * profile.salarioFamiliaChildren);

  // INSS of the competence covers salary and the vacation share together; what the receipt already withheld is credited.
  const vac = input.vacation && input.vacation.days > 0 ? input.vacation : null;
  const ceiling = tables.inss[tables.inss.length - 1].upTo;
  const inssBase = Math.min(remuneration, ceiling);
  const inss = vac ? Math.max(0, inssContribution(remuneration + vac.remuneration, tables.inss) - vac.inss) : inssContribution(remuneration, tables.inss);
  add('INSS', 'DEDUCTION', vac ? `férias ${vac.days}d` : inssBase > 0 ? `${(inss / inssBase * 100).toFixed(2)}%` : null, inss);
  if (vac) lines.push({ code: 'FERIAS_NO_MES', kind: 'INFO', reference: `${vac.days}d`, amount: vac.remuneration });

  const alimony = profile.alimonyPercent > 0 ? cents((remuneration - inss) * profile.alimonyPercent / 100) : 0;
  const ir = irrfTax({ grossTaxable: remuneration, inss, dependents: profile.irrfDependents, alimony }, tables);
  add('IRRF', 'DEDUCTION', ir.deduction === 'SIMPLIFIED' ? 'simplificado' : `${profile.irrfDependents} dep.`, ir.tax);
  if (ir.reduction > 0) lines.push({ code: 'IRRF_REDUCAO_LEI_15270', kind: 'INFO', reference: null, amount: ir.reduction });
  add('PENSAO_ALIMENTICIA', 'DEDUCTION', `${profile.alimonyPercent}%`, alimony);

  if (profile.transportVoucher) {
    // Employee share is capped at 6% of base salary and never more than the voucher's cost (Lei 7.418/1985).
    const share = cents(basePay * tables.transportVoucherPercent / 100);
    add('VALE_TRANSPORTE', 'DEDUCTION', `${tables.transportVoucherPercent}%`, profile.transportVoucherCost === null ? share : Math.min(share, profile.transportVoucherCost));
  }

  const fgtsBase = remuneration;
  const fgts = cents(fgtsBase * tables.fgtsPercent / 100);
  add('FGTS', 'INFO', `${tables.fgtsPercent}%`, fgts);

  const gross = lines.filter(line => line.kind === 'EARNING').reduce((sum, line) => sum + line.amount, 0);
  const deductions = lines.filter(line => line.kind === 'DEDUCTION').reduce((sum, line) => sum + line.amount, 0);
  const net = gross - deductions;
  if (net < 0) warnings.push('NEGATIVE_NET');
  if (salary.type === 'MONTHLY' && salary.amount < tables.minimumWage * salary.monthlyHours / 220) warnings.push('BELOW_MINIMUM_WAGE');
  return { lines, gross, deductions, net, inssBase, inss, irrfBase: ir.base, irrf: ir.tax, fgtsBase, fgts, hourlyRate, warnings };
}

/** Line codes of habitual variable pay whose yearly average integrates the 13th salary (and vacation pay). */
export const VARIABLE_PAY_CODES = ['HORA_EXTRA', 'HORA_EXTRA_FAIXA2', 'HORA_EXTRA_DSR_FERIADO', 'ADICIONAL_NOTURNO', 'DSR_VARIAVEIS'] as const;

/**
 * Twelfths (avos) of the 13th salary earned in a year up to a month: a calendar month counts when the employee was
 * employed for at least 15 days of it (Lei 4.090/1962, art. 1º, §2º).
 */
export function thirteenthAvos(year: number, throughMonth: number, hireDate: string | null): number {
  let avos = 0;
  for (let month = 1; month <= throughMonth; month++) {
    const first = `${year}-${String(month).padStart(2, '0')}-01`;
    const last = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
    if (hireDate !== null && hireDate > last) continue;
    const from = hireDate !== null && hireDate > first ? hireDate : first;
    if (days(from, last) >= 15) avos++;
  }
  return avos;
}

export type BrThirteenthInput = {
  installment: 'FIRST' | 'SECOND';
  year: number;
  hireDate: string | null;
  salary: { type: 'MONTHLY' | 'HOURLY'; amount: number; monthlyHours: number };
  /** Monthly average of habitual variable pay over the approved payrolls of the year. */
  variableAverage: number;
  /** What the 1st installment paid, deducted from the 2nd. */
  firstInstallmentPaid: number;
  profile: { irrfDependents: number; alimonyPercent: number };
  tables: BrPayrollTables;
};

/**
 * 13th salary (Lei 4.090/1962 and 4.749/1965). The 1st installment is half of the year's amount, with no INSS or
 * IRRF. The 2nd settles the full amount: INSS on the whole 13th, IRRF taxed exclusively (separately from the month's
 * pay) with legal deductions only, and the 1st installment deducted. FGTS is due on each installment.
 */
export function calculateBrThirteenth(input: BrThirteenthInput): BrPayResult & { avos: number; full: number } {
  const { salary, tables, profile } = input;
  const warnings: string[] = [];
  const lines: PayLine[] = [];
  const add = (code: string, kind: PayLineKind, reference: string | null, amount: number): void => { if (amount > 0) lines.push({ code, kind, reference, amount }); };
  const hourlyRate = salary.type === 'MONTHLY' ? salary.amount / salary.monthlyHours : salary.amount;
  const monthlyBase = salary.type === 'MONTHLY' ? salary.amount : cents(salary.amount * salary.monthlyHours);
  if (salary.type === 'HOURLY') warnings.push('HOURLY_13TH_BASE');
  // Avos are projected to December for both installments: a full-year employee's advance is half a month's pay.
  const avos = thirteenthAvos(input.year, 12, input.hireDate);
  const salaryPart = cents(monthlyBase * avos / 12);
  const variablePart = cents(input.variableAverage * avos / 12);
  const full = salaryPart + variablePart;
  const reference = `${avos}/12`;

  if (input.installment === 'FIRST') {
    add('DECIMO_TERCEIRO_ADIANTAMENTO', 'EARNING', reference, cents(salaryPart / 2));
    add('DECIMO_TERCEIRO_MEDIAS_ADIANTAMENTO', 'EARNING', reference, cents(variablePart / 2));
    const gross = lines.reduce((sum, line) => sum + line.amount, 0);
    const fgts = cents(gross * tables.fgtsPercent / 100);
    add('FGTS', 'INFO', `${tables.fgtsPercent}%`, fgts);
    return { lines, gross, deductions: 0, net: gross, inssBase: 0, inss: 0, irrfBase: 0, irrf: 0, fgtsBase: gross, fgts, hourlyRate, warnings, avos, full };
  }

  add('DECIMO_TERCEIRO', 'EARNING', reference, salaryPart);
  add('DECIMO_TERCEIRO_MEDIAS', 'EARNING', reference, variablePart);
  const advance = Math.min(input.firstInstallmentPaid, full);
  if (input.firstInstallmentPaid === 0 && full > 0) warnings.push('NO_FIRST_INSTALLMENT');
  add('DECIMO_TERCEIRO_ADIANTAMENTO_DESCONTO', 'DEDUCTION', null, advance);
  const inssBase = Math.min(full, tables.inss[tables.inss.length - 1].upTo);
  const inss = inssContribution(full, tables.inss);
  add('INSS_13', 'DEDUCTION', inssBase > 0 ? `${(inss / inssBase * 100).toFixed(2)}%` : null, inss);
  const alimony = profile.alimonyPercent > 0 ? cents((full - inss) * profile.alimonyPercent / 100) : 0;
  const ir = irrfTax({ grossTaxable: full, inss, dependents: profile.irrfDependents, alimony, allowSimplified: false }, tables);
  add('IRRF_13', 'DEDUCTION', `${profile.irrfDependents} dep.`, ir.tax);
  if (ir.reduction > 0) lines.push({ code: 'IRRF_REDUCAO_LEI_15270', kind: 'INFO', reference: null, amount: ir.reduction });
  add('PENSAO_ALIMENTICIA', 'DEDUCTION', `${profile.alimonyPercent}%`, alimony);
  const fgtsBase = full - advance;
  const fgts = cents(fgtsBase * tables.fgtsPercent / 100);
  add('FGTS', 'INFO', `${tables.fgtsPercent}%`, fgts);
  const gross = lines.filter(line => line.kind === 'EARNING').reduce((sum, line) => sum + line.amount, 0);
  const deductions = lines.filter(line => line.kind === 'DEDUCTION').reduce((sum, line) => sum + line.amount, 0);
  const net = gross - deductions;
  if (net < 0) warnings.push('NEGATIVE_NET');
  return { lines, gross, deductions, net, inssBase, inss, irrfBase: ir.base, irrf: ir.tax, fgtsBase, fgts, hourlyRate, warnings, avos, full };
}

const addDays = (day: string, count: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000).toISOString().slice(0, 10);
const monthEnd = (day: string): string => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).toISOString().slice(0, 10);

/** Vacation days earned in an acquisition period after unjustified absences (CLT art. 130). */
export function vacationEntitlement(unjustifiedAbsences: number): number {
  if (unjustifiedAbsences <= 5) return 30;
  if (unjustifiedAbsences <= 14) return 24;
  if (unjustifiedAbsences <= 23) return 18;
  if (unjustifiedAbsences <= 32) return 12;
  return 0;
}

/** Acquisition periods (12 months from admission, CLT art. 130) up to a date, each with its concession deadline (art. 134). */
export function acquisitionPeriods(hireDate: string, asOf: string): { start: string; end: string; concessionEnd: string; complete: boolean }[] {
  const periods: { start: string; end: string; concessionEnd: string; complete: boolean }[] = [];
  const shift = (day: string, years: number): string => {
    const [y, m, d] = day.split('-').map(Number);
    const at = new Date(Date.UTC(y + years, m - 1, d));
    // 29 February rolls back to 28 February in non-leap years.
    return at.getUTCMonth() !== m - 1 ? new Date(Date.UTC(y + years, m, 0)).toISOString().slice(0, 10) : at.toISOString().slice(0, 10);
  };
  for (let n = 0; n < 60; n++) {
    const start = shift(hireDate, n);
    if (start > asOf) break;
    const end = addDays(shift(hireDate, n + 1), -1);
    periods.push({ start, end, concessionEnd: addDays(shift(hireDate, n + 2), -1), complete: end < asOf });
  }
  return periods;
}

/** Vacation days falling in each calendar month of [start, start + days - 1]. */
export function vacationMonths(start: string, days: number): { period: string; days: number; coversMonth: boolean }[] {
  const end = addDays(start, days - 1), result: { period: string; days: number; coversMonth: boolean }[] = [];
  for (let from = start; from <= end; from = addDays(monthEnd(from), 1)) {
    const to = monthEnd(from) < end ? monthEnd(from) : end;
    result.push({ period: from.slice(0, 7), days: Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1, coversMonth: from.endsWith('-01') && to === monthEnd(from) });
  }
  return result;
}

export type BrVacationInput = {
  startDate: string;
  days: number;
  /** Days sold back to the employer (abono pecuniário, art. 143): at most a third of the entitlement. */
  abonoDays: number;
  /** Days enjoyed after the concession period ends: those are paid in double (art. 137). */
  doubleDays: number;
  salary: { type: 'MONTHLY' | 'HOURLY'; amount: number; monthlyHours: number };
  variableAverage: number;
  profile: { irrfDependents: number; alimonyPercent: number };
  tables: BrPayrollTables;
};
export type BrVacationResult = BrPayResult & { endDate: string; paymentDate: string; returnDate: string; competences: { period: string; days: number; remuneration: number; inss: number }[] };

/**
 * Vacation receipt (recibo de férias): pay for the enjoyed days plus the constitutional third, paid two days before the
 * start (art. 145). INSS is due by the month each day falls in, so it is split by competence and later combined with
 * that month's payroll. IRRF is withheld separately at payment. The abono pecuniário and its third carry no INSS, IRRF
 * or FGTS; the double for late concession carries no INSS (Lei 8.212, art. 28, §9º).
 */
export function calculateBrVacation(input: BrVacationInput): BrVacationResult {
  const { salary, tables, profile } = input;
  const warnings: string[] = [];
  const lines: PayLine[] = [];
  const add = (code: string, kind: PayLineKind, reference: string | null, amount: number): void => { if (amount > 0) lines.push({ code, kind, reference, amount }); };
  const hourlyRate = salary.type === 'MONTHLY' ? salary.amount / salary.monthlyHours : salary.amount;
  const monthlyBase = salary.type === 'MONTHLY' ? salary.amount : cents(salary.amount * salary.monthlyHours);
  if (salary.type === 'HOURLY') warnings.push('HOURLY_VACATION_BASE');

  const pay = cents(monthlyBase * input.days / 30), averages = cents(input.variableAverage * input.days / 30);
  const third = cents((pay + averages) / 3);
  add('FERIAS', 'EARNING', `${input.days}d`, pay);
  add('FERIAS_MEDIAS', 'EARNING', `${input.days}d`, averages);
  add('FERIAS_TERCO', 'EARNING', '1/3', third);
  const remuneration = pay + averages + third;
  const double = input.doubleDays > 0 ? cents(remuneration * Math.min(input.doubleDays, input.days) / input.days) : 0;
  add('FERIAS_DOBRO', 'EARNING', `${Math.min(input.doubleDays, input.days)}d art. 137`, double);
  const abono = cents((monthlyBase + input.variableAverage) * input.abonoDays / 30), abonoThird = cents(abono / 3);
  add('ABONO_PECUNIARIO', 'EARNING', `${input.abonoDays}d`, abono);
  add('ABONO_PECUNIARIO_TERCO', 'EARNING', '1/3', abonoThird);

  // INSS by competence: each month's share of the vacation remuneration, the last month taking the rounding remainder.
  const months = vacationMonths(input.startDate, input.days);
  let allotted = 0;
  const competences = months.map((month, index) => {
    const share = index === months.length - 1 ? remuneration - allotted : cents(remuneration * month.days / input.days);
    allotted += share;
    return { period: month.period, days: month.days, remuneration: share, inss: inssContribution(share, tables.inss) };
  });
  const inss = competences.reduce((sum, row) => sum + row.inss, 0);
  if (months.length > 1) warnings.push('VACATION_SPANS_MONTHS');
  add('INSS_FERIAS', 'DEDUCTION', competences.map(row => row.period).join('+'), inss);

  const grossTaxable = remuneration + double;
  const alimony = profile.alimonyPercent > 0 ? cents((grossTaxable - inss) * profile.alimonyPercent / 100) : 0;
  const ir = irrfTax({ grossTaxable, inss, dependents: profile.irrfDependents, alimony }, tables);
  add('IRRF_FERIAS', 'DEDUCTION', ir.deduction === 'SIMPLIFIED' ? 'simplificado' : `${profile.irrfDependents} dep.`, ir.tax);
  if (ir.reduction > 0) lines.push({ code: 'IRRF_REDUCAO_LEI_15270', kind: 'INFO', reference: null, amount: ir.reduction });
  add('PENSAO_ALIMENTICIA', 'DEDUCTION', `${profile.alimonyPercent}%`, alimony);
  const fgtsBase = remuneration + double;
  const fgts = cents(fgtsBase * tables.fgtsPercent / 100);
  add('FGTS', 'INFO', `${tables.fgtsPercent}%`, fgts);

  const gross = lines.filter(line => line.kind === 'EARNING').reduce((sum, line) => sum + line.amount, 0);
  const deductions = lines.filter(line => line.kind === 'DEDUCTION').reduce((sum, line) => sum + line.amount, 0);
  const endDate = addDays(input.startDate, input.days - 1);
  return {
    lines, gross, deductions, net: gross - deductions, inssBase: Math.min(remuneration, tables.inss[tables.inss.length - 1].upTo), inss, irrfBase: ir.base, irrf: ir.tax, fgtsBase, fgts, hourlyRate, warnings,
    endDate, returnDate: addDays(endDate, 1), paymentDate: addDays(input.startDate, -2), competences,
  };
}

/** Business days and paid rest days (Sundays plus listed holidays falling on other days) in a date range. */
export function monthCalendar(start: string, end: string, holidays: Set<string>): { businessDays: number; restDays: number } {
  let businessDays = 0, restDays = 0;
  for (let at = Date.parse(`${start}T00:00:00Z`), stop = Date.parse(`${end}T00:00:00Z`); at <= stop; at += 86_400_000) {
    const day = new Date(at).toISOString().slice(0, 10);
    if (new Date(at).getUTCDay() === 0 || holidays.has(day)) restDays++; else businessDays++;
  }
  return { businessDays, restDays };
}

/** The table version in force on a date: tenant overrides win over built-in defaults with the same or older date. */
export function tablesFor(day: string, overrides: { effectiveFrom: string; tables: unknown }[]): { effectiveFrom: string; tables: BrPayrollTables; source: 'TENANT' | 'DEFAULT' } | null {
  const candidates = [
    ...overrides.map(row => ({ effectiveFrom: row.effectiveFrom, raw: row.tables, source: 'TENANT' as const })),
    ...BR_DEFAULT_TABLES.map(row => ({ effectiveFrom: row.effectiveFrom, raw: row.tables as unknown, source: 'DEFAULT' as const })),
  ].filter(row => row.effectiveFrom <= day).sort((x, y) => y.effectiveFrom.localeCompare(x.effectiveFrom) || (x.source === 'TENANT' ? -1 : 1));
  const match = candidates[0];
  return match ? { effectiveFrom: match.effectiveFrom, tables: normalizeTables(match.raw), source: match.source } : null;
}
