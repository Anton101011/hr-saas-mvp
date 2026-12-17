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
  /**
   * INSS on pay in lieu of notice. Off by default: STJ Tema 478 holds it is indemnity, and PGFN no longer contests it.
   * A company that withholds it anyway (some eSocial setups do) turns this on in its table override.
   */
  inssOnIndemnifiedNotice?: boolean;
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
  if (t!.inssOnIndemnifiedNotice !== undefined && typeof t!.inssOnIndemnifiedNotice !== 'boolean') fail('inssOnIndemnifiedNotice');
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
  /**
   * Monthly salaries in force during the month, oldest first, each from its effective date (the first from the month
   * start or earlier). Given when the salary changed inside the month: each part is paid for its commercial days.
   */
  salarySegments?: { from: string; amount: number }[] | null;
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
    const segments = input.salarySegments && input.salarySegments.length > 1 ? input.salarySegments : null;
    if (segments) {
      // Each salary pays its own commercial days; the last part runs to day 30 whatever the month's length.
      const firstDay = hiredInside ? Number(input.hireDate!.slice(8)) : 1;
      const parts = segments.map((segment, index) => {
        const from = Math.max(firstDay, segment.from < input.period.start ? 1 : Number(segment.from.slice(8)));
        const to = index === segments.length - 1 ? 30 : Math.min(30, Number(segments[index + 1].from.slice(8)) - 1);
        return { amount: segment.amount, days: Math.max(0, to - from + 1) };
      });
      const workedDays = parts.reduce((sum, part) => sum + part.days, 0);
      const raw = parts.reduce((sum, part) => sum + cents(part.amount * part.days / 30), 0);
      basePay = workedDays === 0 ? 0 : paidDays === workedDays ? raw : cents(raw * paidDays / workedDays);
      baseReference = parts.filter(part => part.days > 0).map(part => `${part.days}d`).join(' + ') + (paidDays !== workedDays ? ` → ${paidDays}d` : '');
      warnings.push('SALARY_SPLIT_IN_MONTH');
    } else {
      basePay = paidDays === 30 ? salary.amount : cents(salary.amount * paidDays / 30);
      baseReference = `${paidDays}d`;
    }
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

// ---------- termination (rescisão, TRCT) ----------
export type BrTerminationType = 'SEM_JUSTA_CAUSA' | 'PEDIDO_DEMISSAO' | 'JUSTA_CAUSA' | 'ACORDO' | 'FIM_CONTRATO';
export type BrNoticeType = 'INDEMNIFIED' | 'WORKED' | 'WAIVED' | 'NOT_FULFILLED' | 'NONE';
/** Notice options per termination type: dismissal and agreement owe notice; a resignation owes it to the employer. */
export const NOTICE_OPTIONS: Record<BrTerminationType, BrNoticeType[]> = {
  SEM_JUSTA_CAUSA: ['INDEMNIFIED', 'WORKED'], ACORDO: ['INDEMNIFIED', 'WORKED'], PEDIDO_DEMISSAO: ['WORKED', 'WAIVED', 'NOT_FULFILLED'], JUSTA_CAUSA: ['NONE'], FIM_CONTRATO: ['NONE'],
};

const shiftMonths = (day: string, months: number): string => {
  const [y, m, d] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
};
/** Complete years of service from admission to the last day worked. */
export function serviceYears(hireDate: string, lastDay: string): number {
  const next = addDays(lastDay, 1);
  let years = Number(next.slice(0, 4)) - Number(hireDate.slice(0, 4));
  if (next.slice(5) < hireDate.slice(5)) years--;
  return Math.max(0, years);
}
/** Notice days (Lei 12.506/2011): 30, plus 3 per complete year of service, at most 90. */
export const noticeDays = (hireDate: string, lastDay: string): number => Math.min(90, 30 + 3 * serviceYears(hireDate, lastDay));

