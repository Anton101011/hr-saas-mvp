import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../../auth/auth.types';
import { rolesForPermission } from '../../platform/authorization-policy';
import { pagination } from '../../platform/list-query';
import { PrismaService } from '../../prisma.service';
import { TimeClockService } from '../../attendance/time-clock.service';
import { BR_DEFAULT_TABLES, VARIABLE_PAY_CODES, calculateBrPayslip, calculateBrThirteenth, monthCalendar, normalizeTables, tablesFor, type BrPayInput, type BrPayrollTables, type BrPayResult, type PayLine } from './payroll-br';
import { CompensationImportInput, CompensationInput, PayrollEmployeesQuery, PayrollProfileInput, PayrollRunInput, PayrollRunItemsQuery, PayrollRunVersionInput, TaxTableInput } from './payroll-br.dto';

type Tx = Prisma.TransactionClient;
const LIVE_STATUSES = ['ACTIVE', 'PENDING_EXIT'] as const;
const ITEM_CHUNK = 500;

/** Portuguese payslip captions; the payslip is a legal document for the employee, so it is not translated. */
export const LINE_LABELS: Record<string, string> = {
  SALARIO: 'Salário', DSR_HORISTA: 'DSR (horista)', HORA_EXTRA: 'Horas extras', HORA_EXTRA_FAIXA2: 'Horas extras (2ª faixa)',
  HORA_EXTRA_DSR_FERIADO: 'Horas extras em DSR/feriado', ADICIONAL_NOTURNO: 'Adicional noturno', DSR_VARIAVEIS: 'DSR sobre horas extras e adicional noturno',
  SALARIO_FAMILIA: 'Salário-família', FALTAS_ATRASOS: 'Faltas e atrasos', DSR_PERDIDO: 'DSR perdido por falta injustificada', INSS: 'INSS',
  IRRF: 'IRRF', IRRF_REDUCAO_LEI_15270: 'Redução IRRF (Lei 15.270/2025)', PENSAO_ALIMENTICIA: 'Pensão alimentícia', VALE_TRANSPORTE: 'Vale-transporte', FGTS: 'FGTS (depósito do empregador)',
  DECIMO_TERCEIRO: '13º salário', DECIMO_TERCEIRO_MEDIAS: '13º salário — médias de horas extras e adicional noturno',
  DECIMO_TERCEIRO_ADIANTAMENTO: '13º salário — 1ª parcela', DECIMO_TERCEIRO_MEDIAS_ADIANTAMENTO: '13º salário — médias (1ª parcela)',
  DECIMO_TERCEIRO_ADIANTAMENTO_DESCONTO: 'Desconto da 1ª parcela do 13º', INSS_13: 'INSS sobre o 13º', IRRF_13: 'IRRF sobre o 13º (tributação exclusiva)',
};

type RunKind = 'MONTHLY' | 'THIRTEENTH_FIRST' | 'THIRTEENTH_SECOND';
/** The payslip batch label: the month for monthly payroll, a year-scoped label for each 13th installment. */
export const batchPeriodFor = (kind: RunKind, period: string): string => kind === 'MONTHLY' ? period : `${period.slice(0, 4)}-13.${kind === 'THIRTEENTH_FIRST' ? 1 : 2}`;

const dayOf = (value: Date): string => value.toISOString().slice(0, 10);
const dateOnly = (value: string): Date => new Date(`${value}T00:00:00.000Z`);
const toCents = (value: Prisma.Decimal | string | number): number => Math.round(Number(value) * 100);
const money = (centavos: number): string => (centavos / 100).toFixed(2);
const monthBounds = (period: string): { start: string; end: string } => {
  const [year, month] = period.split('-').map(Number);
  return { start: `${period}-01`, end: dayOf(new Date(Date.UTC(year, month, 0))) };
};
const validDay = (value: string, field: string): void => {
  const at = dateOnly(value);
  if (!Number.isFinite(at.getTime()) || dayOf(at) !== value) throw new BadRequestException(`${field} is not a valid date`);
};

@Injectable()
export class BrPayrollService {
  constructor(private readonly prisma: PrismaService, private readonly time: TimeClockService) {}

