import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { EmployeeScopeService } from '../platform/employee-scope.service';
import { pagination, publicEmployee } from '../platform/list-query';
import { PrismaService } from '../prisma.service';
import { BankAdjustInput, BankSettleInput, OvertimeDecisionInput, OvertimeQuery } from './time-clock.dto';
import { dateOnly, dayString, range, validDay } from './time-common';
import { balanceOf, BankDayInput, bankRulesFrom, LedgerEntry, OvertimeTreatmentKind, parseBankMode, PeriodBankPlan, planPeriodBank, replayLedger, TimeBankMode } from './time-bank';
import { localDate, normalizeRuleParams, parseClock, RuleParams, scheduledMinutes } from './time-engine';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
type PeriodRef = { id: string; startDate: Date; endDate: Date };
const employeeSelect = { id: true, employeeNo: true, fullName: true } as const;
const CHUNK = 500;
const OVERTIME_SCAN_LIMIT = 20_000;

export const periodDaySelect = { employeeId: true, workDate: true, dayType: true, status: true, overtimeMinutes: true, restDayWorkMinutes: true, lateMinutes: true, earlyLeaveMinutes: true, absenceMinutes: true } as const;
export type PeriodDayRow = Prisma.AttendanceDayGetPayload<{ select: typeof periodDaySelect }>;

/** CCT pay premiums (percent) in force at the period end, for payroll. */
export interface PayPremiums { overtime: number; overtimeTier2: number; overtimeTier2AfterMinutes: number; restDay: number; night: number }
export interface EmployeePeriodBank extends PeriodBankPlan { mode: TimeBankMode; unauthorizedOvertimeDays: number; ruleSetCode: string; premiums: PayPremiums }
export function premiumsFrom(params: RuleParams): PayPremiums {
  return { overtime: params.overtimePremiumPercent, overtimeTier2: params.overtimeTier2PremiumPercent, overtimeTier2AfterMinutes: params.overtimeTier2AfterMinutes, restDay: params.restDayPremiumPercent, night: params.nightPremiumPercent };
}

const toLedger = (row: { workDate: Date; kind: LedgerEntry['kind']; minutes: number; expiresOn: Date | null }): LedgerEntry => ({ workDate: dayString(row.workDate), kind: row.kind, minutes: row.minutes, expiresOn: row.expiresOn ? dayString(row.expiresOn) : null });

/**
 * Overtime treatment (pay vs bank) and the banco de horas ledger. Ledger rows for a period are written when the
 * period closes and removed when it reopens, so the bank always matches the locked attendance days.
 */
@Injectable()
export class TimeBankService {
  constructor(private readonly prisma: PrismaService, private readonly scopes: EmployeeScopeService) {}