/** Twelfths of a calendar year between two dates: a month counts with at least 15 days in it (Lei 4.090/1962, art. 1º §2º). */
export function yearAvos(year: number, from: string, to: string): number {
  let avos = 0;
  for (let month = 1; month <= 12; month++) {
    const first = `${year}-${String(month).padStart(2, '0')}-01`, last = monthEnd(first);
    const start = from > first ? from : first, end = to < last ? to : last;
    if (start <= end && days(start, end) >= 15) avos++;
  }
  return avos;
}
/** Twelfths of an acquisition period up to a date: whole months from its start, and a remainder of 15 days or more (art. 146). */
export function periodAvos(periodStart: string, to: string): number {
  let avos = 0;
  for (let i = 0; i < 12; i++) {
    const from = shiftMonths(periodStart, i);
    if (from > to) break;
    const end = addDays(shiftMonths(periodStart, i + 1), -1);
    if (end <= to) { avos++; continue; }
    if (days(from, to) >= 15) avos++;
    break;
  }
  return avos;
}

/** Notice, projection of an indemnified notice (art. 487 §1º, OJ 82/83 SDI-1) and payment deadline (art. 477 §6º, 10 days). */
export function terminationDates(type: BrTerminationType, notice: BrNoticeType, hireDate: string, lastDay: string): { noticeDays: number; indemnifiedDays: number; projectedEnd: string; paymentDeadline: string } {
  const full = type === 'SEM_JUSTA_CAUSA' || type === 'ACORDO' ? noticeDays(hireDate, lastDay) : 0;
  // A worked notice is 30 days; the days added by Lei 12.506 are indemnified (MTE Nota Técnica 184/2012).
  const indemnifiedDays = full === 0 ? 0 : notice === 'INDEMNIFIED' ? full : Math.max(0, full - 30);
  return { noticeDays: full, indemnifiedDays, projectedEnd: addDays(lastDay, indemnifiedDays), paymentDeadline: addDays(lastDay, 10) };
}

export type BrTerminationInput = {
  type: BrTerminationType;
  notice: BrNoticeType;
  hireDate: string;
  /** Last day worked (data de desligamento); with a worked notice, its last day. */
  lastDay: string;
  salary: { type: 'MONTHLY' | 'HOURLY'; amount: number; monthlyHours: number };
  /** Monthly average of habitual variable pay over the last twelve approved payrolls. */
  variableAverage: number;
  /** Completed acquisition periods with days left at the projected end; double when the concession deadline passed. */
  vestedVacations: { start: string; days: number; double: boolean }[];
  /** The acquisition period still running at the projected end, with its unjustified absences. */
  currentPeriod: { start: string; absences: number } | null;
  /** 13th salary state per calendar year reached by the projected end: settled years owe nothing; advances are deducted. */
  thirteenth: { year: number; settled: boolean; advancePaid: number }[];
  /** FGTS account balance before this termination's deposits, for the fine of art. 18 Lei 8.036 (from the Caixa statement). */
  fgtsBalance: number;
  profile: { irrfDependents: number; alimonyPercent: number };
  tables: BrPayrollTables;
};
export type BrTerminationResult = BrPayResult & { noticeDays: number; indemnifiedDays: number; projectedEnd: string; paymentDeadline: string; saldoDays: number; fgtsFine: number; fgtsFinePercent: number; thirteenthAvos: { year: number; avos: number }[]; vacationAvos: number };

/**
 * Termination settlement (TRCT). Due by type (CLT arts. 477-487, 484-A; Lei 4.090; Súmulas 171, 261 e 305 TST):
 * dismissal without cause and agreement pay notice (halved in an agreement), proportional 13th and vacation, both
 * projected over the indemnified notice; resignation pays the proportional items but no notice; dismissal for cause
 * pays only salary balance and vested vacation. Vacation paid on termination (vested, proportional, the third and the
 * double) is indemnity: no INSS, IRRF or FGTS. Notice in lieu carries FGTS (Súmula 305) and no IRRF; INSS on it is
 * configurable. The 13th is taxed apart from the salary balance.
 */