  private tenantWide(actor: ActorContext, permission: 'payroll.import' | 'payroll.publish'): void {
    if (!rolesForPermission(actor.roles, permission).some(role => role.dataScope === 'TENANT')) throw new ForbiddenException(`Tenant-wide ${permission} is required`);
  }
  private audit(tx: Tx, actor: ActorContext, action: string, resourceType: string, id: string, summary: unknown) {
    return tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action, resourceType, resourceId: id, summary: JSON.stringify(summary) } });
  }
  private async employee(tx: Tx | PrismaService, tenantId: string, employeeId: string) {
    const row = await tx.employee.findFirst({ where: { tenantId, id: employeeId }, select: { id: true, employeeNo: true, fullName: true, hireDate: true, status: true } });
    if (!row) throw new NotFoundException('Employee not found');
    return row;
  }

  // ---------- employees ----------
  /** Active employees with their current salary and payroll profile; filter to those still without a salary. */
  async employees(actor: ActorContext, query: PayrollEmployeesQuery) {
    this.tenantWide(actor, 'payroll.import');
    const { page, pageSize, skip } = pagination(query);
    const search = query.search?.trim();
    const where: Prisma.EmployeeWhereInput = { tenantId: actor.tenantId, status: { in: [...LIVE_STATUSES] }, ...(search ? { OR: [{ employeeNo: { contains: search, mode: 'insensitive' } }, { fullName: { contains: search, mode: 'insensitive' } }] } : {}), ...(query.missingSalary === 'true' ? { compensations: { none: {} } } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.employee.findMany({ where, select: { id: true, employeeNo: true, fullName: true, hireDate: true, compensations: { orderBy: { effectiveFrom: 'desc' }, take: 1 }, payrollProfile: true }, orderBy: [{ employeeNo: 'asc' }, { id: 'asc' }], skip, take: pageSize }),
      this.prisma.employee.count({ where }),
    ]);
    return { items: rows.map(row => ({ id: row.id, employeeNo: row.employeeNo, fullName: row.fullName, hireDate: row.hireDate ? dayOf(row.hireDate) : null, salary: row.compensations[0] ? this.publicCompensation(row.compensations[0]) : null, profile: row.payrollProfile ? this.publicProfile(row.payrollProfile) : null })), page, pageSize, total };
  }

  // ---------- compensation ----------
  async compensation(actor: ActorContext, employeeId: string) {
    this.tenantWide(actor, 'payroll.import');
    const employee = await this.employee(this.prisma, actor.tenantId, employeeId);
    const rows = await this.prisma.employeeCompensation.findMany({ where: { tenantId: actor.tenantId, employeeId }, orderBy: { effectiveFrom: 'desc' }, take: 60 });
    return { employee: { id: employee.id, employeeNo: employee.employeeNo, fullName: employee.fullName, hireDate: employee.hireDate ? dayOf(employee.hireDate) : null }, items: rows.map(row => this.publicCompensation(row)) };
  }
  private publicCompensation(row: { id: string; effectiveFrom: Date; salaryType: string; amount: Prisma.Decimal; currency: string; monthlyHours: number; reason: string | null; salaryChangeId: string | null; createdAt: Date }) {
    return { id: row.id, effectiveFrom: dayOf(row.effectiveFrom), salaryType: row.salaryType, amount: row.amount.toFixed(2), currency: row.currency, monthlyHours: row.monthlyHours, reason: row.reason, salaryChangeId: row.salaryChangeId, createdAt: row.createdAt.toISOString() };
  }
  private checkCompensation(input: CompensationInput): void {
    validDay(input.effectiveFrom, 'effectiveFrom');
    if (Number(input.amount) <= 0) throw new BadRequestException('Salary must be positive');
  }
  /** Adds (or corrects, for the same effective date) a salary entry. Locked once an approved run used it. */
  async saveCompensation(actor: ActorContext, employeeId: string, input: CompensationInput) {
    this.tenantWide(actor, 'payroll.import');
    this.checkCompensation(input);
    return this.prisma.$transaction(async tx => {
      await this.employee(tx, actor.tenantId, employeeId);
      await this.assertNotApproved(tx, actor.tenantId, input.effectiveFrom);
      const data = { salaryType: input.salaryType, amount: new Prisma.Decimal(input.amount), monthlyHours: input.monthlyHours ?? 220, reason: input.reason?.trim() || null };
      const row = await tx.employeeCompensation.upsert({ where: { tenantId_employeeId_effectiveFrom: { tenantId: actor.tenantId, employeeId, effectiveFrom: dateOnly(input.effectiveFrom) } }, create: { tenantId: actor.tenantId, employeeId, effectiveFrom: dateOnly(input.effectiveFrom), createdByUserId: actor.userId, ...data }, update: data });
      await this.audit(tx, actor, 'payroll.compensation.save', 'employee_compensation', row.id, { employeeId, effectiveFrom: input.effectiveFrom, salaryType: input.salaryType });
      return this.publicCompensation(row);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  private async assertNotApproved(tx: Tx, tenantId: string, effectiveFrom: string): Promise<void> {
    const approved = await tx.payrollRun.findFirst({ where: { tenantId, status: 'APPROVED', kind: 'MONTHLY', period: { gte: effectiveFrom.slice(0, 7) } }, select: { period: true } });
    if (approved) throw new ConflictException(`Payroll ${approved.period} is already approved; a salary effective ${effectiveFrom} would change it`);
  }

  /** Bulk salary load for go-live: every row is validated first; nothing is written if any row fails. */
  async importCompensation(actor: ActorContext, input: CompensationImportInput) {
    this.tenantWide(actor, 'payroll.import');
    const employees = await this.prisma.employee.findMany({ where: { tenantId: actor.tenantId, employeeNo: { in: input.rows.map(row => row.employeeNo) } }, select: { id: true, employeeNo: true } });
    const byNo = new Map(employees.map(row => [row.employeeNo, row.id]));
    const approved = await this.prisma.payrollRun.findFirst({ where: { tenantId: actor.tenantId, status: 'APPROVED', kind: 'MONTHLY' }, orderBy: { period: 'desc' }, select: { period: true } });
    const errors: { row: number; employeeNo: string; error: string }[] = [], seen = new Set<string>();
    input.rows.forEach((row, index) => {
      const n = index + 1, key = `${row.employeeNo}|${row.effectiveFrom}`;
      if (!byNo.has(row.employeeNo)) errors.push({ row: n, employeeNo: row.employeeNo, error: 'Unknown employee number' });
      if (seen.has(key)) errors.push({ row: n, employeeNo: row.employeeNo, error: 'Duplicate employee and date' });
      seen.add(key);
      try { this.checkCompensation(row); } catch (error) { errors.push({ row: n, employeeNo: row.employeeNo, error: (error as Error).message }); }
      if (approved && row.effectiveFrom.slice(0, 7) <= approved.period) errors.push({ row: n, employeeNo: row.employeeNo, error: `Payroll ${approved.period} is already approved` });
    });
    if (errors.length || input.dryRun) return { valid: errors.length === 0, dryRun: !!input.dryRun, rows: input.rows.length, saved: 0, errors };
    await this.prisma.$transaction(async tx => {
      for (const row of input.rows) {
        const employeeId = byNo.get(row.employeeNo)!, data = { salaryType: row.salaryType, amount: new Prisma.Decimal(row.amount), monthlyHours: row.monthlyHours ?? 220, reason: row.reason?.trim() || 'Carga inicial' };
        await tx.employeeCompensation.upsert({ where: { tenantId_employeeId_effectiveFrom: { tenantId: actor.tenantId, employeeId, effectiveFrom: dateOnly(row.effectiveFrom) } }, create: { tenantId: actor.tenantId, employeeId, effectiveFrom: dateOnly(row.effectiveFrom), createdByUserId: actor.userId, ...data }, update: data });
      }
      await this.audit(tx, actor, 'payroll.compensation.import', 'employee_compensation', actor.tenantId, { rows: input.rows.length });
    }, { timeout: 300_000 });
    return { valid: true, dryRun: false, rows: input.rows.length, saved: input.rows.length, errors: [] };
  }

  // ---------- payroll profile ----------
  async profile(actor: ActorContext, employeeId: string) {
    this.tenantWide(actor, 'payroll.import');
    await this.employee(this.prisma, actor.tenantId, employeeId);
    const row = await this.prisma.employeePayrollProfile.findFirst({ where: { tenantId: actor.tenantId, employeeId } });
    return row ? this.publicProfile(row) : { irrfDependents: 0, salarioFamiliaChildren: 0, transportVoucher: false, transportVoucherCost: null, alimonyPercent: 0, version: 0 };
  }
  private publicProfile(row: { irrfDependents: number; salarioFamiliaChildren: number; transportVoucher: boolean; transportVoucherCost: Prisma.Decimal | null; alimonyPercent: Prisma.Decimal; version: number }) {
    return { irrfDependents: row.irrfDependents, salarioFamiliaChildren: row.salarioFamiliaChildren, transportVoucher: row.transportVoucher, transportVoucherCost: row.transportVoucherCost?.toFixed(2) ?? null, alimonyPercent: Number(row.alimonyPercent), version: row.version };
  }
  async saveProfile(actor: ActorContext, employeeId: string, input: PayrollProfileInput) {
    this.tenantWide(actor, 'payroll.import');
    return this.prisma.$transaction(async tx => {
      await this.employee(tx, actor.tenantId, employeeId);
      const existing = await tx.employeePayrollProfile.findFirst({ where: { tenantId: actor.tenantId, employeeId }, select: { id: true, version: true } });
      if (existing && input.expectedVersion !== undefined && input.expectedVersion !== existing.version) throw new ConflictException('Payroll profile changed; refresh and retry');
      const data = { irrfDependents: input.irrfDependents, salarioFamiliaChildren: input.salarioFamiliaChildren, transportVoucher: input.transportVoucher, transportVoucherCost: input.transportVoucherCost ? new Prisma.Decimal(input.transportVoucherCost) : null, alimonyPercent: new Prisma.Decimal(input.alimonyPercent ?? 0) };
      const row = existing
        ? await tx.employeePayrollProfile.update({ where: { id: existing.id }, data: { ...data, version: { increment: 1 } } })
        : await tx.employeePayrollProfile.create({ data: { tenantId: actor.tenantId, employeeId, ...data } });
      await this.audit(tx, actor, 'payroll.profile.save', 'employee_payroll_profile', row.id, { employeeId, irrfDependents: data.irrfDependents, salarioFamiliaChildren: data.salarioFamiliaChildren, transportVoucher: data.transportVoucher });
      return this.publicProfile(row);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  // ---------- statutory tables ----------
  async taxTables(actor: ActorContext) {
    this.tenantWide(actor, 'payroll.import');
    const overrides = await this.prisma.payrollTaxTable.findMany({ where: { tenantId: actor.tenantId, country: 'BR' }, orderBy: { effectiveFrom: 'desc' } });
    const today = dayOf(new Date());
    const current = tablesFor(today, overrides.map(row => ({ effectiveFrom: dayOf(row.effectiveFrom), tables: row.tables })));
    return {
      current: current ? { effectiveFrom: current.effectiveFrom, source: current.source } : null,
      defaults: BR_DEFAULT_TABLES.map(row => ({ effectiveFrom: row.effectiveFrom, source: row.source, tables: row.tables })),
      overrides: overrides.map(row => ({ id: row.id, effectiveFrom: dayOf(row.effectiveFrom), tables: row.tables, legalReview: row.legalReview, note: row.note, version: row.version })),
    };
  }
  async saveTaxTable(actor: ActorContext, input: TaxTableInput) {
    this.tenantWide(actor, 'payroll.import');
    validDay(input.effectiveFrom, 'effectiveFrom');
    let tables;
    try { tables = normalizeTables(input.tables); } catch (error) { throw new BadRequestException((error as Error).message); }
    return this.prisma.$transaction(async tx => {
      await this.assertNotApproved(tx, actor.tenantId, input.effectiveFrom);
      const data = { tables: tables as unknown as Prisma.InputJsonValue, legalReview: input.legalReview, note: input.note?.trim() || null };
      const row = await tx.payrollTaxTable.upsert({ where: { tenantId_country_effectiveFrom: { tenantId: actor.tenantId, country: 'BR', effectiveFrom: dateOnly(input.effectiveFrom) } }, create: { tenantId: actor.tenantId, country: 'BR', effectiveFrom: dateOnly(input.effectiveFrom), ...data }, update: { ...data, version: { increment: 1 } } });
      await this.audit(tx, actor, 'payroll.tax_table.save', 'payroll_tax_table', row.id, { effectiveFrom: input.effectiveFrom, legalReview: input.legalReview });
      return { id: row.id, effectiveFrom: dayOf(row.effectiveFrom), tables: row.tables, legalReview: row.legalReview, note: row.note, version: row.version };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  // ---------- runs ----------
  private publicRun(row: { id: string; period: string; kind: RunKind; attendancePeriodId: string | null; status: string; version: number; tablesEffectiveFrom: Date | null; tablesSource: string | null; totals: Prisma.JsonValue; batchId: string | null; calculatedAt: Date | null; approvedAt: Date | null; createdAt: Date }) {
    return { id: row.id, period: row.period, kind: row.kind, attendancePeriodId: row.attendancePeriodId, status: row.status, version: row.version, tablesEffectiveFrom: row.tablesEffectiveFrom ? dayOf(row.tablesEffectiveFrom) : null, tablesSource: row.tablesSource, totals: row.totals, batchId: row.batchId, calculatedAt: row.calculatedAt?.toISOString() ?? null, approvedAt: row.approvedAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString() };
  }
  async runs(actor: ActorContext) {
    this.tenantWide(actor, 'payroll.import');
    const rows = await this.prisma.payrollRun.findMany({ where: { tenantId: actor.tenantId }, orderBy: [{ period: 'desc' }, { createdAt: 'desc' }], take: 36 });
    return rows.map(row => this.publicRun(row));
  }
  async createRun(actor: ActorContext, input: PayrollRunInput) {
    this.tenantWide(actor, 'payroll.import');
    const { start, end } = monthBounds(input.period);
    const kind: RunKind = input.kind ?? 'MONTHLY';
    const month = Number(input.period.slice(5, 7)), year = input.period.slice(0, 4);
    if (kind === 'THIRTEENTH_SECOND' && month !== 12) throw new BadRequestException('The 2nd installment of the 13th salary is paid in December');
    if (kind === 'THIRTEENTH_FIRST' && (month < 2 || month > 11)) throw new BadRequestException('The 1st installment of the 13th salary is paid between February and November');
    if (kind !== 'MONTHLY' && input.attendancePeriodId) throw new BadRequestException('A 13th-salary run does not use an attendance period');
    const label = kind === 'MONTHLY' ? input.period : `${kind} ${year}`;
    return this.prisma.$transaction(async tx => {
      const duplicate = kind === 'MONTHLY'
        ? { period: input.period, kind }
        : { period: { startsWith: `${year}-` }, kind };
      if (await tx.payrollRun.findFirst({ where: { tenantId: actor.tenantId, status: { not: 'CANCELLED' }, ...duplicate }, select: { id: true } })) throw new ConflictException(`A payroll run for ${label} already exists`);
      // The attendance period that feeds variable pay: the one given, or the one that covers exactly this month.
      const attendance = kind !== 'MONTHLY' ? null : input.attendancePeriodId
        ? await tx.attendancePeriod.findFirst({ where: { tenantId: actor.tenantId, id: input.attendancePeriodId }, select: { id: true } })
        : await tx.attendancePeriod.findFirst({ where: { tenantId: actor.tenantId, startDate: dateOnly(start), endDate: dateOnly(end) }, select: { id: true } });
      if (input.attendancePeriodId && !attendance) throw new NotFoundException('Attendance period not found');
      const row = await tx.payrollRun.create({ data: { tenantId: actor.tenantId, period: input.period, kind, attendancePeriodId: attendance?.id ?? null, createdByUserId: actor.userId } });
      await this.audit(tx, actor, 'payroll.run.create', 'payroll_run', row.id, { period: input.period, kind, attendancePeriodId: row.attendancePeriodId });
      return this.publicRun(row);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(error => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException(`A payroll run for ${label} already exists`);
      throw error;
    });
  }
  private async loadRun(tx: Tx | PrismaService, tenantId: string, id: string) {
    const run = await tx.payrollRun.findFirst({ where: { tenantId, id } });
    if (!run) throw new NotFoundException('Payroll run not found');
    return run;
  }

  /** Calculates every eligible employee. Re-running replaces the previous results until the run is approved. */
  async calculate(actor: ActorContext, id: string, input: PayrollRunVersionInput) {
    this.tenantWide(actor, 'payroll.import');
    const started = Date.now();
    const run = await this.loadRun(this.prisma, actor.tenantId, id);
    if (!['DRAFT', 'CALCULATED'].includes(run.status)) throw new ConflictException(`A ${run.status} run cannot be recalculated`);
    if (run.version !== input.expectedVersion) throw new ConflictException('Payroll run changed; refresh and retry');
    const { start, end } = monthBounds(run.period);
    const overrides = await this.prisma.payrollTaxTable.findMany({ where: { tenantId: actor.tenantId, country: 'BR' } });
    const table = tablesFor(end, overrides.map(row => ({ effectiveFrom: dayOf(row.effectiveFrom), tables: row.tables })));
    if (!table) throw new ConflictException(`No statutory tables cover ${run.period}; add them under payroll tables`);
    if (run.kind !== 'MONTHLY') return this.calculateThirteenth(actor, run, input.expectedVersion, table, started);

    const employees = await this.prisma.employee.findMany({ where: { tenantId: actor.tenantId, status: { in: [...LIVE_STATUSES] }, OR: [{ hireDate: null }, { hireDate: { lte: dateOnly(end) } }] }, select: { id: true, employeeNo: true, fullName: true, hireDate: true }, orderBy: { employeeNo: 'asc' } });
    const ids = employees.map(row => row.id);
    const [compensations, profiles, holidays] = await Promise.all([
      this.prisma.employeeCompensation.findMany({ where: { tenantId: actor.tenantId, employeeId: { in: ids }, effectiveFrom: { lte: dateOnly(end) } }, orderBy: { effectiveFrom: 'desc' } }),
      this.prisma.employeePayrollProfile.findMany({ where: { tenantId: actor.tenantId, employeeId: { in: ids } } }),
      this.prisma.publicHoliday.findMany({ where: { tenantId: actor.tenantId, optional: false, stateCode: '', cityCode: '', date: { gte: dateOnly(start), lte: dateOnly(end) } }, select: { date: true } }),
    ]);
    const compensationBy = new Map<string, typeof compensations>();
    for (const row of compensations) { const list = compensationBy.get(row.employeeId); if (list) list.push(row); else compensationBy.set(row.employeeId, [row]); }
    const profileBy = new Map(profiles.map(row => [row.employeeId, row]));
    const calendar = monthCalendar(start, end, new Set(holidays.map(row => dayOf(row.date))));

    let attendanceStatus: string | null = null;
    const attendanceBy = new Map<string, Awaited<ReturnType<TimeClockService['periodSummary']>>['items'][number]>();
    if (run.attendancePeriodId) {
      const summary = await this.time.periodSummary(actor, run.attendancePeriodId, false);
      attendanceStatus = summary.period.status;
      for (const item of summary.items) attendanceBy.set(item.employee.id, item);
    }

    const items: Prisma.PayrollRunItemCreateManyInput[] = [];
    const missingSalary: string[] = [];
    const totals = { employees: 0, gross: 0, deductions: 0, net: 0, inss: 0, irrf: 0, fgts: 0, withWarnings: 0 };
    for (const employee of employees) {
      const history = compensationBy.get(employee.id) ?? [];
      const salary = history[0];
      if (!salary) { missingSalary.push(employee.employeeNo); continue; }
      const profile = profileBy.get(employee.id);
      const attendance = attendanceBy.get(employee.id) ?? null;
      const payInput: BrPayInput = {
        period: { start, end },
        salary: { type: salary.salaryType, amount: toCents(salary.amount), monthlyHours: salary.monthlyHours },
        hireDate: employee.hireDate ? dayOf(employee.hireDate) : null,
        calendar,
        attendance: attendance ? { workedMinutes: attendance.workedMinutes, overtimeMinutes: attendance.overtimeMinutes, restDayWorkMinutes: attendance.restDayWorkMinutes, nightReducedMinutes: attendance.nightReducedMinutes, payOvertimeMinutes: attendance.payOvertimeMinutes, payOvertimeTier2Minutes: attendance.payOvertimeTier2Minutes, payRestDayMinutes: attendance.payRestDayMinutes, unpaidShortfallMinutes: attendance.unpaidShortfallMinutes, dsrLossWeeks: attendance.dsrLossWeeks } : null,
        premiums: attendance ? { overtime: attendance.premiums.overtime, overtimeTier2: attendance.premiums.overtimeTier2, restDay: attendance.premiums.restDay, night: attendance.premiums.night } : { overtime: 50, overtimeTier2: 50, restDay: 100, night: 20 },
        profile: { irrfDependents: profile?.irrfDependents ?? 0, salarioFamiliaChildren: profile?.salarioFamiliaChildren ?? 0, transportVoucher: profile?.transportVoucher ?? false, transportVoucherCost: profile?.transportVoucherCost ? toCents(profile.transportVoucherCost) : null, alimonyPercent: profile ? Number(profile.alimonyPercent) : 0 },
        tables: table.tables,
      };
      const result = calculateBrPayslip(payInput);
      const warnings = [...result.warnings];
      if (history.some(row => dayOf(row.effectiveFrom) > start)) warnings.push('SALARY_CHANGED_IN_MONTH');
      if (attendance && attendance.unauthorizedOvertimeDays > 0) warnings.push('UNAUTHORIZED_OVERTIME');
      totals.employees++; totals.gross += result.gross; totals.deductions += result.deductions; totals.net += result.net; totals.inss += result.inss; totals.irrf += result.irrf; totals.fgts += result.fgts;
      if (warnings.length) totals.withWarnings++;
      items.push({
        tenantId: actor.tenantId, runId: run.id, employeeId: employee.id, employeeNo: employee.employeeNo, fullName: employee.fullName,
        gross: money(result.gross), deductions: money(result.deductions), net: money(result.net), inss: money(result.inss), irrf: money(result.irrf), fgts: money(result.fgts),
        lines: result.lines.map(line => ({ ...line, amount: money(line.amount) })) as unknown as Prisma.InputJsonValue,
        inputs: { salary: { type: salary.salaryType, amount: salary.amount.toFixed(2), monthlyHours: salary.monthlyHours, effectiveFrom: dayOf(salary.effectiveFrom) }, ruleSetCode: attendance?.ruleSetCode ?? null, premiums: payInput.premiums, attendance: payInput.attendance, profile: payInput.profile, calendar, hourlyRate: Number((result.hourlyRate / 100).toFixed(4)), inssBase: money(result.inssBase), irrfBase: money(result.irrfBase), fgtsBase: money(result.fgtsBase) } as unknown as Prisma.InputJsonValue,
        warnings,
      });
    }
    const summary = {
      employees: totals.employees, withWarnings: totals.withWarnings, gross: money(totals.gross), deductions: money(totals.deductions), net: money(totals.net), inss: money(totals.inss), irrf: money(totals.irrf), fgts: money(totals.fgts),
      missingSalary: missingSalary.length, missingSalarySample: missingSalary.slice(0, 20), attendanceStatus, calendar, durationMs: 0,
    };
    return this.persistCalculation(actor, run, input.expectedVersion, items, summary, table, started);
  }

  /** Replaces the run's results in one transaction, guarded by the version the calculation started from. */
  private async persistCalculation(actor: ActorContext, run: { id: string; period: string; kind: RunKind }, expectedVersion: number, items: Prisma.PayrollRunItemCreateManyInput[], summary: Record<string, unknown> & { employees: number; durationMs: number }, table: { effectiveFrom: string; source: string }, started: number) {
    const saved = await this.prisma.$transaction(async tx => {
      const claimed = await tx.payrollRun.updateMany({ where: { id: run.id, version: expectedVersion, status: { in: ['DRAFT', 'CALCULATED'] } }, data: { version: { increment: 1 } } });
      if (!claimed.count) throw new ConflictException('Payroll run changed during calculation; refresh and retry');
      await tx.payrollRunItem.deleteMany({ where: { tenantId: actor.tenantId, runId: run.id } });
      for (let i = 0; i < items.length; i += ITEM_CHUNK) await tx.payrollRunItem.createMany({ data: items.slice(i, i + ITEM_CHUNK) });
      summary.durationMs = Date.now() - started;
      const row = await tx.payrollRun.update({ where: { id: run.id }, data: { status: 'CALCULATED', calculatedAt: new Date(), tablesEffectiveFrom: dateOnly(table.effectiveFrom), tablesSource: table.source, totals: summary as unknown as Prisma.InputJsonValue } });
      await this.audit(tx, actor, 'payroll.run.calculate', 'payroll_run', run.id, { period: run.period, kind: run.kind, employees: summary.employees, missingSalary: summary.missingSalary, tables: table.effectiveFrom });
      return row;
    }, { timeout: 300_000 });
    return this.publicRun(saved);
  }

  /** Per employee: approved monthly payrolls of the year before `beforePeriod`, and their habitual variable pay. */
  private async variablePay(tenantId: string, year: string, beforePeriod: string): Promise<Map<string, { months: number; total: number }>> {
    const rows = await this.prisma.$queryRaw<{ employeeId: string; months: number; total: string }[]>`
      SELECT i."employeeId" AS "employeeId", COUNT(DISTINCT i.id)::int AS months,
             COALESCE(SUM((l->>'amount')::numeric) FILTER (WHERE l->>'code' = ANY(${[...VARIABLE_PAY_CODES]}::text[])), 0)::text AS total
      FROM "PayrollRunItem" i
      JOIN "PayrollRun" r ON r.id = i."runId" AND r."tenantId" = i."tenantId"
      LEFT JOIN LATERAL jsonb_array_elements(i.lines::jsonb) l ON true
      WHERE r."tenantId" = ${tenantId}::uuid AND r.status = 'APPROVED' AND r.kind = 'MONTHLY'
        AND r.period >= ${`${year}-01`} AND r.period < ${beforePeriod}
      GROUP BY i."employeeId"`;
    return new Map(rows.map(row => [row.employeeId, { months: row.months, total: toCents(row.total) }]));
  }

  /** 13th-salary installment for every live employee with a salary; variable pay is averaged from approved payrolls. */
  private async calculateThirteenth(actor: ActorContext, run: { id: string; period: string; kind: RunKind }, expectedVersion: number, table: { effectiveFrom: string; tables: BrPayrollTables; source: string }, started: number) {
    const year = run.period.slice(0, 4);
    const installment = run.kind === 'THIRTEENTH_FIRST' ? 'FIRST' as const : 'SECOND' as const;
    // The 1st installment covers employees hired by its payment month; the 2nd everyone hired during the year.
    const end = installment === 'FIRST' ? monthBounds(run.period).end : `${year}-12-31`;
    const employees = await this.prisma.employee.findMany({ where: { tenantId: actor.tenantId, status: { in: [...LIVE_STATUSES] }, OR: [{ hireDate: null }, { hireDate: { lte: dateOnly(end) } }] }, select: { id: true, employeeNo: true, fullName: true, hireDate: true }, orderBy: { employeeNo: 'asc' } });
    const ids = employees.map(row => row.id);
    const firstRun = installment === 'SECOND'
      ? await this.prisma.payrollRun.findFirst({ where: { tenantId: actor.tenantId, kind: 'THIRTEENTH_FIRST', status: 'APPROVED', period: { startsWith: `${year}-` } }, select: { id: true } })
      : null;
    const [compensations, profiles, variable, firstItems] = await Promise.all([
      this.prisma.employeeCompensation.findMany({ where: { tenantId: actor.tenantId, employeeId: { in: ids }, effectiveFrom: { lte: dateOnly(end) } }, orderBy: { effectiveFrom: 'desc' } }),
      this.prisma.employeePayrollProfile.findMany({ where: { tenantId: actor.tenantId, employeeId: { in: ids } } }),
      this.variablePay(actor.tenantId, year, run.period),
      firstRun ? this.prisma.payrollRunItem.findMany({ where: { tenantId: actor.tenantId, runId: firstRun.id }, select: { employeeId: true, gross: true } }) : Promise.resolve([]),
    ]);
    const salaryBy = new Map<string, (typeof compensations)[number]>();
    for (const row of compensations) if (!salaryBy.has(row.employeeId)) salaryBy.set(row.employeeId, row);
    const profileBy = new Map(profiles.map(row => [row.employeeId, row]));
    const firstBy = new Map(firstItems.map(row => [row.employeeId, toCents(row.gross)]));

    const items: Prisma.PayrollRunItemCreateManyInput[] = [];
    const missingSalary: string[] = [];
    const totals = { employees: 0, gross: 0, deductions: 0, net: 0, inss: 0, irrf: 0, fgts: 0, withWarnings: 0 };
    for (const employee of employees) {
      const salary = salaryBy.get(employee.id);
      if (!salary) { missingSalary.push(employee.employeeNo); continue; }
      const profile = profileBy.get(employee.id);
      const pay = variable.get(employee.id);
      const variableAverage = pay && pay.months > 0 ? Math.round(pay.total / pay.months) : 0;
      const result: BrPayResult & { avos: number; full: number } = calculateBrThirteenth({
        installment, year: Number(year), hireDate: employee.hireDate ? dayOf(employee.hireDate) : null,
        salary: { type: salary.salaryType, amount: toCents(salary.amount), monthlyHours: salary.monthlyHours },
        variableAverage, firstInstallmentPaid: firstBy.get(employee.id) ?? 0,
        profile: { irrfDependents: profile?.irrfDependents ?? 0, alimonyPercent: profile ? Number(profile.alimonyPercent) : 0 },
        tables: table.tables,
      });
      if (result.avos === 0) continue;
      const warnings = [...result.warnings];
      if (!pay) warnings.push('NO_APPROVED_PAYROLL_FOR_AVERAGE');
      totals.employees++; totals.gross += result.gross; totals.deductions += result.deductions; totals.net += result.net; totals.inss += result.inss; totals.irrf += result.irrf; totals.fgts += result.fgts;
      if (warnings.length) totals.withWarnings++;
      items.push({
        tenantId: actor.tenantId, runId: run.id, employeeId: employee.id, employeeNo: employee.employeeNo, fullName: employee.fullName,
        gross: money(result.gross), deductions: money(result.deductions), net: money(result.net), inss: money(result.inss), irrf: money(result.irrf), fgts: money(result.fgts),
        lines: result.lines.map(line => ({ ...line, amount: money(line.amount) })) as unknown as Prisma.InputJsonValue,
        inputs: { installment, avos: result.avos, full: money(result.full), salary: { type: salary.salaryType, amount: salary.amount.toFixed(2), monthlyHours: salary.monthlyHours, effectiveFrom: dayOf(salary.effectiveFrom) }, variableAverage: money(variableAverage), monthsAveraged: pay?.months ?? 0, firstInstallmentPaid: money(firstBy.get(employee.id) ?? 0), profile: { irrfDependents: profile?.irrfDependents ?? 0, alimonyPercent: profile ? Number(profile.alimonyPercent) : 0 }, inssBase: money(result.inssBase), irrfBase: money(result.irrfBase), fgtsBase: money(result.fgtsBase) } as unknown as Prisma.InputJsonValue,
        warnings,
      });
    }
    const summary = {
      employees: totals.employees, withWarnings: totals.withWarnings, gross: money(totals.gross), deductions: money(totals.deductions), net: money(totals.net), inss: money(totals.inss), irrf: money(totals.irrf), fgts: money(totals.fgts),
      missingSalary: missingSalary.length, missingSalarySample: missingSalary.slice(0, 20), attendanceStatus: null, calendar: null, firstInstallmentRunId: firstRun?.id ?? null, durationMs: 0,
    };
    return this.persistCalculation(actor, run, expectedVersion, items, summary, table, started);
  }

  async run(actor: ActorContext, id: string, query: PayrollRunItemsQuery) {
    this.tenantWide(actor, 'payroll.import');
    const run = await this.loadRun(this.prisma, actor.tenantId, id);
    const { page, pageSize, skip } = pagination(query);
    const search = query.search?.trim();
    const where: Prisma.PayrollRunItemWhereInput = { tenantId: actor.tenantId, runId: id, ...(search ? { OR: [{ employeeNo: { contains: search, mode: 'insensitive' } }, { fullName: { contains: search, mode: 'insensitive' } }] } : {}), ...(query.warningsOnly === 'true' ? { NOT: { warnings: { isEmpty: true } } } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.payrollRunItem.findMany({ where, orderBy: [{ employeeNo: 'asc' }, { id: 'asc' }], skip, take: pageSize }),
      this.prisma.payrollRunItem.count({ where }),
    ]);
    return { run: this.publicRun(run), items: rows.map(row => ({ id: row.id, employeeId: row.employeeId, employeeNo: row.employeeNo, fullName: row.fullName, gross: row.gross.toFixed(2), deductions: row.deductions.toFixed(2), net: row.net.toFixed(2), inss: row.inss.toFixed(2), irrf: row.irrf.toFixed(2), fgts: row.fgts.toFixed(2), lines: row.lines, inputs: row.inputs, warnings: row.warnings })), page, pageSize, total };
  }

  /** Approval freezes the run and turns it into a payslip batch, published through the existing payslip flow. */
  async approve(actor: ActorContext, id: string, input: PayrollRunVersionInput) {
    this.tenantWide(actor, 'payroll.publish');
    return this.prisma.$transaction(async tx => {
      const run = await this.loadRun(tx, actor.tenantId, id);
      if (run.status !== 'CALCULATED' || run.version !== input.expectedVersion) throw new ConflictException('Payroll run status or version changed; refresh and retry');
      if (run.attendancePeriodId) {
        const period = await tx.attendancePeriod.findFirst({ where: { tenantId: actor.tenantId, id: run.attendancePeriodId }, select: { status: true, code: true } });
        if (!period || !['CLOSED', 'EXPORTED'].includes(period.status)) throw new ConflictException(`Close attendance period ${period?.code ?? ''} before approving payroll`);
      }
      const year = run.period.slice(0, 4);
      if (run.kind === 'THIRTEENTH_SECOND') {
        const first = await tx.payrollRun.findFirst({ where: { tenantId: actor.tenantId, kind: 'THIRTEENTH_FIRST', status: { not: 'CANCELLED' }, period: { startsWith: `${year}-` } }, select: { id: true, status: true } });
        if (first && first.status !== 'APPROVED') throw new ConflictException('Approve or cancel the 1st installment of the 13th salary first');
        // The deduction of the advance was taken from the approved 1st installment at calculation time.
        const usedFirst = (run.totals as { firstInstallmentRunId?: string | null } | null)?.firstInstallmentRunId ?? null;
        if (usedFirst !== (first?.id ?? null)) throw new ConflictException('The 1st installment changed after this calculation; recalculate');
      }
      if (run.kind === 'THIRTEENTH_FIRST' && await tx.payrollRun.findFirst({ where: { tenantId: actor.tenantId, kind: 'THIRTEENTH_SECOND', status: 'APPROVED', period: { startsWith: `${year}-` } }, select: { id: true } })) throw new ConflictException('The 13th salary of this year is already settled');
      const batchPeriod = batchPeriodFor(run.kind, run.period);
      if (await tx.payrollBatch.findFirst({ where: { tenantId: actor.tenantId, period: batchPeriod, currency: 'BRL' }, select: { id: true } })) throw new ConflictException(`A payslip batch for ${batchPeriod} BRL already exists`);
      const items = await tx.payrollRunItem.findMany({ where: { tenantId: actor.tenantId, runId: id }, orderBy: { employeeNo: 'asc' } });
      if (!items.length) throw new ConflictException('The run has no calculated payslips');
      const negative = items.find(item => item.net.isNegative());
      if (negative) throw new ConflictException(`Net pay is negative for ${negative.employeeNo}; fix the inputs and recalculate`);
      const at = new Date();
      const batch = await tx.payrollBatch.create({ data: { tenantId: actor.tenantId, period: batchPeriod, currency: 'BRL', status: 'IMPORTED', uploadedByUserId: actor.userId, sourceFileKey: `payroll-run:${id}` }, select: { id: true } });
      for (const item of items) {
        const lines = (item.lines as unknown as (Omit<PayLine, 'amount'> & { amount: string })[]).map((line, sortOrder): Prisma.PayslipLineUncheckedCreateWithoutPayslipInput => ({
          itemName: `${LINE_LABELS[line.code] ?? line.code}${line.reference ? ` (${line.reference})` : ''}${line.kind === 'INFO' ? ' — informativo' : ''}`,
          amount: new Prisma.Decimal(line.kind === 'DEDUCTION' ? `-${line.amount}` : line.amount), sortOrder, createdAt: at,
        }));
        await tx.payslip.create({ data: { tenantId: actor.tenantId, batchId: batch.id, employeeId: item.employeeId, netAmount: item.net, currency: 'BRL', createdAt: at, snapshotTakenAt: at, employeeNoSnapshot: item.employeeNo, fullNameSnapshot: item.fullName, lines: { create: lines } } });
      }
      const claimed = await tx.payrollRun.updateMany({ where: { id, version: input.expectedVersion, status: 'CALCULATED' }, data: { status: 'APPROVED', version: { increment: 1 }, batchId: batch.id, approvedAt: at, approvedByUserId: actor.userId } });
      if (!claimed.count) throw new ConflictException('Payroll run changed concurrently; refresh and retry');
      await this.audit(tx, actor, 'payroll.run.approve', 'payroll_run', id, { period: run.period, kind: run.kind, payslips: items.length, batchId: batch.id });
      return this.publicRun(await tx.payrollRun.findUniqueOrThrow({ where: { id } }));
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 300_000 });
  }

  async cancel(actor: ActorContext, id: string, input: PayrollRunVersionInput) {
    this.tenantWide(actor, 'payroll.import');
    return this.prisma.$transaction(async tx => {
      const claimed = await tx.payrollRun.updateMany({ where: { tenantId: actor.tenantId, id, version: input.expectedVersion, status: { in: ['DRAFT', 'CALCULATED'] } }, data: { status: 'CANCELLED', version: { increment: 1 } } });
      if (!claimed.count) throw new ConflictException('Only a draft or calculated run at the expected version can be cancelled');
      await this.audit(tx, actor, 'payroll.run.cancel', 'payroll_run', id, {});
      return this.publicRun(await tx.payrollRun.findUniqueOrThrow({ where: { id } }));
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}