  private audit(tx: Tx, actor: ActorContext, action: string, resourceId: string, summary: unknown) {
    return tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action, resourceType: 'time_bank', resourceId, summary: JSON.stringify(summary) } });
  }
  private async tenantZone(db: Db, tenantId: string): Promise<string> {
    const tenant = await db.tenant.findUnique({ where: { id: tenantId }, select: { businessTimeZone: true } });
    if (!tenant) throw new NotFoundException('Tenant not found');
    return tenant.businessTimeZone;
  }
  private async scopedEmployee(db: Db, actor: ActorContext, permission: string, employeeId: string) {
    const scope = await this.scopes.where(actor, permission, db);
    const employee = await db.employee.findFirst({ where: { AND: [scope, { tenantId: actor.tenantId, id: employeeId }] }, select: { ...employeeSelect, timeProfile: { select: { timeBankMode: true, timeBankAgreementRef: true } } } });
    if (!employee) throw new NotFoundException('Employee not found in your data scope');
    return employee;
  }
  private async lockedDays(db: Db, tenantId: string, days: string[]): Promise<Set<string>> {
    if (!days.length) return new Set();
    const sorted = [...days].sort();
    const periods = await db.attendancePeriod.findMany({ where: { tenantId, status: { in: ['CLOSED', 'EXPORTED'] }, startDate: { lte: dateOnly(sorted[sorted.length - 1]) }, endDate: { gte: dateOnly(sorted[0]) } }, select: { startDate: true, endDate: true } });
    return new Set(days.filter(day => periods.some(period => dayString(period.startDate) <= day && dayString(period.endDate) >= day)));
  }

  // ---------- overtime decisions ----------
  async overtime(actor: ActorContext, query: OvertimeQuery) {
    const zone = await this.tenantZone(this.prisma, actor.tenantId), window = range(query.from, query.to, zone, 62);
    const { page, pageSize, skip } = pagination({ page: query.page, pageSize: query.pageSize ?? '100' });
    const scope = await this.scopes.where(actor, 'attendance.approve_overtime');
    const days = await this.prisma.attendanceDay.findMany({
      where: { tenantId: actor.tenantId, workDate: { gte: dateOnly(window.from), lte: dateOnly(window.to) }, OR: [{ overtimeMinutes: { gt: 0 } }, { restDayWorkMinutes: { gt: 0 } }], employee: { AND: [scope, ...(query.employeeId ? [{ id: query.employeeId }] : [])] } },
      select: { employeeId: true, workDate: true, dayType: true, status: true, overtimeMinutes: true, restDayWorkMinutes: true, workedMinutes: true, locked: true, violations: true, employee: { select: { ...employeeSelect, timeProfile: { select: { timeBankMode: true } } } } },
      orderBy: [{ workDate: 'desc' }, { employeeId: 'asc' }], take: OVERTIME_SCAN_LIMIT + 1,
    });
    const truncated = days.length > OVERTIME_SCAN_LIMIT;
    const scanned = days.slice(0, OVERTIME_SCAN_LIMIT);
    const decisions = await this.prisma.overtimeDecision.findMany({ where: { tenantId: actor.tenantId, workDate: { gte: dateOnly(window.from), lte: dateOnly(window.to) }, employeeId: { in: [...new Set(scanned.map(day => day.employeeId))] } }, select: { employeeId: true, workDate: true, treatment: true, authorized: true, note: true, decidedAt: true, version: true } });
    const decisionBy = new Map(decisions.map(row => [`${row.employeeId}|${dayString(row.workDate)}`, row]));
    const state = query.state ?? 'PENDING';
    const rows = scanned.map(day => {
      const decision = decisionBy.get(`${day.employeeId}|${dayString(day.workDate)}`) ?? null;
      const mode = parseBankMode(day.employee.timeProfile?.timeBankMode);
      return { employee: publicEmployee(day.employee), workDate: dayString(day.workDate), dayType: day.dayType, status: day.status, overtimeMinutes: day.overtimeMinutes, restDayWorkMinutes: day.restDayWorkMinutes, workedMinutes: day.workedMinutes, locked: day.locked, excessOvertime: (day.violations as { code?: string }[]).some(item => item?.code === 'EXCESS_OVERTIME'), timeBankMode: mode, defaultTreatment: mode === 'NONE' ? 'PAY' : 'BANK', decision: decision ? { treatment: decision.treatment, authorized: decision.authorized, note: decision.note, decidedAt: decision.decidedAt.toISOString(), version: decision.version } : null };
    }).filter(row => state === 'ALL' || (state === 'PENDING' ? !row.decision && !row.locked : !!row.decision));
    return { items: rows.slice(skip, skip + pageSize), page, pageSize, total: rows.length, truncated };
  }

  async decide(actor: ActorContext, input: OvertimeDecisionInput) {
    const keys = new Set<string>();
    for (const item of input.items) {
      validDay(item.workDate, 'workDate');
      const key = `${item.employeeId}|${item.workDate}`;
      if (keys.has(key)) throw new BadRequestException(`Duplicate decision ${key}`);
      keys.add(key);
    }
    return this.prisma.$transaction(async tx => {
      const scope = await this.scopes.where(actor, 'attendance.approve_overtime', tx);
      const ids = [...new Set(input.items.map(item => item.employeeId))];
      const employees = await tx.employee.findMany({ where: { AND: [scope, { tenantId: actor.tenantId, id: { in: ids } }] }, select: { id: true, employeeNo: true, timeProfile: { select: { timeBankMode: true } } } });
      if (employees.length !== ids.length) throw new ForbiddenException('Some employees are outside your data scope');
      const byId = new Map(employees.map(employee => [employee.id, employee]));
      const locked = await this.lockedDays(tx, actor.tenantId, input.items.map(item => item.workDate));
      for (const item of input.items) {
        const employee = byId.get(item.employeeId)!;
        if (locked.has(item.workDate)) throw new ConflictException(`${item.workDate} is in a closed period`);
        if (item.treatment === 'BANK' && parseBankMode(employee.timeProfile?.timeBankMode) === 'NONE') throw new BadRequestException(`${employee.employeeNo} has no time bank agreement; overtime must be paid`);
        const data = { treatment: item.treatment, authorized: item.authorized ?? true, note: item.note?.trim() || null, decidedByUserId: actor.userId, decidedAt: new Date() };
        await tx.overtimeDecision.upsert({ where: { tenantId_employeeId_workDate: { tenantId: actor.tenantId, employeeId: item.employeeId, workDate: dateOnly(item.workDate) } }, create: { tenantId: actor.tenantId, employeeId: item.employeeId, workDate: dateOnly(item.workDate), ...data }, update: { ...data, version: { increment: 1 } } });
      }
      await this.audit(tx, actor, 'time.overtime.decide', actor.tenantId, { count: input.items.length, bank: input.items.filter(item => item.treatment === 'BANK').length, unauthorized: input.items.filter(item => item.authorized === false).length });
      return { saved: input.items.length };
    }, { timeout: 60_000 });
  }

  // ---------- balances ----------
  private async statement(db: Db, tenantId: string, employeeId: string, today: string) {
    const rows = await db.timeBankEntry.findMany({ where: { tenantId, employeeId }, orderBy: [{ workDate: 'asc' }, { createdAt: 'asc' }] });
    const state = replayLedger(rows.map(toLedger));
    const soon = dayString(new Date(dateOnly(today).getTime() + 30 * 86_400_000));
    return {
      balanceMinutes: balanceOf(state), deficitMinutes: state.deficit, lots: state.lots,
      expiringWithin30DaysMinutes: state.lots.filter(lot => lot.expiresOn <= soon).reduce((sum, lot) => sum + lot.remaining, 0),
      entries: rows.slice(-200).reverse().map(row => ({ id: row.id, workDate: dayString(row.workDate), kind: row.kind, minutes: row.minutes, expiresOn: row.expiresOn ? dayString(row.expiresOn) : null, periodId: row.periodId, reason: row.reason, createdAt: row.createdAt.toISOString() })),
    };
  }
  async balance(actor: ActorContext, employeeId: string) {
    const employee = await this.scopedEmployee(this.prisma, actor, 'attendance.read', employeeId);
    const today = localDate(new Date(), await this.tenantZone(this.prisma, actor.tenantId));
    return { employee: publicEmployee(employee), timeBankMode: parseBankMode(employee.timeProfile?.timeBankMode), agreementRef: employee.timeProfile?.timeBankAgreementRef ?? null, ...await this.statement(this.prisma, actor.tenantId, employeeId, today) };
  }
  async myBalance(actor: ActorContext) {
    if (!actor.employeeId) return { linked: false, timeBankMode: 'NONE' as TimeBankMode, balanceMinutes: 0, deficitMinutes: 0, lots: [], expiringWithin30DaysMinutes: 0, entries: [] };
    const profile = await this.prisma.employeeTimeProfile.findFirst({ where: { tenantId: actor.tenantId, employeeId: actor.employeeId }, select: { timeBankMode: true } });
    const today = localDate(new Date(), await this.tenantZone(this.prisma, actor.tenantId));
    return { linked: true, timeBankMode: parseBankMode(profile?.timeBankMode), ...await this.statement(this.prisma, actor.tenantId, actor.employeeId, today) };
  }

  /** Manual movement, e.g. the opening balance migrated from the previous system. */
  async adjust(actor: ActorContext, input: BankAdjustInput) {
    if (input.minutes === 0) throw new BadRequestException('minutes must not be zero');
    if (input.minutes > 0 && !input.expiresOn) throw new BadRequestException('A credit needs expiresOn');
    if (input.minutes < 0 && input.expiresOn) throw new BadRequestException('Only credits carry expiresOn');
    return this.prisma.$transaction(async tx => {
      const employee = await this.scopedEmployee(tx, actor, 'attendance.approve_overtime', input.employeeId);
      if (parseBankMode(employee.timeProfile?.timeBankMode) === 'NONE') throw new BadRequestException('Employee has no time bank agreement');
      const today = localDate(new Date(), await this.tenantZone(tx, actor.tenantId));
      if (input.expiresOn && validDay(input.expiresOn, 'expiresOn') < today) throw new BadRequestException('expiresOn must not be in the past');
      const row = await tx.timeBankEntry.create({ data: { tenantId: actor.tenantId, employeeId: input.employeeId, workDate: dateOnly(today), kind: 'ADJUST', minutes: input.minutes, expiresOn: input.expiresOn ? dateOnly(input.expiresOn) : null, reason: input.reason.trim(), createdByUserId: actor.userId } });
      await this.audit(tx, actor, 'time.bank.adjust', row.id, { employeeId: input.employeeId, minutes: input.minutes, expiresOn: input.expiresOn ?? null, reason: input.reason.trim() });
      return { id: row.id, ...await this.statement(tx, actor.tenantId, input.employeeId, today) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  /** Termination or agreement end (art. 59 §3): the whole positive balance is paid as overtime. */
  async settle(actor: ActorContext, input: BankSettleInput) {
    return this.prisma.$transaction(async tx => {
      await this.scopedEmployee(tx, actor, 'attendance.approve_overtime', input.employeeId);
      const today = localDate(new Date(), await this.tenantZone(tx, actor.tenantId));
      const rows = await tx.timeBankEntry.findMany({ where: { tenantId: actor.tenantId, employeeId: input.employeeId } });
      const state = replayLedger(rows.map(toLedger));
      const positive = state.lots.reduce((sum, lot) => sum + lot.remaining, 0);
      if (positive > 0) {
        const row = await tx.timeBankEntry.create({ data: { tenantId: actor.tenantId, employeeId: input.employeeId, workDate: dateOnly(today), kind: 'PAYOUT', minutes: -positive, reason: input.reason.trim(), createdByUserId: actor.userId } });
        await this.audit(tx, actor, 'time.bank.settle', row.id, { employeeId: input.employeeId, paidMinutes: positive, deficitMinutes: state.deficit, reason: input.reason.trim() });
      }
      // A negative balance is reported, never deducted automatically: whether it may be discounted depends on the agreement.
      return { paidMinutes: positive, deficitMinutes: state.deficit, settledOn: today };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  // ---------- period integration ----------
  /**
   * Plans the bank for every employee in `employeeIds` (all bank members when omitted). Ledger rows generated by
   * this period are left out of the starting point so the plan is the same before and after closing.
   */
  async planPeriod(db: Db, tenantId: string, period: PeriodRef, employeeIds?: string[], preloadedDays?: PeriodDayRow[]): Promise<Map<string, EmployeePeriodBank>> {
    const result = new Map<string, EmployeePeriodBank>();
    const end = dayString(period.endDate);
    const ids = employeeIds ?? (await db.employeeTimeProfile.findMany({ where: { tenantId, timeBankMode: { not: 'NONE' } }, select: { employeeId: true } })).map(row => row.employeeId);
    if (!ids.length) return result;
    const [tenantZone, ruleSets, shifts] = await Promise.all([
      this.tenantZone(db, tenantId),
      db.attendanceRuleSet.findMany({ where: { tenantId, effectiveFrom: { lte: period.endDate } }, orderBy: { effectiveFrom: 'desc' } }),
      db.shiftDefinition.findMany({ where: { tenantId }, select: { id: true, startTime: true, endTime: true, breakMinutes: true } }),
    ]);
    const shiftById = new Map(shifts.map(shift => [shift.id, { startMinute: parseClock(shift.startTime), endMinute: parseClock(shift.endTime), breakMinutes: shift.breakMinutes }]));
    const rulesFor = (code: string): RuleParams => { try { return normalizeRuleParams(ruleSets.find(set => set.code === code)?.params ?? {}); } catch { return normalizeRuleParams({}); } };
    const group = <T extends { employeeId: string }>(rows: T[]): Map<string, T[]> => { const map = new Map<string, T[]>(); for (const row of rows) { const list = map.get(row.employeeId); if (list) list.push(row); else map.set(row.employeeId, [row]); } return map; };
    const preloaded = preloadedDays ? group(preloadedDays) : null;
    for (let index = 0; index < ids.length; index += CHUNK) {
      const chunk = ids.slice(index, index + CHUNK);
      const profiles = await db.employeeTimeProfile.findMany({ where: { tenantId, employeeId: { in: chunk } }, select: { employeeId: true, timeBankMode: true, ruleSetCode: true, defaultShiftId: true, site: { select: { timeZone: true } }, timeClock: { select: { timeZone: true } } } });
      // Decisions and the ledger only matter to bank members; everyone else is paid every overtime minute.
      const members = profiles.filter(row => parseBankMode(row.timeBankMode) !== 'NONE').map(row => row.employeeId);
      const [days, decisions, entries] = await Promise.all([
        preloaded ? Promise.resolve(chunk.flatMap(id => preloaded.get(id) ?? [])) : db.attendanceDay.findMany({ where: { tenantId, employeeId: { in: chunk }, workDate: { gte: period.startDate, lte: period.endDate } }, select: periodDaySelect }),
        members.length ? db.overtimeDecision.findMany({ where: { tenantId, employeeId: { in: members }, workDate: { gte: period.startDate, lte: period.endDate } }, select: { employeeId: true, workDate: true, treatment: true, authorized: true } }) : Promise.resolve([]),
        members.length ? db.timeBankEntry.findMany({ where: { tenantId, employeeId: { in: members }, workDate: { lte: period.endDate }, OR: [{ periodId: null }, { periodId: { not: period.id } }] }, select: { employeeId: true, workDate: true, kind: true, minutes: true, expiresOn: true } }) : Promise.resolve([]),
      ]);
      const profileBy = new Map(profiles.map(row => [row.employeeId, row]));
      const daysBy = group(days), decisionsBy = group(decisions), entriesBy = group(entries);
      for (const employeeId of chunk) {
        const profile = profileBy.get(employeeId);
        const mode = parseBankMode(profile?.timeBankMode);
        const ruleSetCode = profile?.ruleSetCode ?? 'BR-CLT';
        const params = rulesFor(ruleSetCode);
        const zone = profile?.site?.timeZone ?? profile?.timeClock?.timeZone ?? tenantZone;
        const shift = profile?.defaultShiftId ? shiftById.get(profile.defaultShiftId) ?? null : null;
        const own = decisionsBy.get(employeeId) ?? [];
        const bankDays: BankDayInput[] = (daysBy.get(employeeId) ?? []).map(day => {
          const workDate = dayString(day.workDate);
          return { workDate, dayType: day.dayType, status: day.status, overtimeMinutes: day.overtimeMinutes, restDayWorkMinutes: day.restDayWorkMinutes, lateMinutes: day.lateMinutes, earlyLeaveMinutes: day.earlyLeaveMinutes, absenceMinutes: day.absenceMinutes, compensationMinutes: shift ? scheduledMinutes({ workDate, dayType: 'WORK', shift }, zone, params) : 0 };
        });
        const treatments = new Map<string, OvertimeTreatmentKind>(own.map(row => [dayString(row.workDate), row.treatment]));
        const plan = planPeriodBank({ mode, rules: bankRulesFrom(params), days: bankDays, treatments, prior: (entriesBy.get(employeeId) ?? []).map(toLedger), periodEnd: end, tier2AfterMinutes: params.overtimeTier2AfterMinutes });
        result.set(employeeId, { ...plan, mode, unauthorizedOvertimeDays: own.filter(row => !row.authorized).length, ruleSetCode, premiums: premiumsFrom(params) });
      }
    }
    return result;
  }

  /** Writes the period's ledger rows; called inside the closing transaction after the days are locked. */
  async onPeriodClosed(tx: Tx, actor: ActorContext, period: PeriodRef): Promise<{ employees: number; entries: number }> {
    await tx.timeBankEntry.deleteMany({ where: { tenantId: actor.tenantId, periodId: period.id } });
    const plans = await this.planPeriod(tx, actor.tenantId, period);
    const data: Prisma.TimeBankEntryCreateManyInput[] = [];
    for (const [employeeId, plan] of plans) for (const entry of plan.entries) data.push({ tenantId: actor.tenantId, employeeId, workDate: dateOnly(entry.workDate), kind: entry.kind, minutes: entry.minutes, expiresOn: entry.expiresOn ? dateOnly(entry.expiresOn) : null, periodId: period.id, createdByUserId: actor.userId });
    for (let index = 0; index < data.length; index += 5000) await tx.timeBankEntry.createMany({ data: data.slice(index, index + 5000) });
    return { employees: plans.size, entries: data.length };
  }
  async onPeriodReopened(tx: Tx, tenantId: string, periodId: string): Promise<number> {
    return (await tx.timeBankEntry.deleteMany({ where: { tenantId, periodId } })).count;
  }
}
