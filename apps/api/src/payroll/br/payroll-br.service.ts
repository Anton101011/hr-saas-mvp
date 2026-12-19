import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../../auth/auth.types';
import { rolesForPermission } from '../../platform/authorization-policy';
import { pagination } from '../../platform/list-query';
import { PrismaService } from '../../prisma.service';
import { TimeClockService } from '../../attendance/time-clock.service';
import { dateRange } from '../../attendance/attendance-time';
import { NATIONAL_ONLY, employeePlaces, holidayDaysAt, holidaysFor, placeKey, type HolidayPlace } from '../../attendance/holiday-place';
import { BR_DEFAULT_TABLES, NOTICE_OPTIONS, VARIABLE_PAY_CODES, acquisitionPeriods, calculateBrPayslip, calculateBrTermination, serviceYears, terminationDates, calculateBrThirteenth, calculateBrVacation, monthCalendar, normalizeTables, tablesFor, vacationEntitlement, vacationMonths, type BrPayInput, type BrPayrollTables, type BrPayResult, type PayLine } from './payroll-br';
import { CompensationImportInput, CompensationInput, PayrollEmployeesQuery, PayrollProfileInput, PayrollRunInput, PayrollRunItemsQuery, PayrollRunVersionInput, TaxTableInput, TerminationInput, TerminationListQuery, VacationHistoryImportInput, VacationInput, VacationListQuery } from './payroll-br.dto';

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
  FERIAS: 'Férias', FERIAS_MEDIAS: 'Férias — médias de variáveis', FERIAS_TERCO: '1/3 constitucional de férias', FERIAS_DOBRO: 'Dobra de férias (art. 137 CLT)',
  ABONO_PECUNIARIO: 'Abono pecuniário', ABONO_PECUNIARIO_TERCO: '1/3 sobre o abono pecuniário', INSS_FERIAS: 'INSS sobre férias', IRRF_FERIAS: 'IRRF sobre férias',
  FERIAS_NO_MES: 'Férias no mês (base do INSS)',
  SALDO_SALARIO: 'Saldo de salário', AVISO_PREVIO_INDENIZADO: 'Aviso prévio indenizado', DECIMO_TERCEIRO_PROPORCIONAL: '13º salário proporcional',
  FERIAS_VENCIDAS: 'Férias vencidas', FERIAS_VENCIDAS_DOBRO: 'Férias vencidas em dobro (art. 137 CLT)', FERIAS_PROPORCIONAIS: 'Férias proporcionais', FERIAS_RESCISAO_TERCO: '1/3 constitucional sobre férias indenizadas',
  AVISO_PREVIO_DESCONTO: 'Desconto do aviso prévio não cumprido', IRRF_13_REDUCAO_LEI_15270: 'Redução IRRF sobre o 13º (Lei 15.270/2025)', FGTS_MULTA: 'Multa rescisória do FGTS (recolhida pelo empregador)',
};
const VACATION_LEAVE_CODE = 'FERIAS';
const weekday = (day: string): number => dateOnly(day).getUTCDay();
const plusDays = (day: string, count: number): string => dayOf(new Date(dateOnly(day).getTime() + count * 86_400_000));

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

    // An approved termination settles the last month's salary balance on the TRCT.
    const employees = await this.prisma.employee.findMany({ where: { tenantId: actor.tenantId, status: { in: [...LIVE_STATUSES] }, OR: [{ hireDate: null }, { hireDate: { lte: dateOnly(end) } }], payrollTerminations: { none: { status: 'APPROVED', lastDay: { lte: dateOnly(end) } } } }, select: { id: true, employeeNo: true, fullName: true, hireDate: true }, orderBy: { employeeNo: 'asc' } });
    const terminated = await this.prisma.payrollTermination.count({ where: { tenantId: actor.tenantId, status: 'APPROVED', lastDay: { gte: dateOnly(start), lte: dateOnly(end) } } });
    const ids = employees.map(row => row.id);
    const places = await employeePlaces(this.prisma, actor.tenantId, ids);
    const [compensations, profiles, holidays, vacations] = await Promise.all([
      this.prisma.employeeCompensation.findMany({ where: { tenantId: actor.tenantId, employeeId: { in: ids }, effectiveFrom: { lte: dateOnly(end) } }, orderBy: { effectiveFrom: 'desc' } }),
      this.prisma.employeePayrollProfile.findMany({ where: { tenantId: actor.tenantId, employeeId: { in: ids } } }),
      holidaysFor(this.prisma, actor.tenantId, dateOnly(start), dateOnly(end), places.values()),
      this.prisma.vacationGrant.findMany({ where: { tenantId: actor.tenantId, status: 'APPROVED', startDate: { lte: dateOnly(end) }, endDate: { gte: dateOnly(start) } }, select: { employeeId: true, startDate: true, days: true, competences: true, imported: true } }),
    ]);
    // Vacation days and INSS competence share of this month, per employee.
    const vacationBy = new Map<string, NonNullable<BrPayInput['vacation']>>();
    const importedWithoutAmounts = new Set<string>();
    for (const grant of vacations) {
      const month = vacationMonths(dayOf(grant.startDate), grant.days).find(row => row.period === run.period);
      const share = (grant.competences as unknown as { period: string; remuneration: number; inss: number }[]).find(row => row.period === run.period);
      if (!month) continue;
      if (grant.imported && !share?.remuneration) importedWithoutAmounts.add(grant.employeeId);
      const current = vacationBy.get(grant.employeeId) ?? { days: 0, coversMonth: false, remuneration: 0, inss: 0 };
      vacationBy.set(grant.employeeId, { days: current.days + month.days, coversMonth: current.coversMonth || month.coversMonth, remuneration: current.remuneration + (share?.remuneration ?? 0), inss: current.inss + (share?.inss ?? 0) });
    }
    const compensationBy = new Map<string, typeof compensations>();
    for (const row of compensations) { const list = compensationBy.get(row.employeeId); if (list) list.push(row); else compensationBy.set(row.employeeId, [row]); }
    const profileBy = new Map(profiles.map(row => [row.employeeId, row]));
    // The DSR counts the rest days where the employee works: national plus their site's state and municipal holidays.
    const calendars = new Map<string, ReturnType<typeof monthCalendar>>();
    const calendarAt = (place: HolidayPlace): ReturnType<typeof monthCalendar> => { const key = placeKey(place); let found = calendars.get(key); if (!found) { found = monthCalendar(start, end, holidayDaysAt(holidays, place)); calendars.set(key, found); } return found; };
    const calendar = calendarAt(NATIONAL_ONLY);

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
      const holidayPlace = places.get(employee.id) ?? NATIONAL_ONLY, employeeCalendar = calendarAt(holidayPlace);
      // Salary changes inside the month (after the admission): monthly salaries are split by commercial days.
      const firstDay = employee.hireDate && dayOf(employee.hireDate) > start ? dayOf(employee.hireDate) : start;
      const changes = history.filter(row => dayOf(row.effectiveFrom) > firstDay).reverse();
      const atStart = history.find(row => dayOf(row.effectiveFrom) <= firstDay);
      const chain = changes.length && atStart ? [atStart, ...changes] : [];
      const salarySegments = chain.length > 1 && chain.every(row => row.salaryType === 'MONTHLY') ? chain.map(row => ({ from: dayOf(row.effectiveFrom), amount: toCents(row.amount) })) : null;
      const payInput: BrPayInput = {
        period: { start, end },
        salary: { type: salary.salaryType, amount: toCents(salary.amount), monthlyHours: salary.monthlyHours },
        hireDate: employee.hireDate ? dayOf(employee.hireDate) : null,
        calendar: employeeCalendar,
        attendance: attendance ? { workedMinutes: attendance.workedMinutes, overtimeMinutes: attendance.overtimeMinutes, restDayWorkMinutes: attendance.restDayWorkMinutes, nightReducedMinutes: attendance.nightReducedMinutes, payOvertimeMinutes: attendance.payOvertimeMinutes, payOvertimeTier2Minutes: attendance.payOvertimeTier2Minutes, payRestDayMinutes: attendance.payRestDayMinutes, unpaidShortfallMinutes: attendance.unpaidShortfallMinutes, dsrLossWeeks: attendance.dsrLossWeeks } : null,
        premiums: attendance ? { overtime: attendance.premiums.overtime, overtimeTier2: attendance.premiums.overtimeTier2, restDay: attendance.premiums.restDay, night: attendance.premiums.night } : { overtime: 50, overtimeTier2: 50, restDay: 100, night: 20 },
        vacation: vacationBy.get(employee.id) ?? null,
        salarySegments,
        profile: { irrfDependents: profile?.irrfDependents ?? 0, salarioFamiliaChildren: profile?.salarioFamiliaChildren ?? 0, transportVoucher: profile?.transportVoucher ?? false, transportVoucherCost: profile?.transportVoucherCost ? toCents(profile.transportVoucherCost) : null, alimonyPercent: profile ? Number(profile.alimonyPercent) : 0 },
        tables: table.tables,
      };
      const result = calculateBrPayslip(payInput);
      const warnings = [...result.warnings];
      if (changes.length && !salarySegments) warnings.push('SALARY_CHANGED_IN_MONTH');
      if (importedWithoutAmounts.has(employee.id)) warnings.push('IMPORTED_VACATION_NO_AMOUNTS');
      totals.employees++; totals.gross += result.gross; totals.deductions += result.deductions; totals.net += result.net; totals.inss += result.inss; totals.irrf += result.irrf; totals.fgts += result.fgts;
      if (warnings.length) totals.withWarnings++;
      items.push({
        tenantId: actor.tenantId, runId: run.id, employeeId: employee.id, employeeNo: employee.employeeNo, fullName: employee.fullName,
        gross: money(result.gross), deductions: money(result.deductions), net: money(result.net), inss: money(result.inss), irrf: money(result.irrf), fgts: money(result.fgts),
        lines: result.lines.map(line => ({ ...line, amount: money(line.amount) })) as unknown as Prisma.InputJsonValue,
        inputs: { salary: { type: salary.salaryType, amount: salary.amount.toFixed(2), monthlyHours: salary.monthlyHours, effectiveFrom: dayOf(salary.effectiveFrom) }, ruleSetCode: attendance?.ruleSetCode ?? null, premiums: payInput.premiums, vacation: payInput.vacation, salarySegments: salarySegments?.map(row => ({ from: row.from, amount: money(row.amount) })) ?? null, attendance: payInput.attendance, profile: payInput.profile, calendar: employeeCalendar, holidayPlace, hourlyRate: Number((result.hourlyRate / 100).toFixed(4)), inssBase: money(result.inssBase), irrfBase: money(result.irrfBase), fgtsBase: money(result.fgtsBase) } as unknown as Prisma.InputJsonValue,
        warnings,
      });
    }
    const summary = {
      employees: totals.employees, withWarnings: totals.withWarnings, gross: money(totals.gross), deductions: money(totals.deductions), net: money(totals.net), inss: money(totals.inss), irrf: money(totals.irrf), fgts: money(totals.fgts),
      missingSalary: missingSalary.length, missingSalarySample: missingSalary.slice(0, 20), attendanceStatus, calendar, terminated, durationMs: 0,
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

  /** Per employee: approved monthly payrolls from `fromPeriod` up to (not including) `beforePeriod`, and their habitual variable pay. */
  private async variablePay(tenantId: string, fromPeriod: string, beforePeriod: string, employeeId?: string): Promise<Map<string, { months: number; total: number }>> {
    const rows = await this.prisma.$queryRaw<{ employeeId: string; months: number; total: string }[]>`
      SELECT i."employeeId" AS "employeeId", COUNT(DISTINCT i.id)::int AS months,
             COALESCE(SUM((l->>'amount')::numeric) FILTER (WHERE l->>'code' = ANY(${[...VARIABLE_PAY_CODES]}::text[])), 0)::text AS total
      FROM "PayrollRunItem" i
      JOIN "PayrollRun" r ON r.id = i."runId" AND r."tenantId" = i."tenantId"
      LEFT JOIN LATERAL jsonb_array_elements(i.lines::jsonb) l ON true
      WHERE r."tenantId" = ${tenantId}::uuid AND r.status = 'APPROVED' AND r.kind = 'MONTHLY'
        AND r.period >= ${fromPeriod} AND r.period < ${beforePeriod}
        AND (${employeeId ?? null}::uuid IS NULL OR i."employeeId" = ${employeeId ?? null}::uuid)
      GROUP BY i."employeeId"`;
    return new Map(rows.map(row => [row.employeeId, { months: row.months, total: toCents(row.total) }]));
  }

  /** 13th-salary installment for every live employee with a salary; variable pay is averaged from approved payrolls. */
  private async calculateThirteenth(actor: ActorContext, run: { id: string; period: string; kind: RunKind }, expectedVersion: number, table: { effectiveFrom: string; tables: BrPayrollTables; source: string }, started: number) {
    const year = run.period.slice(0, 4);
    const installment = run.kind === 'THIRTEENTH_FIRST' ? 'FIRST' as const : 'SECOND' as const;
    // The 1st installment covers employees hired by its payment month; the 2nd everyone hired during the year.
    const end = installment === 'FIRST' ? monthBounds(run.period).end : `${year}-12-31`;
    // The 13th of a year ended by an approved termination is paid on the TRCT.
    const employees = await this.prisma.employee.findMany({ where: { tenantId: actor.tenantId, status: { in: [...LIVE_STATUSES] }, OR: [{ hireDate: null }, { hireDate: { lte: dateOnly(end) } }], payrollTerminations: { none: { status: 'APPROVED', lastDay: { lte: dateOnly(`${year}-12-31`) } } } }, select: { id: true, employeeNo: true, fullName: true, hireDate: true }, orderBy: { employeeNo: 'asc' } });
    const ids = employees.map(row => row.id);
    const firstRun = installment === 'SECOND'
      ? await this.prisma.payrollRun.findFirst({ where: { tenantId: actor.tenantId, kind: 'THIRTEENTH_FIRST', status: 'APPROVED', period: { startsWith: `${year}-` } }, select: { id: true } })
      : null;
    const [compensations, profiles, variable, firstItems] = await Promise.all([
      this.prisma.employeeCompensation.findMany({ where: { tenantId: actor.tenantId, employeeId: { in: ids }, effectiveFrom: { lte: dateOnly(end) } }, orderBy: { effectiveFrom: 'desc' } }),
      this.prisma.employeePayrollProfile.findMany({ where: { tenantId: actor.tenantId, employeeId: { in: ids } } }),
      this.variablePay(actor.tenantId, `${year}-01`, run.period),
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

  // ---------- vacation (férias) ----------
  private publicVacation(row: { id: string; employeeId: string; acquisitionStart: Date; acquisitionEnd: Date; startDate: Date; endDate: Date; days: number; abonoDays: number; unjustifiedAbsences: number; double: boolean; imported: boolean; paymentDate: Date; status: string; version: number; gross: Prisma.Decimal; deductions: Prisma.Decimal; net: Prisma.Decimal; inss: Prisma.Decimal; irrf: Prisma.Decimal; fgts: Prisma.Decimal; lines: Prisma.JsonValue; inputs: Prisma.JsonValue; competences: Prisma.JsonValue; warnings: string[]; batchId: string | null; approvedAt: Date | null; createdAt: Date; employee?: { employeeNo: string; fullName: string } }) {
    return {
      id: row.id, employeeId: row.employeeId, employeeNo: row.employee?.employeeNo ?? null, fullName: row.employee?.fullName ?? null,
      acquisitionStart: dayOf(row.acquisitionStart), acquisitionEnd: dayOf(row.acquisitionEnd), startDate: dayOf(row.startDate), endDate: dayOf(row.endDate), returnDate: plusDays(dayOf(row.endDate), 1),
      days: row.days, abonoDays: row.abonoDays, unjustifiedAbsences: row.unjustifiedAbsences, double: row.double, imported: row.imported, paymentDate: dayOf(row.paymentDate), status: row.status, version: row.version,
      gross: row.gross.toFixed(2), deductions: row.deductions.toFixed(2), net: row.net.toFixed(2), inss: row.inss.toFixed(2), irrf: row.irrf.toFixed(2), fgts: row.fgts.toFixed(2),
      lines: row.lines, inputs: row.inputs, competences: (row.competences as unknown as { period: string; days: number; remuneration: number; inss: number }[]).map(c => ({ period: c.period, days: c.days, remuneration: money(c.remuneration), inss: money(c.inss) })),
      warnings: row.warnings, batchId: row.batchId, approvedAt: row.approvedAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString(),
    };
  }

  /**
   * Acquisition periods with entitlement, days used (enjoyed plus sold) and concession deadline, from the admission date.
   * Periods starting before settledBefore were settled under the previous payroll system and have nothing left.
   */
  private vacationBalance(hireDate: string, asOf: string, grants: { acquisitionStart: Date; days: number; abonoDays: number; unjustifiedAbsences: number }[], settledBefore: string | null = null) {
    return acquisitionPeriods(hireDate, asOf).map(period => {
      const own = grants.filter(grant => dayOf(grant.acquisitionStart) === period.start);
      const entitled = vacationEntitlement(own[0]?.unjustifiedAbsences ?? 0);
      const settled = settledBefore !== null && period.start < settledBefore;
      const used = settled ? entitled : own.reduce((sum, grant) => sum + grant.days + grant.abonoDays, 0);
      return { ...period, entitled, used, settled, balance: Math.max(0, entitled - used), abonoUsed: own.reduce((sum, grant) => sum + grant.abonoDays, 0), fractions: settled ? 3 : own.length, longestFraction: Math.max(0, ...own.map(grant => grant.days)), absences: own[0]?.unjustifiedAbsences ?? null, overdue: !settled && period.complete && entitled - used > 0 && period.concessionEnd < asOf };
    });
  }
  private async settledBefore(tx: Tx | PrismaService, tenantId: string, employeeId: string): Promise<string | null> {
    const profile = await tx.employeePayrollProfile.findFirst({ where: { tenantId, employeeId }, select: { vacationSettledBefore: true } });
    return profile?.vacationSettledBefore ? dayOf(profile.vacationSettledBefore) : null;
  }

  /** One employee's acquisition periods and vacation receipts. */
  async employeeVacations(actor: ActorContext, employeeId: string) {
    this.tenantWide(actor, 'payroll.import');
    const employee = await this.employee(this.prisma, actor.tenantId, employeeId);
    const grants = await this.prisma.vacationGrant.findMany({ where: { tenantId: actor.tenantId, employeeId }, orderBy: { startDate: 'desc' } });
    const live = grants.filter(grant => grant.status !== 'CANCELLED');
    const settledBefore = await this.settledBefore(this.prisma, actor.tenantId, employeeId);
    return {
      employee: { id: employee.id, employeeNo: employee.employeeNo, fullName: employee.fullName, hireDate: employee.hireDate ? dayOf(employee.hireDate) : null },
      settledBefore,
      periods: employee.hireDate ? this.vacationBalance(dayOf(employee.hireDate), dayOf(new Date()), live, settledBefore).reverse() : [],
      grants: grants.map(grant => this.publicVacation(grant)),
    };
  }

  /** Vacations of the tenant from a date on (default: today), soonest first. */
  async vacations(actor: ActorContext, query: VacationListQuery) {
    this.tenantWide(actor, 'payroll.import');
    const { page, pageSize, skip } = pagination(query);
    const where: Prisma.VacationGrantWhereInput = { tenantId: actor.tenantId, endDate: { gte: dateOnly(query.from ?? dayOf(new Date())) }, ...(query.status ? { status: query.status } : { status: { not: 'CANCELLED' } }) };
    const [rows, total] = await Promise.all([
      this.prisma.vacationGrant.findMany({ where, include: { employee: { select: { employeeNo: true, fullName: true } } }, orderBy: [{ startDate: 'asc' }, { id: 'asc' }], skip, take: pageSize }),
      this.prisma.vacationGrant.count({ where }),
    ]);
    return { items: rows.map(row => this.publicVacation(row)), page, pageSize, total };
  }

  /**
   * Schedules a vacation for the oldest completed acquisition period with days left and calculates its receipt.
   * CLT rules enforced: entitlement by absences (art. 130), up to three fractions with one of at least 14 days and none
   * under 5 (art. 134 §1º), no start in the two days before a Sunday or a holiday where the employee works (art. 134 §3º), abono of at
   * most a third (art. 143), and double pay for days after the concession deadline (art. 137).
   */
  async createVacation(actor: ActorContext, input: VacationInput) {
    this.tenantWide(actor, 'payroll.import');
    validDay(input.startDate, 'startDate');
    const abonoDays = input.abonoDays ?? 0;
    const endDate = plusDays(input.startDate, input.days - 1);
    return this.prisma.$transaction(async tx => {
      const employee = await this.employee(tx, actor.tenantId, input.employeeId);
      if (!(LIVE_STATUSES as readonly string[]).includes(employee.status)) throw new ConflictException('Vacation can only be scheduled for active employees');
      if (!employee.hireDate) throw new ConflictException('The employee has no admission date');
      const grants = await tx.vacationGrant.findMany({ where: { tenantId: actor.tenantId, employeeId: employee.id, status: { not: 'CANCELLED' } } });
      if (grants.some(grant => dayOf(grant.startDate) <= endDate && dayOf(grant.endDate) >= input.startDate)) throw new ConflictException('The dates overlap another vacation of this employee');
      const periods = this.vacationBalance(dayOf(employee.hireDate), input.startDate, grants, await this.settledBefore(tx, actor.tenantId, employee.id));
      const period = periods.find(row => row.complete && row.balance > 0);
      if (!period) throw new ConflictException('No completed acquisition period with vacation days left before this date');
      const absences = period.absences ?? input.unjustifiedAbsences ?? 0;
      if (period.absences !== null && input.unjustifiedAbsences !== undefined && input.unjustifiedAbsences !== period.absences) throw new BadRequestException(`Absences for this acquisition period were already recorded as ${period.absences}`);
      const entitled = vacationEntitlement(absences);
      const balance = Math.max(0, entitled - period.used);
      if (input.days + abonoDays > balance) throw new ConflictException(`Only ${balance} vacation day(s) left in the acquisition period ${period.start} to ${period.end}`);
      if (period.abonoUsed + abonoDays > Math.floor(entitled / 3)) throw new BadRequestException(`At most ${Math.floor(entitled / 3)} day(s) can be sold (abono pecuniário)`);
      if (period.fractions >= 3) throw new ConflictException('Vacation can be split into at most three periods');
      if (input.days < 14 && period.longestFraction < 14 && balance - input.days - abonoDays < 14 && entitled >= 14) throw new BadRequestException('One of the vacation periods must have at least 14 days');
      const place = (await employeePlaces(tx, actor.tenantId, [employee.id])).get(employee.id)!;
      const holidays = holidayDaysAt(await holidaysFor(tx, actor.tenantId, dateOnly(input.startDate), dateOnly(plusDays(input.startDate, 2)), [place]), place);
      if ([1, 2].some(offset => { const day = plusDays(input.startDate, offset); return weekday(day) === 0 || holidays.has(day); })) throw new BadRequestException('Vacation cannot start in the two days before a Sunday or holiday (CLT art. 134 §3º)');
      const months = vacationMonths(input.startDate, input.days).map(row => row.period);
      const closed = await tx.payrollRun.findFirst({ where: { tenantId: actor.tenantId, kind: 'MONTHLY', status: 'APPROVED', period: { in: months } }, select: { period: true } });
      if (closed) throw new ConflictException(`Payroll ${closed.period} is already approved; it would no longer match this vacation`);

      const salary = await tx.employeeCompensation.findFirst({ where: { tenantId: actor.tenantId, employeeId: employee.id, effectiveFrom: { lte: dateOnly(input.startDate) } }, orderBy: { effectiveFrom: 'desc' } });
      if (!salary) throw new ConflictException('The employee has no salary in force on the start date');
      const profile = await tx.employeePayrollProfile.findFirst({ where: { tenantId: actor.tenantId, employeeId: employee.id } });
      const overrides = await tx.payrollTaxTable.findMany({ where: { tenantId: actor.tenantId, country: 'BR' } });
      const table = tablesFor(input.startDate, overrides.map(row => ({ effectiveFrom: dayOf(row.effectiveFrom), tables: row.tables })));
      if (!table) throw new ConflictException('No statutory tables cover the start date');
      // Habitual variable pay: average of the approved payrolls of the twelve months before the vacation month.
      const startMonth = input.startDate.slice(0, 7);
      const from = dayOf(new Date(Date.UTC(Number(startMonth.slice(0, 4)), Number(startMonth.slice(5, 7)) - 13, 1))).slice(0, 7);
      const pay = (await this.variablePay(actor.tenantId, from, startMonth, employee.id)).get(employee.id);
      const variableAverage = pay && pay.months > 0 ? Math.round(pay.total / pay.months) : 0;
      const doubleDays = endDate > period.concessionEnd ? Math.min(input.days, Math.round((dateOnly(endDate).getTime() - dateOnly(period.concessionEnd).getTime()) / 86_400_000)) : 0;
      const result = calculateBrVacation({ startDate: input.startDate, days: input.days, abonoDays, doubleDays, salary: { type: salary.salaryType, amount: toCents(salary.amount), monthlyHours: salary.monthlyHours }, variableAverage, profile: { irrfDependents: profile?.irrfDependents ?? 0, alimonyPercent: profile ? Number(profile.alimonyPercent) : 0 }, tables: table.tables });
      const warnings = [...result.warnings];
      if (result.paymentDate < dayOf(new Date())) warnings.push('PAYMENT_DATE_PASSED');
      if (doubleDays > 0) warnings.push('DOUBLE_PAY');
      const leave = await tx.leaveRequest.findFirst({ where: { tenantId: actor.tenantId, employeeId: employee.id, status: { in: ['PENDING', 'APPROVED'] }, startAt: { lt: dateOnly(plusDays(endDate, 2)) }, endAt: { gt: dateOnly(plusDays(input.startDate, -1)) } }, select: { id: true } });
      if (leave) warnings.push('OVERLAPS_LEAVE');
      const row = await tx.vacationGrant.create({
        data: {
          tenantId: actor.tenantId, employeeId: employee.id, acquisitionStart: dateOnly(period.start), acquisitionEnd: dateOnly(period.end), startDate: dateOnly(input.startDate), endDate: dateOnly(endDate),
          days: input.days, abonoDays, unjustifiedAbsences: absences, double: doubleDays > 0, paymentDate: dateOnly(result.paymentDate), status: 'CALCULATED',
          gross: money(result.gross), deductions: money(result.deductions), net: money(result.net), inss: money(result.inss), irrf: money(result.irrf), fgts: money(result.fgts),
          lines: result.lines.map(line => ({ ...line, amount: money(line.amount) })) as unknown as Prisma.InputJsonValue,
          inputs: { salary: { type: salary.salaryType, amount: salary.amount.toFixed(2), monthlyHours: salary.monthlyHours, effectiveFrom: dayOf(salary.effectiveFrom) }, variableAverage: money(variableAverage), monthsAveraged: pay?.months ?? 0, entitled, balanceBefore: balance, concessionEnd: period.concessionEnd, doubleDays, tables: table.effectiveFrom, irrfBase: money(result.irrfBase), fgtsBase: money(result.fgtsBase) } as unknown as Prisma.InputJsonValue,
          competences: result.competences as unknown as Prisma.InputJsonValue,
          warnings, createdByUserId: actor.userId,
        },
        include: { employee: { select: { employeeNo: true, fullName: true } } },
      });
      await this.audit(tx, actor, 'payroll.vacation.create', 'vacation_grant', row.id, { employeeId: employee.id, startDate: input.startDate, days: input.days, abonoDays });
      return this.publicVacation(row);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  /** Approval issues the receipt as a payslip batch and records the days as approved leave, so attendance treats them as vacation. */
  async approveVacation(actor: ActorContext, id: string, input: PayrollRunVersionInput) {
    this.tenantWide(actor, 'payroll.publish');
    return this.prisma.$transaction(async tx => {
      const grant = await tx.vacationGrant.findFirst({ where: { tenantId: actor.tenantId, id }, include: { employee: { select: { employeeNo: true, fullName: true } } } });
      if (!grant) throw new NotFoundException('Vacation not found');
      if (grant.status !== 'CALCULATED' || grant.version !== input.expectedVersion) throw new ConflictException('Vacation status or version changed; refresh and retry');
      const startDate = dayOf(grant.startDate), endDate = dayOf(grant.endDate);
      const closed = await tx.payrollRun.findFirst({ where: { tenantId: actor.tenantId, kind: 'MONTHLY', status: 'APPROVED', period: { in: vacationMonths(startDate, grant.days).map(row => row.period) } }, select: { period: true } });
      if (closed) throw new ConflictException(`Payroll ${closed.period} is already approved; cancel this vacation and schedule it again`);
      const at = new Date();
      const batch = await tx.payrollBatch.create({ data: { tenantId: actor.tenantId, period: `FERIAS ${startDate} ${grant.employee.employeeNo}`, currency: 'BRL', status: 'IMPORTED', uploadedByUserId: actor.userId, sourceFileKey: `vacation:${id}` }, select: { id: true } });
      const lines = (grant.lines as unknown as (Omit<PayLine, 'amount'> & { amount: string })[]).map((line, sortOrder): Prisma.PayslipLineUncheckedCreateWithoutPayslipInput => ({
        itemName: `${LINE_LABELS[line.code] ?? line.code}${line.reference ? ` (${line.reference})` : ''}${line.kind === 'INFO' ? ' — informativo' : ''}`,
        amount: new Prisma.Decimal(line.kind === 'DEDUCTION' ? `-${line.amount}` : line.amount), sortOrder, createdAt: at,
      }));
      await tx.payslip.create({ data: { tenantId: actor.tenantId, batchId: batch.id, employeeId: grant.employeeId, netAmount: grant.net, currency: 'BRL', createdAt: at, snapshotTakenAt: at, employeeNoSnapshot: grant.employee.employeeNo, fullNameSnapshot: grant.employee.fullName, lines: { create: lines } } });
      const type = await tx.leaveType.findFirst({ where: { tenantId: actor.tenantId, code: VACATION_LEAVE_CODE }, select: { id: true, name: true } })
        ?? await tx.leaveType.create({ data: { tenantId: actor.tenantId, code: VACATION_LEAVE_CODE, name: 'Férias' }, select: { id: true, name: true } });
      const zone = (await tx.tenant.findUniqueOrThrow({ where: { id: actor.tenantId }, select: { businessTimeZone: true } })).businessTimeZone;
      const range = dateRange(startDate, endDate, zone);
      const leave = await tx.leaveRequest.create({ data: { tenantId: actor.tenantId, employeeId: grant.employeeId, leaveTypeId: type.id, leaveTypeNameSnapshot: type.name, startAt: range.from, endAt: range.to, reason: `Férias ${dayOf(grant.acquisitionStart)} a ${dayOf(grant.acquisitionEnd)}`, status: 'APPROVED' }, select: { id: true } });
      const claimed = await tx.vacationGrant.updateMany({ where: { id, version: input.expectedVersion, status: 'CALCULATED' }, data: { status: 'APPROVED', version: { increment: 1 }, batchId: batch.id, leaveRequestId: leave.id, approvedAt: at, approvedByUserId: actor.userId } });
      if (!claimed.count) throw new ConflictException('Vacation changed concurrently; refresh and retry');
      await this.audit(tx, actor, 'payroll.vacation.approve', 'vacation_grant', id, { employeeId: grant.employeeId, startDate, days: grant.days, batchId: batch.id, leaveRequestId: leave.id });
      return this.publicVacation(await tx.vacationGrant.findUniqueOrThrow({ where: { id }, include: { employee: { select: { employeeNo: true, fullName: true } } } }));
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  /**
   * Go-live load of the vacation history kept by the previous payroll system, all or nothing; dryRun only validates.
   * A row without startDate settles every acquisition period starting before acquisitionStart; a row with it is one
   * vacation taken (a fraction or an abono) and counts toward its period's balance, fractions and absences. Imported
   * vacations carry no receipt here: their legacy amounts only feed the INSS of a month still open in this system.
   */
  async importVacationHistory(actor: ActorContext, input: VacationHistoryImportInput) {
    this.tenantWide(actor, 'payroll.import');
    const today = dayOf(new Date());
    const numbers = [...new Set(input.rows.map(row => row.employeeNo))];
    const employees = await this.prisma.employee.findMany({ where: { tenantId: actor.tenantId, employeeNo: { in: numbers } }, select: { id: true, employeeNo: true, hireDate: true } });
    const byNo = new Map(employees.map(row => [row.employeeNo, row]));
    const ids = employees.map(row => row.id);
    const [existing, profiles, approvedRuns] = await Promise.all([
      this.prisma.vacationGrant.findMany({ where: { tenantId: actor.tenantId, employeeId: { in: ids }, status: { not: 'CANCELLED' } }, select: { employeeId: true, acquisitionStart: true, startDate: true, endDate: true, days: true, abonoDays: true, unjustifiedAbsences: true } }),
      this.prisma.employeePayrollProfile.findMany({ where: { tenantId: actor.tenantId, employeeId: { in: ids } }, select: { employeeId: true, vacationSettledBefore: true } }),
      this.prisma.payrollRun.findMany({ where: { tenantId: actor.tenantId, kind: 'MONTHLY', status: 'APPROVED' }, select: { period: true } }),
    ]);
    const closedMonths = new Set(approvedRuns.map(run => run.period));
    const grantsBy = new Map<string, { acquisitionStart: Date; startDate: string; endDate: string; days: number; abonoDays: number; unjustifiedAbsences: number }[]>();
    for (const grant of existing) {
      const list = grantsBy.get(grant.employeeId) ?? [];
      list.push({ acquisitionStart: grant.acquisitionStart, startDate: dayOf(grant.startDate), endDate: dayOf(grant.endDate), days: grant.days, abonoDays: grant.abonoDays, unjustifiedAbsences: grant.unjustifiedAbsences });
      grantsBy.set(grant.employeeId, list);
    }
    const settledBy = new Map(profiles.map(row => [row.employeeId, row.vacationSettledBefore ? dayOf(row.vacationSettledBefore) : null]));
    const errors: { row: number; employeeNo: string; error: string }[] = [];
    const settlements = new Map<string, string>();
    const grants: Prisma.VacationGrantCreateManyInput[] = [];
    const at = new Date();
    // Settlement rows first, wherever they sit in the file, so vacation rows see them.
    const order = input.rows.map((row, index) => ({ row, index })).sort((a, b) => Number(a.row.startDate !== undefined) - Number(b.row.startDate !== undefined) || a.index - b.index);
    order.forEach(({ row, index }) => {
      const n = index + 1, fail = (error: string) => errors.push({ row: n, employeeNo: row.employeeNo, error });
      const employee = byNo.get(row.employeeNo);
      if (!employee) return fail('Unknown employee number');
      if (!employee.hireDate) return fail('The employee has no admission date');
      for (const [field, value] of [['acquisitionStart', row.acquisitionStart], ['startDate', row.startDate]] as const) {
        if (value !== undefined && dayOf(dateOnly(value)) !== value) return fail(`${field} is not a valid date`);
      }
      const periods = acquisitionPeriods(dayOf(employee.hireDate), today);
      const period = periods.find(item => item.start === row.acquisitionStart);
      if (!period) return fail(`${row.acquisitionStart} is not the start of an acquisition period of this employee (admission ${dayOf(employee.hireDate)})`);
      if ((row.startDate === undefined) !== (row.days === undefined)) return fail('Give startDate and days together, or neither to settle the earlier periods');
      if (row.startDate === undefined || row.days === undefined) {
        if (settlements.has(employee.id)) return fail('Only one settlement row per employee');
        settlements.set(employee.id, row.acquisitionStart);
        return;
      }
      const startDate: string = row.startDate, days: number = row.days;
      const abonoDays = row.abonoDays ?? 0;
      const endDate = plusDays(startDate, days - 1);
      const settledAlready = settledBy.get(employee.id) ?? null;
      if (settledAlready && period.start < settledAlready && !settlements.has(employee.id)) return fail(`Acquisition periods before ${settledAlready} are already settled`);
      if (!period.complete || row.startDate <= period.end) return fail(`The vacation must start after the acquisition period ends (${period.end})`);
      if (endDate >= today) return fail('Only vacations already ended can be imported; schedule the others here');
      const own = grantsBy.get(employee.id) ?? [];
      if (own.some(grant => grant.startDate <= endDate && grant.endDate >= startDate)) return fail('The dates overlap another vacation of this employee');
      const sameperiod = own.filter(grant => dayOf(grant.acquisitionStart) === period.start);
      const absences = row.unjustifiedAbsences ?? sameperiod[0]?.unjustifiedAbsences ?? 0;
      if (sameperiod.length && sameperiod[0].unjustifiedAbsences !== absences) return fail(`Absences for this acquisition period were already recorded as ${sameperiod[0].unjustifiedAbsences}`);
      const entitled = vacationEntitlement(absences);
      const used = sameperiod.reduce((sum, grant) => sum + grant.days + grant.abonoDays, 0);
      if (used + row.days + abonoDays > entitled) return fail(`Only ${Math.max(0, entitled - used)} day(s) left in the acquisition period ${period.start} to ${period.end}`);
      if (sameperiod.reduce((sum, grant) => sum + grant.abonoDays, 0) + abonoDays > Math.floor(entitled / 3)) return fail(`At most ${Math.floor(entitled / 3)} day(s) can be sold (abono pecuniário)`);
      if (sameperiod.length >= 3) return fail('Vacation can be split into at most three periods');
      // Spread the legacy amounts over the competence months by days; the last month takes the rounding remainder.
      const months = vacationMonths(row.startDate, row.days);
      const paidHere = months.find(month => closedMonths.has(month.period));
      if (paidHere) return fail(`Payroll ${paidHere.period} was already approved in this system; vacations of months run here must be scheduled here`);
      const remuneration = row.remuneration ? toCents(row.remuneration) : 0, inss = row.inss ? toCents(row.inss) : 0;
      let restR = remuneration, restI = inss;
      const competences = months.map((month, i) => {
        const last = i === months.length - 1;
        const r = last ? restR : Math.round(remuneration * month.days / days), s = last ? restI : Math.round(inss * month.days / days);
        restR -= r; restI -= s;
        return { period: month.period, days: month.days, remuneration: r, inss: s };
      });
      own.push({ acquisitionStart: dateOnly(period.start), startDate: row.startDate, endDate, days: row.days, abonoDays, unjustifiedAbsences: absences });
      grantsBy.set(employee.id, own);
      grants.push({
        tenantId: actor.tenantId, employeeId: employee.id, acquisitionStart: dateOnly(period.start), acquisitionEnd: dateOnly(period.end), startDate: dateOnly(row.startDate), endDate: dateOnly(endDate),
        days: row.days, abonoDays, unjustifiedAbsences: absences, double: endDate > period.concessionEnd, imported: true, paymentDate: dateOnly(plusDays(row.startDate, -2)), status: 'APPROVED',
        gross: money(remuneration), deductions: money(inss), net: money(remuneration - inss), inss: money(inss), irrf: '0.00', fgts: '0.00',
        lines: [], inputs: { source: 'IMPORT', remuneration: row.remuneration ?? null, inss: row.inss ?? null } as Prisma.InputJsonValue, competences: competences as unknown as Prisma.InputJsonValue,
        warnings: [], createdByUserId: actor.userId, approvedByUserId: actor.userId, approvedAt: at,
      });
    });
    // A settlement may not hide a vacation recorded for a period it settles.
    for (const [employeeId, before] of settlements) {
      const clash = (grantsBy.get(employeeId) ?? []).find(grant => dayOf(grant.acquisitionStart) < before);
      const employeeNo = employees.find(row => row.id === employeeId)!.employeeNo;
      if (clash) errors.push({ row: 0, employeeNo, error: `A vacation of the acquisition period ${dayOf(clash.acquisitionStart)} is recorded; settle from that period on, or drop its rows` });
    }
    const summary = { rows: input.rows.length, settlements: settlements.size, vacations: grants.length };
    if (errors.length || input.dryRun) return { valid: errors.length === 0, dryRun: !!input.dryRun, ...summary, saved: 0, errors: errors.slice(0, 500) };
    await this.prisma.$transaction(async tx => {
      for (const [employeeId, before] of settlements) {
        await tx.employeePayrollProfile.upsert({ where: { tenantId_employeeId: { tenantId: actor.tenantId, employeeId } }, create: { tenantId: actor.tenantId, employeeId, vacationSettledBefore: dateOnly(before) }, update: { vacationSettledBefore: dateOnly(before), version: { increment: 1 } } });
      }
      for (let i = 0; i < grants.length; i += ITEM_CHUNK) await tx.vacationGrant.createMany({ data: grants.slice(i, i + ITEM_CHUNK) });
      await this.audit(tx, actor, 'payroll.vacation.import', 'vacation_grant', actor.tenantId, summary);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 300_000 });
    return { valid: true, dryRun: false, ...summary, saved: settlements.size + grants.length, errors: [] };
  }

  /** Cancels a calculated receipt, or withdraws an imported history row entered by mistake. */
  async cancelVacation(actor: ActorContext, id: string, input: PayrollRunVersionInput) {
    this.tenantWide(actor, 'payroll.import');
    return this.prisma.$transaction(async tx => {
      const claimed = await tx.vacationGrant.updateMany({ where: { tenantId: actor.tenantId, id, version: input.expectedVersion, OR: [{ status: 'CALCULATED' }, { status: 'APPROVED', imported: true }] }, data: { status: 'CANCELLED', version: { increment: 1 } } });
      if (!claimed.count) throw new ConflictException('Only a calculated or imported vacation at the expected version can be cancelled');
      await this.audit(tx, actor, 'payroll.vacation.cancel', 'vacation_grant', id, {});
      return this.publicVacation(await tx.vacationGrant.findUniqueOrThrow({ where: { id }, include: { employee: { select: { employeeNo: true, fullName: true } } } }));
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  // ---------- termination (rescisão, TRCT) ----------
  private publicTermination(row: Prisma.PayrollTerminationGetPayload<{ include: { employee: { select: { employeeNo: true; fullName: true; hireDate: true; status: true } } } }>) {
    return {
      id: row.id, employeeId: row.employeeId, employeeNo: row.employee.employeeNo, fullName: row.employee.fullName, hireDate: row.employee.hireDate ? dayOf(row.employee.hireDate) : null, employeeStatus: row.employee.status,
      type: row.type, notice: row.notice, lastDay: dayOf(row.lastDay), noticeDays: row.noticeDays, indemnifiedDays: row.indemnifiedDays, projectedEnd: dayOf(row.projectedEnd), paymentDeadline: dayOf(row.paymentDeadline),
      unjustifiedAbsences: row.unjustifiedAbsences, fgtsBalance: row.fgtsBalance.toFixed(2), fgtsFine: row.fgtsFine.toFixed(2), reason: row.reason, status: row.status, version: row.version,
      gross: row.gross.toFixed(2), deductions: row.deductions.toFixed(2), net: row.net.toFixed(2), inss: row.inss.toFixed(2), irrf: row.irrf.toFixed(2), fgts: row.fgts.toFixed(2),
      lines: row.lines, inputs: row.inputs, warnings: row.warnings, batchId: row.batchId, approvedAt: row.approvedAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString(),
    };
  }
  private readonly terminationInclude = { employee: { select: { employeeNo: true, fullName: true, hireDate: true, status: true } } } as const;

  async terminations(actor: ActorContext, query: TerminationListQuery) {
    this.tenantWide(actor, 'payroll.import');
    const { page, pageSize, skip } = pagination(query);
    const where: Prisma.PayrollTerminationWhereInput = { tenantId: actor.tenantId, ...(query.employeeId ? { employeeId: query.employeeId } : {}), ...(query.status ? { status: query.status } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.payrollTermination.findMany({ where, include: this.terminationInclude, orderBy: [{ lastDay: 'desc' }, { createdAt: 'desc' }], skip, take: pageSize }),
      this.prisma.payrollTermination.count({ where }),
    ]);
    return { items: rows.map(row => this.publicTermination(row)), page, pageSize, total };
  }

  /**
   * Calculates the termination settlement (TRCT) of one employee from the salary in force on the last day, the habitual
   * variable average of the last twelve approved payrolls, the vacation balance at the projected end of the notice, and
   * the 13th installments already paid. Approving it issues the TRCT as a payslip; the separation itself (status and
   * access) stays with the separation workflow.
   */
  async createTermination(actor: ActorContext, input: TerminationInput) {
    this.tenantWide(actor, 'payroll.import');
    validDay(input.lastDay, 'lastDay');
    if (!NOTICE_OPTIONS[input.type].includes(input.notice)) throw new BadRequestException(`Notice ${input.notice} does not apply to ${input.type}`);
    return this.prisma.$transaction(async tx => {
      const employee = await this.employee(tx, actor.tenantId, input.employeeId);
      if (['PRE_ONBOARDING', 'CANCELLED'].includes(employee.status)) throw new ConflictException('This employee has no employment to terminate');
      if (!employee.hireDate) throw new ConflictException('The employee has no admission date');
      const hireDate = dayOf(employee.hireDate);
      if (input.lastDay < hireDate) throw new BadRequestException('The last day is before the admission date');
      if (await tx.payrollTermination.findFirst({ where: { tenantId: actor.tenantId, employeeId: employee.id, status: { not: 'CANCELLED' } }, select: { id: true } })) throw new ConflictException('This employee already has a termination settlement; cancel it first');
      const dates = terminationDates(input.type, input.notice, hireDate, input.lastDay);
      const month = input.lastDay.slice(0, 7);
      const closed = await tx.payrollRun.findFirst({ where: { tenantId: actor.tenantId, kind: 'MONTHLY', status: 'APPROVED', period: { gte: month }, items: { some: { employeeId: employee.id } } }, select: { period: true } });
      if (closed) throw new ConflictException(`Payroll ${closed.period} already paid this employee; the salary balance would be paid twice`);
      const grants = await tx.vacationGrant.findMany({ where: { tenantId: actor.tenantId, employeeId: employee.id, status: { not: 'CANCELLED' } } });
      const later = grants.find(grant => dayOf(grant.endDate) > input.lastDay);
      if (later) throw new ConflictException(`A vacation from ${dayOf(later.startDate)} runs past the last day; ${later.status === 'CALCULATED' ? 'cancel it' : 'it is already approved, so move the last day after it'} first`);

      const salary = await tx.employeeCompensation.findFirst({ where: { tenantId: actor.tenantId, employeeId: employee.id, effectiveFrom: { lte: dateOnly(input.lastDay) } }, orderBy: { effectiveFrom: 'desc' } });
      if (!salary) throw new ConflictException('The employee has no salary in force on the last day');
      const profile = await tx.employeePayrollProfile.findFirst({ where: { tenantId: actor.tenantId, employeeId: employee.id } });
      const overrides = await tx.payrollTaxTable.findMany({ where: { tenantId: actor.tenantId, country: 'BR' } });
      const table = tablesFor(input.lastDay, overrides.map(row => ({ effectiveFrom: dayOf(row.effectiveFrom), tables: row.tables })));
      if (!table) throw new ConflictException('No statutory tables cover the last day');
      const from = dayOf(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 13, 1))).slice(0, 7);
      const pay = (await this.variablePay(actor.tenantId, from, month, employee.id)).get(employee.id);
      const variableAverage = pay && pay.months > 0 ? Math.round(pay.total / pay.months) : 0;

      // Vacation at the projected end: complete periods with days left are vested; the running one is proportional.
      const settledBefore = profile?.vacationSettledBefore ? dayOf(profile.vacationSettledBefore) : null;
      const periods = this.vacationBalance(hireDate, dates.projectedEnd, grants, settledBefore);
      const vestedVacations = periods.filter(row => row.complete && row.balance > 0).map(row => ({ start: row.start, days: row.balance, double: row.concessionEnd < input.lastDay }));
      const running = periods.find(row => !row.complete);
      const currentPeriod = running ? { start: running.start, absences: input.unjustifiedAbsences ?? running.absences ?? 0 } : null;

      // 13th per calendar year reached by the projected end: settled by an approved 2nd installment, or advanced by the 1st.
      const thirteenth: { year: number; settled: boolean; advancePaid: number }[] = [];
      for (let year = Number(input.lastDay.slice(0, 4)); year <= Number(dates.projectedEnd.slice(0, 4)); year++) {
        const items = await tx.payrollRunItem.findMany({ where: { tenantId: actor.tenantId, employeeId: employee.id, run: { status: 'APPROVED', kind: { in: ['THIRTEENTH_FIRST', 'THIRTEENTH_SECOND'] }, period: { startsWith: `${year}-` } } }, select: { gross: true, run: { select: { kind: true } } } });
        thirteenth.push({ year, settled: items.some(item => item.run.kind === 'THIRTEENTH_SECOND'), advancePaid: items.filter(item => item.run.kind === 'THIRTEENTH_FIRST').reduce((sum, item) => sum + toCents(item.gross), 0) });
      }
      const fgtsBalance = input.fgtsBalance ? toCents(input.fgtsBalance) : 0;
      const result = calculateBrTermination({
        type: input.type, notice: input.notice, hireDate, lastDay: input.lastDay,
        salary: { type: salary.salaryType, amount: toCents(salary.amount), monthlyHours: salary.monthlyHours }, variableAverage,
        vestedVacations, currentPeriod, thirteenth, fgtsBalance,
        profile: { irrfDependents: profile?.irrfDependents ?? 0, alimonyPercent: profile ? Number(profile.alimonyPercent) : 0 }, tables: table.tables,
      });
      const warnings = [...result.warnings];
      if (result.paymentDeadline < dayOf(new Date())) warnings.push('PAYMENT_DEADLINE_PASSED');
      if (employee.status === 'ACTIVE') warnings.push('SEPARATION_NOT_STARTED');
      if (input.type === 'FIM_CONTRATO' && serviceYears(hireDate, input.lastDay) >= 2) warnings.push('FIXED_TERM_OVER_TWO_YEARS');
      const row = await tx.payrollTermination.create({
        data: {
          tenantId: actor.tenantId, employeeId: employee.id, type: input.type, notice: input.notice, lastDay: dateOnly(input.lastDay), noticeDays: result.noticeDays, indemnifiedDays: result.indemnifiedDays,
          projectedEnd: dateOnly(result.projectedEnd), paymentDeadline: dateOnly(result.paymentDeadline), unjustifiedAbsences: currentPeriod?.absences ?? 0, fgtsBalance: money(fgtsBalance), fgtsFine: money(result.fgtsFine),
          reason: input.reason?.trim() || null, status: 'CALCULATED',
          gross: money(result.gross), deductions: money(result.deductions), net: money(result.net), inss: money(result.inss), irrf: money(result.irrf), fgts: money(result.fgts),
          lines: result.lines.map(line => ({ ...line, amount: money(line.amount) })) as unknown as Prisma.InputJsonValue,
          inputs: { salary: { type: salary.salaryType, amount: salary.amount.toFixed(2), monthlyHours: salary.monthlyHours, effectiveFrom: dayOf(salary.effectiveFrom) }, variableAverage: money(variableAverage), monthsAveraged: pay?.months ?? 0, serviceYears: serviceYears(hireDate, input.lastDay), saldoDays: result.saldoDays, vestedVacations, currentPeriod, vacationAvos: result.vacationAvos, thirteenth, thirteenthAvos: result.thirteenthAvos, fgtsFinePercent: result.fgtsFinePercent, tables: table.effectiveFrom, inssOnIndemnifiedNotice: table.tables.inssOnIndemnifiedNotice ?? false, irrfBase: money(result.irrfBase), fgtsBase: money(result.fgtsBase), inssBase: money(result.inssBase) } as unknown as Prisma.InputJsonValue,
          warnings, createdByUserId: actor.userId,
        },
        include: this.terminationInclude,
      });
      await this.audit(tx, actor, 'payroll.termination.create', 'payroll_termination', row.id, { employeeId: employee.id, type: input.type, notice: input.notice, lastDay: input.lastDay });
      return this.publicTermination(row);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  /** Approval issues the TRCT as a payslip batch for publication; the monthly payroll then leaves the employee out. */
  async approveTermination(actor: ActorContext, id: string, input: PayrollRunVersionInput) {
    this.tenantWide(actor, 'payroll.publish');
    return this.prisma.$transaction(async tx => {
      const row = await tx.payrollTermination.findFirst({ where: { tenantId: actor.tenantId, id }, include: this.terminationInclude });
      if (!row) throw new NotFoundException('Termination not found');
      if (row.status !== 'CALCULATED' || row.version !== input.expectedVersion) throw new ConflictException('Termination status or version changed; refresh and retry');
      if (row.net.isNegative()) throw new ConflictException('Net pay is negative; review the deductions');
      const lastDay = dayOf(row.lastDay);
      const closed = await tx.payrollRun.findFirst({ where: { tenantId: actor.tenantId, kind: 'MONTHLY', status: 'APPROVED', period: { gte: lastDay.slice(0, 7) }, items: { some: { employeeId: row.employeeId } } }, select: { period: true } });
      if (closed) throw new ConflictException(`Payroll ${closed.period} already paid this employee; cancel this settlement and recalculate`);
      const at = new Date();
      const batch = await tx.payrollBatch.create({ data: { tenantId: actor.tenantId, period: `RESCISAO ${lastDay} ${row.employee.employeeNo}`, currency: 'BRL', status: 'IMPORTED', uploadedByUserId: actor.userId, sourceFileKey: `termination:${id}` }, select: { id: true } });
      const lines = (row.lines as unknown as (Omit<PayLine, 'amount'> & { amount: string })[]).map((line, sortOrder): Prisma.PayslipLineUncheckedCreateWithoutPayslipInput => ({
        itemName: `${LINE_LABELS[line.code] ?? line.code}${line.reference ? ` (${line.reference})` : ''}${line.kind === 'INFO' ? ' — informativo' : ''}`,
        amount: new Prisma.Decimal(line.kind === 'DEDUCTION' ? `-${line.amount}` : line.amount), sortOrder, createdAt: at,
      }));
      await tx.payslip.create({ data: { tenantId: actor.tenantId, batchId: batch.id, employeeId: row.employeeId, netAmount: row.net, currency: 'BRL', createdAt: at, snapshotTakenAt: at, employeeNoSnapshot: row.employee.employeeNo, fullNameSnapshot: row.employee.fullName, lines: { create: lines } } });
      const claimed = await tx.payrollTermination.updateMany({ where: { id, version: input.expectedVersion, status: 'CALCULATED' }, data: { status: 'APPROVED', version: { increment: 1 }, batchId: batch.id, approvedAt: at, approvedByUserId: actor.userId } });
      if (!claimed.count) throw new ConflictException('Termination changed concurrently; refresh and retry');
      await this.audit(tx, actor, 'payroll.termination.approve', 'payroll_termination', id, { employeeId: row.employeeId, lastDay, net: row.net.toFixed(2), batchId: batch.id });
      return this.publicTermination(await tx.payrollTermination.findUniqueOrThrow({ where: { id }, include: this.terminationInclude }));
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async cancelTermination(actor: ActorContext, id: string, input: PayrollRunVersionInput) {
    this.tenantWide(actor, 'payroll.import');
    return this.prisma.$transaction(async tx => {
      const claimed = await tx.payrollTermination.updateMany({ where: { tenantId: actor.tenantId, id, version: input.expectedVersion, status: 'CALCULATED' }, data: { status: 'CANCELLED', version: { increment: 1 } } });
      if (!claimed.count) throw new ConflictException('Only a calculated settlement at the expected version can be cancelled');
      await this.audit(tx, actor, 'payroll.termination.cancel', 'payroll_termination', id, {});
      return this.publicTermination(await tx.payrollTermination.findUniqueOrThrow({ where: { id }, include: this.terminationInclude }));
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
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