export function calculateBrTermination(input: BrTerminationInput): BrTerminationResult {
  const { salary, tables, profile, type, notice } = input;
  if (!NOTICE_OPTIONS[type].includes(notice)) throw new Error(`Notice ${notice} does not apply to ${type}`);
  const warnings: string[] = [];
  const lines: PayLine[] = [];
  const add = (code: string, kind: PayLineKind, reference: string | null, amount: number): void => { if (amount > 0) lines.push({ code, kind, reference, amount }); };
  const hourlyRate = salary.type === 'MONTHLY' ? salary.amount / salary.monthlyHours : salary.amount;
  const monthlyBase = salary.type === 'MONTHLY' ? salary.amount : cents(salary.amount * salary.monthlyHours);
  if (salary.type === 'HOURLY') warnings.push('HOURLY_TERMINATION_BASE');
  const remuneration = monthlyBase + input.variableAverage;
  const dates = terminationDates(type, notice, input.hireDate, input.lastDay);
  const forCause = type === 'JUSTA_CAUSA';

  // Salary balance of the last month, in commercial days (30-day month).
  const monthStart = `${input.lastDay.slice(0, 7)}-01`;
  const from = input.hireDate > monthStart ? input.hireDate : monthStart;
  const endDay = input.lastDay === monthEnd(input.lastDay) ? 30 : Math.min(30, Number(input.lastDay.slice(8)));
  const saldoDays = Math.max(0, endDay - Number(from.slice(8)) + 1);
  const saldo = cents(monthlyBase * saldoDays / 30);
  add('SALDO_SALARIO', 'EARNING', `${saldoDays}d`, saldo);

  let aviso = cents(remuneration * dates.indemnifiedDays / 30);
  if (type === 'ACORDO') aviso = cents(aviso / 2);
  add('AVISO_PREVIO_INDENIZADO', 'EARNING', `${dates.indemnifiedDays}d${type === 'ACORDO' ? ' (50%, art. 484-A)' : ''}`, aviso);

  const thirteenthAvos: { year: number; avos: number }[] = [];
  let thirteenth = 0, advance = 0, inss13 = 0;
  if (!forCause) {
    for (const year of input.thirteenth) {
      if (year.settled) continue;
      const avos = yearAvos(year.year, input.hireDate > `${year.year}-01-01` ? input.hireDate : `${year.year}-01-01`, dates.projectedEnd);
      if (!avos) continue;
      thirteenthAvos.push({ year: year.year, avos });
      const amount = cents(remuneration * avos / 12);
      thirteenth += amount;
      advance += Math.min(year.advancePaid, amount);
      inss13 += inssContribution(amount, tables.inss);
    }
  }
  add('DECIMO_TERCEIRO_PROPORCIONAL', 'EARNING', thirteenthAvos.map(row => `${row.avos}/12 ${row.year}`).join(' + ') || null, thirteenth);

  const vestedDays = input.vestedVacations.reduce((sum, row) => sum + row.days, 0);
  const vested = cents(remuneration * vestedDays / 30);
  add('FERIAS_VENCIDAS', 'EARNING', `${vestedDays}d`, vested);
  const doubleDays = input.vestedVacations.filter(row => row.double).reduce((sum, row) => sum + row.days, 0);
  const doubleBase = cents(remuneration * doubleDays / 30);
  add('FERIAS_VENCIDAS_DOBRO', 'EARNING', `${doubleDays}d art. 137`, doubleBase + cents(doubleBase / 3));
  let vacationAvos = 0, proportional = 0;
  if (!forCause && input.currentPeriod) {
    vacationAvos = periodAvos(input.currentPeriod.start, dates.projectedEnd);
    const entitled = vacationEntitlement(input.currentPeriod.absences);
    proportional = cents(remuneration * entitled / 30 * vacationAvos / 12);
    add('FERIAS_PROPORCIONAIS', 'EARNING', `${vacationAvos}/12`, proportional);
  }
  add('FERIAS_RESCISAO_TERCO', 'EARNING', '1/3', cents((vested + proportional) / 3));

  // Deductions
  add('DECIMO_TERCEIRO_ADIANTAMENTO_DESCONTO', 'DEDUCTION', null, advance);
  const inssBase = saldo + (tables.inssOnIndemnifiedNotice ? aviso : 0);
  const inss = inssContribution(inssBase, tables.inss);
  add('INSS', 'DEDUCTION', inssBase > 0 ? `${(inss / Math.min(inssBase, tables.inss[tables.inss.length - 1].upTo) * 100).toFixed(2)}%` : null, inss);
  add('INSS_13', 'DEDUCTION', null, inss13);
  const pct = profile.alimonyPercent / 100;
  const alimonySaldo = pct > 0 ? cents((saldo - inss) * pct) : 0, alimony13 = pct > 0 ? cents((thirteenth - inss13) * pct) : 0;
  const ir = irrfTax({ grossTaxable: saldo, inss, dependents: profile.irrfDependents, alimony: alimonySaldo }, tables);
  add('IRRF', 'DEDUCTION', ir.deduction === 'SIMPLIFIED' ? 'simplificado' : `${profile.irrfDependents} dep.`, ir.tax);
  if (ir.reduction > 0) lines.push({ code: 'IRRF_REDUCAO_LEI_15270', kind: 'INFO', reference: null, amount: ir.reduction });
  const ir13 = thirteenth > 0 ? irrfTax({ grossTaxable: thirteenth, inss: inss13, dependents: profile.irrfDependents, alimony: alimony13, allowSimplified: false }, tables) : { base: 0, tax: 0, reduction: 0 };
  add('IRRF_13', 'DEDUCTION', `${profile.irrfDependents} dep.`, ir13.tax);
  if (ir13.reduction > 0) lines.push({ code: 'IRRF_13_REDUCAO_LEI_15270', kind: 'INFO', reference: null, amount: ir13.reduction });
  const exempt = aviso + vested + doubleBase + cents(doubleBase / 3) + proportional + cents((vested + proportional) / 3);
  add('PENSAO_ALIMENTICIA', 'DEDUCTION', `${profile.alimonyPercent}%`, alimonySaldo + alimony13 + (pct > 0 ? cents(exempt * pct) : 0));
  // A resigning employee who does not work the notice owes 30 days of salary (art. 487 §2º), up to what is left to pay.
  if (notice === 'NOT_FULFILLED') {
    const earned = lines.filter(line => line.kind === 'EARNING').reduce((sum, line) => sum + line.amount, 0);
    const taken = lines.filter(line => line.kind === 'DEDUCTION').reduce((sum, line) => sum + line.amount, 0);
    const owed = monthlyBase, deducted = Math.min(owed, Math.max(0, earned - taken));
    add('AVISO_PREVIO_DESCONTO', 'DEDUCTION', '30d art. 487 §2º', deducted);
    if (deducted < owed) warnings.push('NOTICE_DEDUCTION_CAPPED');
  }

  const fgtsBase = saldo + aviso + thirteenth - advance;
  const fgts = cents(fgtsBase * tables.fgtsPercent / 100);
  add('FGTS', 'INFO', `${tables.fgtsPercent}%`, fgts);
  const fgtsFinePercent = type === 'SEM_JUSTA_CAUSA' ? 40 : type === 'ACORDO' ? 20 : 0;
  const fgtsFine = cents((input.fgtsBalance + fgts) * fgtsFinePercent / 100);
  add('FGTS_MULTA', 'INFO', `${fgtsFinePercent}%`, fgtsFine);
  if (fgtsFinePercent > 0 && input.fgtsBalance === 0) warnings.push('FGTS_BALANCE_MISSING');

  const gross = lines.filter(line => line.kind === 'EARNING').reduce((sum, line) => sum + line.amount, 0);
  const deductions = lines.filter(line => line.kind === 'DEDUCTION').reduce((sum, line) => sum + line.amount, 0);
  if (gross - deductions < 0) warnings.push('NEGATIVE_NET');
  return {
    lines, gross, deductions, net: gross - deductions, inssBase, inss: inss + inss13, irrfBase: ir.base + ir13.base, irrf: ir.tax + ir13.tax, fgtsBase, fgts, hourlyRate, warnings,
    ...dates, saldoDays, fgtsFine, fgtsFinePercent, thirteenthAvos, vacationAvos,
  };
}