import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from '../platform/authorization-policy';
import { EmployeeScopeService } from '../platform/employee-scope.service';
import { pagination, publicEmployee } from '../platform/list-query';
import { PrismaService } from '../prisma.service';
import { buildRepPAfd } from './afd';
import { insertAdjustment, notifyTimesheet, periodLocked, repPFor } from './attendance-effects';
import { validateBusinessTimeZone } from './attendance-time';
import { employeePlaces, holidayDaysAt, holidaysFor, placeKey, placeOfSite } from './holiday-place';
import { dateOnly, dayMs, dayString, range, validDay } from './time-common';
import { premiumsFrom, TimeBankService } from './time-bank.service';
import { isValidCnpj, isValidCpf, normalizeDocument } from './br-documents';
import { balanceOf, parseBankMode, replayLedger } from './time-bank';
import { addDays, assignMarksToDays, computeDay, DayPlan, DayResult, evaluateFence, localDate, normalizeRuleParams, parseClock, RosterKind, RuleParams, RuleParamsError, scheduledInterval, summarizePeriod, weekday, weeklyViolations, zonedInstant } from './time-engine';
import { AfdQuery, ClockImportInput, ComputeInput, ProfileAssignInput, DateRangeQuery, HolidayInput, HolidaySeedInput, MarkAdjustInput, MarkDisregardInput, PeriodInput, PeriodTransitionInput, ProfileListQuery, RosterGenerateInput, RosterQuery, RosterUpsertInput, RuleSetInput, ShiftInput, SiteInput, TimeClockInput, TimeMarkInput, TimeProfileInput } from './time-clock.dto';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
type RuleRow = { code: string; effectiveFrom: Date; params: Prisma.JsonValue };
const employeeSelect = { id: true, employeeNo: true, fullName: true } as const;
export const markSelect = { id: true, employeeId: true, timeClockId: true, nsr: true, document: true, markedAt: true, recordedAt: true, timeZone: true, source: true, online: true, latitude: true, longitude: true, accuracyMeters: true, siteId: true, distanceMeters: true, withinFence: true, warnings: true, hash: true, status: true, reason: true, disregardReason: true, disregardedAt: true, employee: { select: employeeSelect } } as const;
export type MarkRow = Prisma.TimeMarkGetPayload<{ select: typeof markSelect }>;
const COMPUTE_CHUNK = 200;
const COMPUTE_WORKERS = 4;
const MAX_COMPUTE_DAYS = 62;
const OFFLINE_MAX_AGE_MS = 7 * dayMs;
const FUTURE_SKEW_MS = 2 * 60_000;
const ACTIVE = ['ACTIVE', 'PENDING_EXIT'] as const;

const num = (value: Prisma.Decimal | null): number | null => value === null ? null : Number(value);
const maskDocument = (value: string | null | undefined): string | null => value ? `***.${value.slice(3, 6)}.${value.slice(6, 9)}-**` : null;
const p2002 = (error: unknown): boolean => (error as { code?: string }).code === 'P2002';

/** A time profile as managers see it: CPF and PIS masked. */
function publicProfile<T extends { documentNumber: string | null; pisNumber: string | null }>(row: T) {
  return { ...row, documentNumber: maskDocument(row.documentNumber), hasDocument: !!row.documentNumber, pisNumber: maskDocument(row.pisNumber), hasPis: !!row.pisNumber };
}

export function publicMark(row: MarkRow) {
  return { id: row.id, nsr: row.nsr, timeClockId: row.timeClockId, document: maskDocument(row.document), markedAt: row.markedAt.toISOString(), recordedAt: row.recordedAt.toISOString(), timeZone: row.timeZone, source: row.source, online: row.online, latitude: num(row.latitude), longitude: num(row.longitude), accuracyMeters: row.accuracyMeters, siteId: row.siteId, distanceMeters: row.distanceMeters, withinFence: row.withinFence, warnings: row.warnings, hash: row.hash, status: row.status, reason: row.reason, disregardReason: row.disregardReason, disregardedAt: row.disregardedAt?.toISOString() ?? null, employee: row.employee ? publicEmployee(row.employee) : null };
}

/** Easter Sunday (anonymous Gregorian algorithm). */
export function easterSunday(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), dayOfMonth = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(dayOfMonth).padStart(2, '0')}`;
}

/** Brazilian national holidays; Carnaval and Corpus Christi are "ponto facultativo" (optional). */
export function brazilNationalHolidays(year: number): { date: string; name: string; optional: boolean }[] {
  const easter = easterSunday(year), fixed = (md: string) => `${year}-${md}`;
  return [
    { date: fixed('01-01'), name: 'Confraternização Universal', optional: false },
    { date: addDays(easter, -48), name: 'Carnaval (segunda-feira)', optional: true },
    { date: addDays(easter, -47), name: 'Carnaval (terça-feira)', optional: true },
    { date: addDays(easter, -2), name: 'Sexta-feira Santa', optional: false },
    { date: fixed('04-21'), name: 'Tiradentes', optional: false },
    { date: fixed('05-01'), name: 'Dia do Trabalho', optional: false },
    { date: addDays(easter, 60), name: 'Corpus Christi', optional: true },
    { date: fixed('09-07'), name: 'Independência do Brasil', optional: false },
    { date: fixed('10-12'), name: 'Nossa Senhora Aparecida', optional: false },
    { date: fixed('11-02'), name: 'Finados', optional: false },
    { date: fixed('11-15'), name: 'Proclamação da República', optional: false },
    ...(year >= 2024 ? [{ date: fixed('11-20'), name: 'Dia Nacional de Zumbi e da Consciência Negra', optional: false }] : []),
    { date: fixed('12-25'), name: 'Natal', optional: false },
  ].sort((x, y) => x.date.localeCompare(y.date));
}

/**
 * Fixed-date state holidays (Lei 9.093/1995 art. 1º II: the state's data magna, plus those its laws declare), as MM-DD.
 * States absent from the map (GO, ES, MG, MT, PR, SC) have no fixed-date state holiday. Seeded rows stay editable:
 * a state law can change and the company's CCT can add days.
 */
export const BR_STATE_HOLIDAYS: Record<string, [string, string][]> = {
  AC: [['06-15', 'Aniversário do Acre'], ['09-05', 'Dia da Amazônia'], ['11-17', 'Tratado de Petrópolis']],
  AL: [['06-24', 'São João'], ['06-29', 'São Pedro'], ['09-16', 'Emancipação Política de Alagoas']],
  AM: [['09-05', 'Elevação do Amazonas à categoria de Província']],
  AP: [['03-19', 'Dia de São José'], ['09-13', 'Criação do Território Federal do Amapá']],
  BA: [['07-02', 'Independência da Bahia']],
  CE: [['03-19', 'Dia de São José'], ['03-25', 'Data Magna do Ceará']],
  DF: [['11-30', 'Dia do Evangélico']],
  MA: [['07-28', 'Adesão do Maranhão à Independência']],
  MS: [['10-11', 'Criação do Estado de Mato Grosso do Sul']],
  PA: [['08-15', 'Adesão do Pará à Independência']],
  PB: [['08-05', 'Fundação do Estado da Paraíba']],
  PE: [['03-06', 'Data Magna de Pernambuco (Revolução de 1817)']],
  PI: [['10-19', 'Dia do Piauí']],
  RJ: [['04-23', 'Dia de São Jorge']],
  RN: [['10-03', 'Mártires de Cunhaú e Uruaçu']],
  RO: [['01-04', 'Criação do Estado de Rondônia'], ['06-18', 'Dia do Evangélico']],
  RR: [['10-05', 'Criação do Estado de Roraima']],
  RS: [['09-20', 'Revolução Farroupilha']],
  SE: [['07-08', 'Emancipação Política de Sergipe']],
  SP: [['07-09', 'Revolução Constitucionalista de 1932']],
  TO: [['03-18', 'Autonomia do Tocantins'], ['09-08', 'Nossa Senhora da Natividade'], ['10-05', 'Criação do Estado do Tocantins']],
};
export const BR_STATES = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'];

/** Default plan for a date when no roster row exists. */
export function patternDay(pattern: string, day: string, isHoliday: boolean): RosterKind | null {
  if (pattern === 'ROSTER' || pattern === '12x36') return null;
  const dow = weekday(day);
  if (dow === 0) return 'DSR';
  if (pattern === '5x2' && dow === 6) return 'REST';
  return isHoliday ? 'HOLIDAY' : 'WORK';
}

/** Normalized employer CNPJ (numeric or alphanumeric) or CPF; rejects numbers whose check digits fail. */
export function employerDocument(value: string | null | undefined): string | null {
  if (value === undefined || value === null || !value.trim()) return null;
  const normalized = normalizeDocument(value);
  if (normalized.length === 14 ? !isValidCnpj(normalized) : !isValidCpf(normalized)) throw new BadRequestException(`Invalid employer CNPJ/CPF ${value}`);
  return normalized;
}

/** Clock fields shared by the form and the bulk import: REP-C devices need their serial number, REP-P never has one. */
function clockData(input: { code: string; name: string; timeZone?: string; kind?: string; serialNumber?: string; employerDocument?: string; employerName?: string; inpiRegistration?: string; active?: boolean }) {
  const kind = input.kind ?? 'REP_P', serialNumber = input.serialNumber?.trim() || null;
  if (kind === 'REP_C' && !serialNumber) throw new BadRequestException('A REP-C device needs its serial number (número de fabricação)');
  if (kind === 'REP_P' && serialNumber) throw new BadRequestException('Only REP-C devices have a serial number');
  return { code: input.code.trim(), name: input.name.trim(), kind, serialNumber, timeZone: validateBusinessTimeZone(input.timeZone ?? 'America/Sao_Paulo'), employerDocument: employerDocument(input.employerDocument), employerName: input.employerName?.trim() || null, inpiRegistration: input.inpiRegistration?.trim() || null, active: input.active ?? true };
}

@Injectable()
export class TimeClockService {
  private readonly logger = new Logger(TimeClockService.name);
  constructor(private readonly prisma: PrismaService, private readonly scopes: EmployeeScopeService, private readonly bank: TimeBankService) {}

  private audit(tx: Tx, actor: ActorContext, action: string, resourceType: string, resourceId: string, summary: unknown) {
    return tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action, resourceType, resourceId, summary: JSON.stringify(summary) } });
  }
  /** Tenant-level configuration needs a tenant-wide attendance.manage grant, not a branch-scoped one. */
  private tenantWide(actor: ActorContext): void {
    if (!rolesForPermission(actor.roles, 'attendance.manage').some(role => role.dataScope === 'TENANT')) throw new ForbiddenException('Tenant-wide attendance.manage is required');
  }
  async tenantZone(db: Db, tenantId: string): Promise<string> {
    const tenant = await db.tenant.findUnique({ where: { id: tenantId }, select: { businessTimeZone: true } });
    if (!tenant) throw new NotFoundException('Tenant not found');
    return tenant.businessTimeZone;
  }
  /** The employee's working time zone: their site, else their clock, else the tenant default. */
  private async employeeZone(db: Db, tenantId: string, employeeId: string): Promise<string> {
    const profile = await db.employeeTimeProfile.findFirst({ where: { tenantId, employeeId }, select: { site: { select: { timeZone: true } }, timeClock: { select: { timeZone: true } } } });
    return profile?.site?.timeZone ?? profile?.timeClock?.timeZone ?? await this.tenantZone(db, tenantId);
  }
  /** Ensures the employee is inside the actor's data scope for `permission`. */
  private async scopedEmployee(db: Db, actor: ActorContext, permission: string, employeeId: string) {
    const scope = await this.scopes.where(actor, permission, db);
    const employee = await db.employee.findFirst({ where: { AND: [scope, { tenantId: actor.tenantId, id: employeeId }] }, select: employeeSelect });
    if (!employee) throw new NotFoundException('Employee not found in your data scope');
    return employee;
  }

  /**
   * Appends one original mark to our REP-P log. NSR and hash chain advance under the clock row lock, so marks
   * from the same clock are strictly ordered. Location problems are warnings, never refusals: Portaria 671
   * forbids restricting when or where an employee may mark.
   */
  private async appendMark(tx: Tx, actor: ActorContext, employeeId: string, input: { markedAt: Date; source: 'MOBILE' | 'WEB'; online: boolean; latitude: number | null; longitude: number | null; accuracyMeters: number | null; deviceId: string | null; idempotencyKey: string; geofenceMode: string; fieldWork: boolean; siteIds: string[]; homeClockId: string | null }) {
    const clockId = await repPFor(tx, actor.tenantId, input.homeClockId);
    const sites = input.siteIds.length ? await tx.attendanceSite.findMany({ where: { tenantId: actor.tenantId, id: { in: input.siteIds }, active: true }, select: { id: true, latitude: true, longitude: true, radiusMeters: true, timeZone: true } }) : [];
    const fence = evaluateFence(input.latitude, input.longitude, input.accuracyMeters, sites.map(site => ({ id: site.id, latitude: Number(site.latitude), longitude: Number(site.longitude), radiusMeters: site.radiusMeters })));
    const warnings: string[] = [];
    if (!input.online) warnings.push('OFFLINE');
    if (input.geofenceMode === 'WARN' && !input.fieldWork) {
      if (input.latitude === null) warnings.push('NO_LOCATION');
      else if (fence.within === false) warnings.push('OUTSIDE_FENCE');
    }
    if (input.accuracyMeters !== null && input.accuracyMeters > 200) warnings.push('LOW_GPS_ACCURACY');
    const claimed = await tx.$queryRaw<{ lastNsr: number; lastHash: string; timeZone: string }[]>`UPDATE "TimeClock" SET "lastNsr" = "lastNsr" + 1 WHERE "tenantId" = ${actor.tenantId}::uuid AND "id" = ${clockId}::uuid AND "active" = true AND "kind" = 'REP_P' RETURNING "lastNsr", "lastHash", "timeZone"`;
    if (!claimed.length) throw new ConflictException('Time clock is unavailable');
    const { lastNsr: nsr, lastHash: prevHash } = claimed[0];
    const zone = sites.find(site => site.id === fence.siteId)?.timeZone ?? claimed[0].timeZone;
    const recordedAt = new Date();
    const hash = createHash('sha256').update([prevHash, nsr, clockId, employeeId, input.markedAt.toISOString(), recordedAt.toISOString(), input.latitude ?? '', input.longitude ?? '', input.source].join('|')).digest('hex');
    await tx.timeClock.update({ where: { id: clockId }, data: { lastHash: hash } });
    const row = await tx.timeMark.create({ data: { tenantId: actor.tenantId, employeeId, timeClockId: clockId, nsr, markedAt: input.markedAt, recordedAt, timeZone: zone, source: input.source, online: input.online, latitude: input.latitude, longitude: input.longitude, accuracyMeters: input.accuracyMeters, siteId: fence.siteId, distanceMeters: fence.distanceMeters, withinFence: fence.within, deviceId: input.deviceId, warnings, idempotencyKey: input.idempotencyKey, prevHash, hash, createdByUserId: actor.userId }, select: markSelect });
    await this.audit(tx, actor, 'time.mark', 'time_mark', row.id, { nsr, clockId, warnings, online: input.online });
    return row;
  }

  async receipt(db: Db, row: MarkRow) {
    const [clock, profile] = await Promise.all([
      db.timeClock.findUnique({ where: { id: row.timeClockId }, select: { code: true, employerName: true, employerDocument: true, inpiRegistration: true } }),
      row.employeeId ? db.employeeTimeProfile.findFirst({ where: { employeeId: row.employeeId }, select: { documentNumber: true } }) : null,
    ]);
    // Comprovante de registro de ponto (Portaria 671 art. 84): identifies employer, employee, NSR, date/time and hash.
    return { ...publicMark(row), receipt: { employerName: clock?.employerName ?? null, employerDocument: clock?.employerDocument ?? null, inpiRegistration: clock?.inpiRegistration ?? null, clockCode: clock?.code ?? null, employeeName: row.employee?.fullName ?? '', employeeDocument: maskDocument(profile?.documentNumber), nsr: row.nsr, localTime: new Intl.DateTimeFormat('pt-BR', { timeZone: row.timeZone, dateStyle: 'short', timeStyle: 'short' }).format(row.markedAt), hash: row.hash } };
  }

  async mark(actor: ActorContext, input: TimeMarkInput) {
    if (!actor.employeeId) throw new ForbiddenException('An active linked employee is required');
    const employeeId = actor.employeeId, key = input.idempotencyKey.toLowerCase(), now = Date.now();
    const offline = input.offline === true;
    let markedAt = new Date(now);
    if (offline) {
      if (!input.markedAt) throw new BadRequestException('Offline marks must carry the device time');
      markedAt = new Date(input.markedAt);
      if (markedAt.getTime() > now + FUTURE_SKEW_MS || markedAt.getTime() < now - OFFLINE_MAX_AGE_MS) throw new UnprocessableEntityException('Offline mark time must be within the last 7 days');
    }
    if ((input.latitude === undefined) !== (input.longitude === undefined)) throw new BadRequestException('Latitude and longitude must be sent together');
    const work = () => this.prisma.$transaction(async tx => {
      const employee = await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: employeeId, userId: actor.userId, status: { in: [...ACTIVE] } }, select: { id: true } });
      if (!employee) throw new ForbiddenException('Only active or pending-exit employees can mark time');
      const prior = await tx.timeMark.findFirst({ where: { tenantId: actor.tenantId, employeeId, idempotencyKey: key }, select: markSelect });
      if (prior) return { row: prior, created: false };
      const profile = await tx.employeeTimeProfile.findFirst({ where: { tenantId: actor.tenantId, employeeId }, select: { siteId: true, timeClockId: true, geofenceMode: true, fieldWork: true, allowOffline: true } });
      if (offline && profile && !profile.allowOffline) throw new UnprocessableEntityException('Offline marking is disabled for this employee');
      const siteIds = profile?.siteId ? [profile.siteId] : (await tx.attendanceSite.findMany({ where: { tenantId: actor.tenantId, active: true }, select: { id: true }, take: 500 })).map(site => site.id);
      const row = await this.appendMark(tx, actor, employeeId, { markedAt, source: input.source ?? 'MOBILE', online: !offline, latitude: input.latitude ?? null, longitude: input.longitude ?? null, accuracyMeters: input.accuracyMeters ?? null, deviceId: input.deviceId?.trim() || null, idempotencyKey: key, geofenceMode: profile?.geofenceMode ?? 'WARN', fieldWork: profile?.fieldWork ?? false, siteIds, homeClockId: profile?.timeClockId ?? null });
      return { row, created: true };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    let result: Awaited<ReturnType<typeof work>>;
    try { result = await work(); } catch (error) { if (!p2002(error)) throw error; result = await work(); }
    if (result.created) await this.refresh(actor.tenantId, [employeeId], [result.row.markedAt]);
    return this.receipt(this.prisma, result.row);
  }

  /** Offline queue upload; each mark succeeds or fails on its own so one bad item never blocks the rest. */
  async syncMarks(actor: ActorContext, marks: TimeMarkInput[]) {
    const results: { idempotencyKey: string; ok: boolean; mark?: unknown; error?: string }[] = [];
    for (const item of marks) {
      try { results.push({ idempotencyKey: item.idempotencyKey, ok: true, mark: await this.mark(actor, { ...item, offline: item.offline ?? true }) }); }
      catch (error) { results.push({ idempotencyKey: item.idempotencyKey, ok: false, error: error instanceof Error ? error.message : 'Mark failed' }); }
    }
    return { results, accepted: results.filter(result => result.ok).length, rejected: results.filter(result => !result.ok).length };
  }

  async myProfile(actor: ActorContext) {
    if (!actor.employeeId) return { linked: false, profile: null, sites: [], timeZone: await this.tenantZone(this.prisma, actor.tenantId) };
    const profile = await this.prisma.employeeTimeProfile.findFirst({ where: { tenantId: actor.tenantId, employeeId: actor.employeeId }, select: { siteId: true, geofenceMode: true, fieldWork: true, allowOffline: true, workPattern: true, defaultShift: { select: { code: true, name: true, startTime: true, endTime: true, breakMinutes: true } } } });
    const sites = await this.prisma.attendanceSite.findMany({ where: { tenantId: actor.tenantId, active: true, ...(profile?.siteId ? { id: profile.siteId } : {}) }, select: { id: true, code: true, name: true, latitude: true, longitude: true, radiusMeters: true, timeZone: true }, take: 50, orderBy: { code: 'asc' } });
    return { linked: true, profile: profile ?? { siteId: null, geofenceMode: 'WARN', fieldWork: false, allowOffline: true, workPattern: '6x1', defaultShift: null }, sites: sites.map(site => ({ ...site, latitude: Number(site.latitude), longitude: Number(site.longitude) })), timeZone: await this.employeeZone(this.prisma, actor.tenantId, actor.employeeId) };
  }
  async myMarks(actor: ActorContext, query: DateRangeQuery) {
    if (!actor.employeeId) return { items: [], linked: false };
    const zone = await this.employeeZone(this.prisma, actor.tenantId, actor.employeeId), window = range(query.from, query.to, zone, 62);
    const rows = await this.prisma.timeMark.findMany({ where: { tenantId: actor.tenantId, employeeId: actor.employeeId, markedAt: { gte: zonedInstant(window.from, 0, zone), lt: zonedInstant(addDays(window.to, 1), 0, zone) } }, select: markSelect, orderBy: [{ markedAt: 'desc' }, { nsr: 'desc' }], take: 1000 });
    return { items: rows.map(publicMark), linked: true };
  }
  async myDays(actor: ActorContext, query: DateRangeQuery) {
    if (!actor.employeeId) return { items: [], linked: false, summary: null };
    const zone = await this.employeeZone(this.prisma, actor.tenantId, actor.employeeId), window = range(query.from, query.to, zone, 62);
    const rows = await this.prisma.attendanceDay.findMany({ where: { tenantId: actor.tenantId, employeeId: actor.employeeId, workDate: { gte: dateOnly(window.from), lte: dateOnly(window.to) } }, orderBy: { workDate: 'asc' } });
    const items = rows.map(row => this.publicDay(row));
    return { items, linked: true, summary: summarizePeriod(items) };
  }

  // ---------- configuration ----------
  async listClocks(actor: ActorContext) {
    const rows = await this.prisma.timeClock.findMany({ where: { tenantId: actor.tenantId }, orderBy: { code: 'asc' } });
    const unmatched = await this.prisma.timeMark.groupBy({ by: ['timeClockId'], where: { tenantId: actor.tenantId, employeeId: null }, _count: { _all: true } });
    const byClock = new Map(unmatched.map(row => [row.timeClockId, row._count._all]));
    return rows.map(({ pushTokenHash, ...row }) => ({ ...row, hasPushToken: !!pushTokenHash, unmatchedMarks: byClock.get(row.id) ?? 0 }));
  }
  async saveClock(actor: ActorContext, input: TimeClockInput, id?: string) {
    this.tenantWide(actor);
    if (input.orgUnitId && !await this.prisma.orgUnit.findFirst({ where: { tenantId: actor.tenantId, id: input.orgUnitId }, select: { id: true } })) throw new BadRequestException('Org unit not found');
    const data = { ...clockData(input), ...(input.orgUnitId !== undefined ? { orgUnitId: input.orgUnitId } : {}) };
    try {
      return await this.prisma.$transaction(async tx => {
        if (id && (await tx.timeClock.findFirst({ where: { tenantId: actor.tenantId, id }, select: { kind: true } }))?.kind !== data.kind && await tx.timeMark.count({ where: { tenantId: actor.tenantId, timeClockId: id } })) throw new ConflictException('A clock with marks cannot change its kind');
        const row = id ? await this.versioned(tx.timeClock, actor.tenantId, id, input.expectedVersion, data) : await tx.timeClock.create({ data: { tenantId: actor.tenantId, ...data } });
        await this.audit(tx, actor, id ? 'time.clock.update' : 'time.clock.create', 'time_clock', row.id, data);
        const { pushTokenHash, ...rest } = row as typeof row & { pushTokenHash: string | null };
        return { ...rest, hasPushToken: !!pushTokenHash };
      });
    } catch (error) {
      // One REP-P per establishment (NSR sequential per employer CNPJ/CPF, MTE FAQ Q41); REP-C serials are unique.
      if (p2002(error)) throw new ConflictException('Another clock already uses this code, serial number or (REP-P) employer CNPJ/CPF');
      throw error;
    }
  }

  /**
   * Bulk profile assignment by org unit: home clock, CCT rule set, default shift and/or work pattern. Used when a
   * branch opens or a union agreement changes for a whole region.
   */
  async assignProfiles(actor: ActorContext, input: ProfileAssignInput) {
    this.tenantWide(actor);
    if (!input.timeClockId && !input.ruleSetCode && !input.defaultShiftId && !input.workPattern) throw new BadRequestException('Choose at least one field to assign');
    return this.prisma.$transaction(async tx => this.assignWithin(tx, actor, input), { timeout: 120_000 });
  }

  private async assignWithin(tx: Tx, actor: ActorContext, input: ProfileAssignInput) {
    const tenantId = actor.tenantId;
    const clock = input.timeClockId ? await tx.timeClock.findFirst({ where: { tenantId, id: input.timeClockId, active: true }, select: { id: true, code: true } }) : null;
    if (input.timeClockId && !clock) throw new BadRequestException('Active time clock not found');
    if (input.ruleSetCode && input.ruleSetCode !== 'BR-CLT' && !await tx.attendanceRuleSet.findFirst({ where: { tenantId, code: input.ruleSetCode }, select: { id: true } })) throw new BadRequestException(`Rule set ${input.ruleSetCode} not found`);
    if (input.defaultShiftId && !await tx.shiftDefinition.findFirst({ where: { tenantId, id: input.defaultShiftId, active: true }, select: { id: true } })) throw new BadRequestException('Active shift not found');
    const selected = await this.orgUnitsWithin(tx, tenantId, input.orgUnitIds, input.includeDescendants ?? false);
    const ids = (await tx.employee.findMany({ where: { tenantId, orgUnitId: { in: [...selected] }, status: { in: [...ACTIVE, 'PRE_ONBOARDING'] } }, select: { id: true } })).map(employee => employee.id);
    const data = { ...(clock ? { timeClockId: clock.id } : {}), ...(input.ruleSetCode ? { ruleSetCode: input.ruleSetCode } : {}), ...(input.defaultShiftId ? { defaultShiftId: input.defaultShiftId } : {}), ...(input.workPattern ? { workPattern: input.workPattern } : {}) };
    // Only rows that would change are touched, so their version (optimistic lock) moves only when needed.
    const differs: Prisma.EmployeeTimeProfileWhereInput[] = [
      ...(clock ? [{ timeClockId: null }, { timeClockId: { not: clock.id } }] : []),
      ...(input.ruleSetCode ? [{ ruleSetCode: { not: input.ruleSetCode } }] : []),
      ...(input.defaultShiftId ? [{ defaultShiftId: null }, { defaultShiftId: { not: input.defaultShiftId } }] : []),
      ...(input.workPattern ? [{ workPattern: { not: input.workPattern } }] : []),
    ];
    const existing = new Set((await tx.employeeTimeProfile.findMany({ where: { tenantId, employeeId: { in: ids } }, select: { employeeId: true } })).map(row => row.employeeId));
    const updated = (await tx.employeeTimeProfile.updateMany({ where: { tenantId, employeeId: { in: ids }, OR: differs }, data: { ...data, version: { increment: 1 } } })).count;
    const created = (await tx.employeeTimeProfile.createMany({ data: ids.filter(id => !existing.has(id)).map(employeeId => ({ tenantId, employeeId, ...data })), skipDuplicates: true })).count;
    await this.audit(tx, actor, 'time.profile.assign', 'employee_time_profile', clock?.id ?? tenantId, { orgUnits: selected.size, employees: ids.length, updated, created, fields: Object.keys(data), ruleSetCode: input.ruleSetCode ?? null, clockCode: clock?.code ?? null });
    return { clockCode: clock?.code ?? null, orgUnits: selected.size, employees: ids.length, updated, created };
  }

  /** The given org units plus, optionally, all their descendants. */
  private async orgUnitsWithin(db: Db, tenantId: string, orgUnitIds: string[], includeDescendants: boolean): Promise<Set<string>> {
    const units = await db.orgUnit.findMany({ where: { tenantId }, select: { id: true, parentId: true } });
    const known = new Set(units.map(unit => unit.id));
    const missing = orgUnitIds.filter(id => !known.has(id));
    if (missing.length) throw new BadRequestException(`Unknown org unit ${missing[0]}`);
    const selected = new Set(orgUnitIds);
    if (includeDescendants) {
      const children = new Map<string, string[]>();
      for (const unit of units) if (unit.parentId) children.set(unit.parentId, [...(children.get(unit.parentId) ?? []), unit.id]);
      const queue = [...selected];
      while (queue.length) for (const child of children.get(queue.pop()!) ?? []) if (!selected.has(child)) { selected.add(child); queue.push(child); }
    }
    return selected;
  }

  /**
   * Creates or updates many clocks at once — REP-C devices of hundreds of branches, or one REP-P per establishment —
   * and optionally points each branch's org unit (and its CCT) at its clock. Every row is validated first; nothing is
   * written if any row is wrong, and dryRun only reports.
   */
  async importClocks(actor: ActorContext, input: ClockImportInput) {
    this.tenantWide(actor);
    const tenantId = actor.tenantId;
    const [clocks, units, ruleCodes] = await Promise.all([
      this.prisma.timeClock.findMany({ where: { tenantId }, select: { id: true, code: true, kind: true, serialNumber: true, employerDocument: true, version: true } }),
      this.prisma.orgUnit.findMany({ where: { tenantId }, select: { id: true, code: true } }),
      this.prisma.attendanceRuleSet.findMany({ where: { tenantId }, select: { code: true }, distinct: ['code'] }),
    ]);
    const byCode = new Map(clocks.map(clock => [clock.code, clock])), unitByCode = new Map(units.map(unit => [unit.code, unit.id]));
    const knownRules = new Set(['BR-CLT', ...ruleCodes.map(row => row.code)]);
    const seen = new Map<string, string>();
    const errors: { row: number; code: string; error: string }[] = [];
    const plans: { row: number; code: string; action: 'CREATE' | 'UPDATE'; data: ReturnType<typeof clockData>; existing: { id: string; version: number } | null; orgUnitId: string | null; ruleSetCode: string | null }[] = [];
    input.rows.forEach((row, index) => {
      const line = index + 1, code = row.code.trim();
      const fail = (error: string): void => { errors.push({ row: line, code, error }); };
      let data: ReturnType<typeof clockData>;
      try { data = clockData(row); } catch (error) { return fail((error as Error).message); }
      // Unique keys inside the file and against other clocks: code, REP-C serial, REP-P employer document.
      const keys = [`code:${code}`, ...(data.serialNumber ? [`serial:${data.serialNumber}`] : []), ...(data.kind === 'REP_P' && data.employerDocument ? [`doc:${data.employerDocument}`] : [])];
      const clash = keys.find(key => seen.has(key)) ?? keys.find(key => clocks.some(clock => clock.code !== code && (key === `serial:${clock.serialNumber}` || (clock.kind === 'REP_P' && key === `doc:${clock.employerDocument}`))));
      if (clash) return fail(`${clash.split(':')[0]} already used${seen.get(clash) ? ` by row ${seen.get(clash)}` : ' by another clock'}`);
      keys.forEach(key => seen.set(key, String(line)));
      const orgUnitId = row.orgUnitCode ? unitByCode.get(row.orgUnitCode.trim()) ?? null : null;
      if (row.orgUnitCode && !orgUnitId) return fail(`Unknown org unit ${row.orgUnitCode}`);
      if (row.ruleSetCode && !knownRules.has(row.ruleSetCode)) return fail(`Unknown rule set ${row.ruleSetCode}`);
      const existing = byCode.get(code) ?? null;
      plans.push({ row: line, code, action: existing ? 'UPDATE' : 'CREATE', existing: existing ? { id: existing.id, version: existing.version } : null, orgUnitId, ruleSetCode: row.ruleSetCode ?? null, data });
    });
    const preview = plans.map(plan => ({ row: plan.row, code: plan.code, action: plan.action }));
    if (errors.length || input.dryRun) return { dryRun: input.dryRun ?? false, valid: errors.length === 0, created: 0, updated: 0, assignedEmployees: 0, errors, rows: preview };
    return this.prisma.$transaction(async tx => {
      let created = 0, updated = 0, assignedEmployees = 0;
      for (const plan of plans) {
        let clockId: string;
        // A REP-C device enrolls its branch's employees automatically.
        const data = { ...plan.data, ...(plan.orgUnitId && plan.data.kind === 'REP_C' ? { orgUnitId: plan.orgUnitId } : {}) };
        if (plan.existing) {
          const claimed = await tx.timeClock.updateMany({ where: { tenantId, id: plan.existing.id, version: plan.existing.version }, data: { ...data, version: { increment: 1 } } });
          if (!claimed.count) throw new ConflictException(`Clock ${plan.code} changed during the import; retry`);
          clockId = plan.existing.id; updated++;
        } else { clockId = (await tx.timeClock.create({ data: { tenantId, ...data }, select: { id: true } })).id; created++; }
        if (plan.orgUnitId && plan.data.active) assignedEmployees += (await this.assignWithin(tx, actor, { orgUnitIds: [plan.orgUnitId], includeDescendants: true, timeClockId: clockId, ...(plan.ruleSetCode ? { ruleSetCode: plan.ruleSetCode } : {}) })).employees;
      }
      await this.audit(tx, actor, 'time.clock.import', 'time_clock', tenantId, { rows: plans.length, created, updated, assignedEmployees });
      return { dryRun: false, valid: true, created, updated, assignedEmployees, errors: [], rows: preview };
    }, { timeout: 300_000 }).catch((error: unknown) => {
      if (p2002(error)) throw new ConflictException('Another clock already uses one of these codes, serials or CNPJ/CPF');
      throw error;
    });
  }
  async listSites(actor: ActorContext) {
    const rows = await this.prisma.attendanceSite.findMany({ where: { tenantId: actor.tenantId }, orderBy: { code: 'asc' }, take: 2000 });
    return rows.map(row => ({ ...row, latitude: Number(row.latitude), longitude: Number(row.longitude) }));
  }
  async saveSite(actor: ActorContext, input: SiteInput, id?: string) {
    this.tenantWide(actor);
    const data = { code: input.code.trim(), name: input.name.trim(), latitude: new Prisma.Decimal(input.latitude.toFixed(6)), longitude: new Prisma.Decimal(input.longitude.toFixed(6)), radiusMeters: input.radiusMeters, timeZone: validateBusinessTimeZone(input.timeZone), countryCode: input.countryCode ?? 'BR', stateCode: input.stateCode ?? '', cityCode: input.cityCode ?? '', orgUnitId: input.orgUnitId ?? null, active: input.active ?? true };
    return this.prisma.$transaction(async tx => {
      if (data.orgUnitId && !await tx.orgUnit.findFirst({ where: { tenantId: actor.tenantId, id: data.orgUnitId }, select: { id: true } })) throw new BadRequestException('Organization unit not found');
      const row = id ? await this.versioned(tx.attendanceSite, actor.tenantId, id, input.expectedVersion, data) : await tx.attendanceSite.create({ data: { tenantId: actor.tenantId, ...data } });
      await this.audit(tx, actor, id ? 'time.site.update' : 'time.site.create', 'attendance_site', row.id, { ...data, latitude: input.latitude, longitude: input.longitude }); return { ...row, latitude: Number(row.latitude), longitude: Number(row.longitude) };
    });
  }
  listShifts(actor: ActorContext) { return this.prisma.shiftDefinition.findMany({ where: { tenantId: actor.tenantId }, orderBy: { code: 'asc' } }); }
  async saveShift(actor: ActorContext, input: ShiftInput, id?: string) {
    this.tenantWide(actor);
    if (input.startTime === input.endTime) throw new BadRequestException('Shift start and end must differ');
    const start = parseClock(input.startTime), end = parseClock(input.endTime), length = (end - start + 1440) % 1440;
    if (input.breakMinutes >= length) throw new BadRequestException('Break must be shorter than the shift');
    const breakStartTime = input.breakStartTime || null;
    if (breakStartTime) {
      const offset = (parseClock(breakStartTime) - start + 1440) % 1440;
      if (!input.breakMinutes) throw new BadRequestException('A break start needs a break length');
      if (offset <= 0 || offset + input.breakMinutes >= length) throw new BadRequestException('The break must start and end inside the shift');
    }
    const data = { code: input.code.trim(), name: input.name.trim(), startTime: input.startTime, endTime: input.endTime, breakMinutes: input.breakMinutes, breakStartTime, active: input.active ?? true };
    return this.prisma.$transaction(async tx => {
      const row = id ? await this.versioned(tx.shiftDefinition, actor.tenantId, id, input.expectedVersion, data) : await tx.shiftDefinition.create({ data: { tenantId: actor.tenantId, ...data } });
      await this.audit(tx, actor, id ? 'time.shift.update' : 'time.shift.create', 'shift_definition', row.id, data); return row;
    });
  }
  /** Optimistic update shared by clock/site/shift. */
  private async versioned<T extends { id: string }>(delegate: { updateMany(args: { where: Record<string, unknown>; data: Record<string, unknown> }): Promise<{ count: number }>; findFirstOrThrow(args: { where: Record<string, unknown> }): Promise<T> }, tenantId: string, id: string, expectedVersion: number | undefined, data: Record<string, unknown>): Promise<T> {
    if (!expectedVersion) throw new BadRequestException('expectedVersion is required to update');
    const claimed = await delegate.updateMany({ where: { tenantId, id, version: expectedVersion }, data: { ...data, version: { increment: 1 } } });
    if (!claimed.count) throw new ConflictException('Record changed or is unavailable; refresh and retry');
    return delegate.findFirstOrThrow({ where: { tenantId, id } });
  }

  async listProfiles(actor: ActorContext, query: ProfileListQuery) {
    const { page, pageSize, skip } = pagination(query), search = query.search?.trim();
    const scope = await this.scopes.where(actor, 'attendance.manage');
    const where: Prisma.EmployeeWhereInput = { AND: [scope, { tenantId: actor.tenantId, status: { in: [...ACTIVE] } }, ...(search ? [{ OR: [{ employeeNo: { contains: search, mode: 'insensitive' as const } }, { fullName: { contains: search, mode: 'insensitive' as const } }] }] : [])] };
    const [rows, total] = await Promise.all([
      this.prisma.employee.findMany({ where, select: { ...employeeSelect, timeProfile: true }, orderBy: [{ employeeNo: 'asc' }, { id: 'asc' }], skip, take: pageSize }),
      this.prisma.employee.count({ where }),
    ]);
    return { items: rows.map(row => ({ employee: publicEmployee(row), profile: row.timeProfile ? publicProfile(row.timeProfile) : null })), page, pageSize, total };
  }
  async saveProfile(actor: ActorContext, employeeId: string, input: TimeProfileInput) {
    const saved = await this.prisma.$transaction(async tx => {
      await this.scopedEmployee(tx, actor, 'attendance.manage', employeeId);
      const tenantId = actor.tenantId;
      if (input.timeClockId && !await tx.timeClock.findFirst({ where: { tenantId, id: input.timeClockId }, select: { id: true } })) throw new BadRequestException('Time clock not found');
      if (input.siteId && !await tx.attendanceSite.findFirst({ where: { tenantId, id: input.siteId }, select: { id: true } })) throw new BadRequestException('Site not found');
      if (input.defaultShiftId && !await tx.shiftDefinition.findFirst({ where: { tenantId, id: input.defaultShiftId }, select: { id: true } })) throw new BadRequestException('Shift not found');
      if (input.ruleSetCode && input.ruleSetCode !== 'BR-CLT' && !await tx.attendanceRuleSet.findFirst({ where: { tenantId, code: input.ruleSetCode }, select: { id: true } })) throw new BadRequestException(`Rule set ${input.ruleSetCode} not found`);
      if (input.documentNumber && !isValidCpf(input.documentNumber)) throw new BadRequestException('Invalid CPF');
      const data = Object.fromEntries(Object.entries({ documentNumber: input.documentNumber === '' ? null : input.documentNumber, pisNumber: input.pisNumber === '' ? null : input.pisNumber, timeClockId: input.timeClockId, siteId: input.siteId, defaultShiftId: input.defaultShiftId, ruleSetCode: input.ruleSetCode, workPattern: input.workPattern, weeklyContractMinutes: input.weeklyContractMinutes, geofenceMode: input.geofenceMode, fieldWork: input.fieldWork, allowOffline: input.allowOffline, motorcycleCourier: input.motorcycleCourier, timeBankMode: input.timeBankMode, timeBankAgreementRef: input.timeBankAgreementRef === undefined ? undefined : input.timeBankAgreementRef.trim() || null }).filter(([, value]) => value !== undefined));
      const existing = await tx.employeeTimeProfile.findFirst({ where: { tenantId, employeeId }, select: { id: true, version: true, timeBankMode: true, timeBankAgreementRef: true } });
      const mode = parseBankMode((data.timeBankMode as string | undefined) ?? existing?.timeBankMode);
      const agreement = data.timeBankAgreementRef !== undefined ? data.timeBankAgreementRef : existing?.timeBankAgreementRef ?? null;
      // Art. 59 §2/§5: a 6- or 12-month bank needs a written individual or collective agreement on file.
      if ((mode === 'INDIVIDUAL_6M' || mode === 'COLLECTIVE_12M') && !agreement) throw new BadRequestException('A 6- or 12-month time bank needs the agreement reference');
      if (mode === 'NONE' && existing && existing.timeBankMode !== 'NONE') {
        const entries = await tx.timeBankEntry.findMany({ where: { tenantId, employeeId }, select: { workDate: true, kind: true, minutes: true, expiresOn: true } });
        const balance = balanceOf(replayLedger(entries.map(row => ({ workDate: dayString(row.workDate), kind: row.kind, minutes: row.minutes, expiresOn: row.expiresOn ? dayString(row.expiresOn) : null }))));
        if (balance !== 0) throw new ConflictException('Settle the time bank balance before removing the agreement');
      }
      let row;
      if (existing) {
        if (input.expectedVersion !== existing.version) throw new ConflictException('Profile changed; refresh and retry');
        const claimed = await tx.employeeTimeProfile.updateMany({ where: { id: existing.id, version: existing.version }, data: { ...data, version: { increment: 1 } } });
        if (!claimed.count) throw new ConflictException('Profile changed; refresh and retry');
        row = await tx.employeeTimeProfile.findUniqueOrThrow({ where: { id: existing.id } });
      } else row = await tx.employeeTimeProfile.create({ data: { tenantId, employeeId, ...data } });
      // Device marks recorded before this CPF/PIS was known now belong to the employee.
      const documents = [row.documentNumber, row.pisNumber].filter((value): value is string => !!value);
      const attached = documents.length ? await tx.timeMark.findMany({ where: { tenantId, employeeId: null, document: { in: documents } }, select: { id: true, markedAt: true } }) : [];
      if (attached.length) await tx.timeMark.updateMany({ where: { id: { in: attached.map(mark => mark.id) } }, data: { employeeId } });
      await this.audit(tx, actor, 'time.profile.save', 'employee_time_profile', row.id, { ...data, documentNumber: data.documentNumber ? 'SET' : data.documentNumber, pisNumber: data.pisNumber ? 'SET' : data.pisNumber, attachedMarks: attached.length });
      return { profile: publicProfile(row), attached: attached.map(mark => mark.markedAt) };
    });
    if (saved.attached.length) await this.refresh(actor.tenantId, [employeeId], saved.attached);
    return { ...saved.profile, attachedMarks: saved.attached.length };
  }

  // ---------- roster ----------
  async roster(actor: ActorContext, query: RosterQuery) {
    const zone = await this.tenantZone(this.prisma, actor.tenantId), window = range(query.from, query.to, zone, 62);
    const scope = await this.scopes.where(actor, 'attendance.read');
    const rows = await this.prisma.rosterDay.findMany({ where: { tenantId: actor.tenantId, workDate: { gte: dateOnly(window.from), lte: dateOnly(window.to) }, employee: { AND: [scope, ...(query.employeeId ? [{ id: query.employeeId }] : [])] } }, select: { employeeId: true, workDate: true, dayType: true, shiftId: true, source: true, note: true, employee: { select: employeeSelect } }, orderBy: [{ employeeId: 'asc' }, { workDate: 'asc' }], take: 20000 });
    return { from: window.from, to: window.to, items: rows.map(row => ({ ...row, workDate: dayString(row.workDate), employee: publicEmployee(row.employee) })) };
  }
  private async assertRosterWritable(tx: Tx, actor: ActorContext, employeeIds: string[], days: string[], shiftIds: string[]) {
    const scope = await this.scopes.where(actor, 'attendance.manage', tx);
    const allowed = await tx.employee.findMany({ where: { AND: [scope, { tenantId: actor.tenantId, id: { in: employeeIds } }] }, select: { id: true } });
    if (allowed.length !== new Set(employeeIds).size) throw new ForbiddenException('Some employees are outside your data scope');
    if (shiftIds.length && (await tx.shiftDefinition.count({ where: { tenantId: actor.tenantId, id: { in: shiftIds }, active: true } })) !== new Set(shiftIds).size) throw new BadRequestException('Unknown or inactive shift');
    const sorted = [...days].sort();
    const closed = await tx.attendancePeriod.findFirst({ where: { tenantId: actor.tenantId, status: { in: ['CLOSED', 'EXPORTED'] }, startDate: { lte: dateOnly(sorted[sorted.length - 1]) }, endDate: { gte: dateOnly(sorted[0]) } }, select: { code: true } });
    if (closed) throw new ConflictException(`Period ${closed.code} is closed; roster changes are not allowed`);
  }
  async upsertRoster(actor: ActorContext, input: RosterUpsertInput) {
    const keys = new Set<string>();
    for (const entry of input.entries) {
      validDay(entry.workDate, 'workDate');
      if (entry.dayType === 'WORK' && !entry.shiftId) throw new BadRequestException('WORK days need a shift');
      if (entry.dayType !== 'WORK' && entry.shiftId) throw new BadRequestException('Only WORK days take a shift');
      const key = `${entry.employeeId}|${entry.workDate}`;
      if (keys.has(key)) throw new BadRequestException(`Duplicate roster entry ${key}`);
      keys.add(key);
    }
    return this.prisma.$transaction(async tx => {
      await this.assertRosterWritable(tx, actor, input.entries.map(entry => entry.employeeId), input.entries.map(entry => entry.workDate), input.entries.flatMap(entry => entry.shiftId ? [entry.shiftId] : []));
      for (const entry of input.entries) {
        const data = { dayType: entry.dayType as RosterKind, shiftId: entry.shiftId ?? null, source: 'MANUAL', note: entry.note?.trim() || null, updatedByUserId: actor.userId };
        await tx.rosterDay.upsert({ where: { tenantId_employeeId_workDate: { tenantId: actor.tenantId, employeeId: entry.employeeId, workDate: dateOnly(entry.workDate) } }, create: { tenantId: actor.tenantId, employeeId: entry.employeeId, workDate: dateOnly(entry.workDate), ...data }, update: data });
      }
      await this.audit(tx, actor, 'time.roster.upsert', 'roster', actor.tenantId, { count: input.entries.length });
      return { saved: input.entries.length };
    }, { timeout: 60_000 });
  }
  /** Generates 6x1 / 5x2 / 12x36 rosters. Manual rows are kept unless overwriteManual is set. */
  async generateRoster(actor: ActorContext, input: RosterGenerateInput) {
    const zone = await this.tenantZone(this.prisma, actor.tenantId), window = range(input.from, input.to, zone, 92);
    return this.prisma.$transaction(async tx => {
      await this.assertRosterWritable(tx, actor, input.employeeIds, window.days, [input.shiftId]);
      const existing = await tx.rosterDay.findMany({ where: { tenantId: actor.tenantId, employeeId: { in: input.employeeIds }, workDate: { gte: dateOnly(window.from), lte: dateOnly(window.to) } }, select: { employeeId: true, workDate: true, source: true } });
      const manual = new Set(existing.filter(row => row.source === 'MANUAL').map(row => `${row.employeeId}|${dayString(row.workDate)}`));
      // Each employee's roster marks the holidays of their own site: national, state and municipal.
      const places = await employeePlaces(tx, actor.tenantId, input.employeeIds);
      const holidayRows = await holidaysFor(tx, actor.tenantId, dateOnly(window.from), dateOnly(window.to), places.values());
      const restWeekday = input.restWeekday ?? 0;
      let written = 0, skipped = 0;
      for (const employeeId of input.employeeIds) {
        const holidays = holidayDaysAt(holidayRows, places.get(employeeId)!);
        for (const [index, day] of window.days.entries()) {
          if (!input.overwriteManual && manual.has(`${employeeId}|${day}`)) { skipped++; continue; }
          let dayType: RosterKind;
          if (input.pattern === '12x36') dayType = (index + restWeekday) % 2 === 0 ? 'WORK' : 'REST';
          else if (weekday(day) === (input.pattern === '6x1' ? restWeekday : 0)) dayType = 'DSR';
          else if (input.pattern === '5x2' && weekday(day) === 6) dayType = 'REST';
          else dayType = holidays.has(day) ? 'HOLIDAY' : 'WORK';
          const data = { dayType, shiftId: dayType === 'WORK' ? input.shiftId : null, source: `PATTERN_${input.pattern}`, note: null, updatedByUserId: actor.userId };
          await tx.rosterDay.upsert({ where: { tenantId_employeeId_workDate: { tenantId: actor.tenantId, employeeId, workDate: dateOnly(day) } }, create: { tenantId: actor.tenantId, employeeId, workDate: dateOnly(day), ...data }, update: data });
          written++;
        }
      }
      await this.audit(tx, actor, 'time.roster.generate', 'roster', actor.tenantId, { pattern: input.pattern, from: window.from, to: window.to, employees: input.employeeIds.length, written, skipped });
      return { written, skippedManual: skipped };
    }, { timeout: 120_000 });
  }

  // ---------- holidays and rules ----------
  async listHolidays(actor: ActorContext, year?: string) {
    const y = year && /^\d{4}$/.test(year) ? Number(year) : new Date().getUTCFullYear();
    const rows = await this.prisma.publicHoliday.findMany({ where: { tenantId: actor.tenantId, date: { gte: dateOnly(`${y}-01-01`), lte: dateOnly(`${y}-12-31`) } }, orderBy: [{ date: 'asc' }, { stateCode: 'asc' }, { cityCode: 'asc' }] });
    return rows.map(row => ({ ...row, date: dayString(row.date) }));
  }
  async addHoliday(actor: ActorContext, input: HolidayInput) {
    this.tenantWide(actor);
    validDay(input.date, 'date');
    if (input.cityCode && !input.stateCode) throw new BadRequestException('Municipal holidays need a state');
    return this.prisma.$transaction(async tx => {
      const row = await tx.publicHoliday.create({ data: { tenantId: actor.tenantId, date: dateOnly(input.date), name: input.name.trim(), countryCode: input.countryCode ?? 'BR', stateCode: input.stateCode ?? '', cityCode: input.cityCode ?? '', optional: input.optional ?? false } });
      await this.audit(tx, actor, 'time.holiday.create', 'public_holiday', row.id, input); return { ...row, date: dayString(row.date) };
    });
  }
  async removeHoliday(actor: ActorContext, id: string) {
    this.tenantWide(actor);
    return this.prisma.$transaction(async tx => {
      const row = await tx.publicHoliday.findFirst({ where: { tenantId: actor.tenantId, id } });
      if (!row) throw new NotFoundException('Holiday not found');
      if (await periodLocked(tx, actor.tenantId, dayString(row.date))) throw new ConflictException('The holiday falls in a closed period');
      await tx.publicHoliday.delete({ where: { id } });
      await this.audit(tx, actor, 'time.holiday.delete', 'public_holiday', id, { date: dayString(row.date), name: row.name }); return { deleted: true };
    });
  }
  async seedBrazilHolidays(actor: ActorContext, input: HolidaySeedInput) {
    this.tenantWide(actor);
    const unknown = (input.states ?? []).filter(code => !BR_STATES.includes(code));
    if (unknown.length) throw new BadRequestException(`Unknown state: ${unknown.join(', ')}`);
    return this.prisma.$transaction(async tx => {
      // Without an explicit list: the states where the company has an active Brazilian site.
      const states = input.states ?? [...new Set((await tx.attendanceSite.findMany({ where: { tenantId: actor.tenantId, active: true, countryCode: 'BR', stateCode: { not: '' } }, select: { stateCode: true } })).map(row => row.stateCode))].sort();
      const list = [...brazilNationalHolidays(input.year).map(item => ({ ...item, stateCode: '' })), ...states.flatMap(state => (BR_STATE_HOLIDAYS[state] ?? []).map(([md, name]) => ({ date: `${input.year}-${md}`, name, optional: false, stateCode: state })))];
      const result = await tx.publicHoliday.createMany({ data: list.map(item => ({ tenantId: actor.tenantId, countryCode: 'BR', stateCode: item.stateCode, cityCode: '', date: dateOnly(item.date), name: item.name, optional: item.optional })), skipDuplicates: true });
      await this.audit(tx, actor, 'time.holiday.seed', 'public_holiday', actor.tenantId, { year: input.year, states, created: result.count }); return { created: result.count, total: list.length, states };
    });
  }
  async listRules(actor: ActorContext) {
    const [rows, usage, zone] = await Promise.all([
      this.prisma.attendanceRuleSet.findMany({ where: { tenantId: actor.tenantId }, orderBy: [{ code: 'asc' }, { effectiveFrom: 'desc' }] }),
      this.prisma.employeeTimeProfile.groupBy({ by: ['ruleSetCode'], where: { tenantId: actor.tenantId, employee: { status: { in: [...ACTIVE] } } }, _count: { _all: true } }),
      this.tenantZone(this.prisma, actor.tenantId),
    ]);
    const todayLocal = localDate(new Date(), zone);
    const employees = new Map(usage.map(group => [group.ruleSetCode, group._count._all]));
    // A code's current version is the latest one already in force; flag it when its agreement term has ended.
    const current = new Map<string, string>();
    for (const row of rows) if (dayString(row.effectiveFrom) <= todayLocal && !current.has(row.code)) current.set(row.code, row.id);
    return {
      defaults: normalizeRuleParams({}),
      items: rows.map(row => ({ ...row, effectiveFrom: dayString(row.effectiveFrom), validUntil: row.validUntil ? dayString(row.validUntil) : null, current: current.get(row.code) === row.id, expired: current.get(row.code) === row.id && !!row.validUntil && dayString(row.validUntil) < todayLocal, employees: employees.get(row.code) ?? 0 })),
      unconfigured: [...employees.entries()].filter(([code]) => code !== 'BR-CLT' && !rows.some(row => row.code === code)).map(([code, count]) => ({ code, employees: count })),
    };
  }
  async saveRules(actor: ActorContext, input: RuleSetInput) {
    this.tenantWide(actor);
    validDay(input.effectiveFrom, 'effectiveFrom');
    if (input.validUntil) { validDay(input.validUntil, 'validUntil'); if (input.validUntil < input.effectiveFrom) throw new BadRequestException('validUntil must not precede effectiveFrom'); }
    let params: RuleParams;
    try { params = normalizeRuleParams(input.params); } catch (error) { if (error instanceof RuleParamsError) throw new BadRequestException(error.message); throw error; }
    const meta = { legalReview: input.legalReview ?? 'PENDING_COUNSEL', name: input.name?.trim() || null, unionName: input.unionName?.trim() || null, agreementRef: input.agreementRef?.trim() || null, validUntil: input.validUntil ? dateOnly(input.validUntil) : null };
    return this.prisma.$transaction(async tx => {
      const key = { tenantId_code_effectiveFrom: { tenantId: actor.tenantId, code: input.code, effectiveFrom: dateOnly(input.effectiveFrom) } };
      const row = await tx.attendanceRuleSet.upsert({ where: key, create: { tenantId: actor.tenantId, code: input.code, effectiveFrom: dateOnly(input.effectiveFrom), params: params as unknown as Prisma.InputJsonValue, ...meta }, update: { params: params as unknown as Prisma.InputJsonValue, ...meta, version: { increment: 1 } } });
      await this.audit(tx, actor, 'time.rules.save', 'attendance_rule_set', row.id, { code: input.code, effectiveFrom: input.effectiveFrom, ...meta, params }); return { ...row, effectiveFrom: dayString(row.effectiveFrom), validUntil: row.validUntil ? dayString(row.validUntil) : null };
    });
  }

  // ---------- marks administration ----------
  async marks(actor: ActorContext, query: DateRangeQuery) {
    const zone = await this.tenantZone(this.prisma, actor.tenantId), window = range(query.from, query.to, zone, 62);
    const { page, pageSize, skip } = pagination({ page: query.page, pageSize: query.pageSize ?? '50' });
    const scope = await this.scopes.where(actor, 'attendance.read');
    const where: Prisma.TimeMarkWhereInput = { tenantId: actor.tenantId, employeeId: { not: null }, markedAt: { gte: zonedInstant(window.from, 0, zone), lt: zonedInstant(addDays(window.to, 1), 0, zone) }, employee: { AND: [scope, ...(query.employeeId ? [{ id: query.employeeId }] : [])] } };
    const [rows, total] = await Promise.all([this.prisma.timeMark.findMany({ where, select: markSelect, orderBy: [{ markedAt: 'desc' }, { nsr: 'desc' }], skip, take: pageSize }), this.prisma.timeMark.count({ where })]);
    return { items: rows.map(publicMark), page, pageSize, total };
  }
  /** Device marks whose CPF/PIS matches no employee yet (tenant-wide view; they attach when the document is saved). */
  async unmatchedMarks(actor: ActorContext, query: DateRangeQuery) {
    this.tenantWide(actor);
    const { page, pageSize, skip } = pagination({ page: query.page, pageSize: query.pageSize ?? '50' });
    const where: Prisma.TimeMarkWhereInput = { tenantId: actor.tenantId, employeeId: null };
    const [rows, total, documents] = await Promise.all([
      this.prisma.timeMark.findMany({ where, select: markSelect, orderBy: [{ markedAt: 'desc' }], skip, take: pageSize }),
      this.prisma.timeMark.count({ where }),
      this.prisma.timeMark.groupBy({ by: ['document'], where, _count: { _all: true } }),
    ]);
    return { items: rows.map(publicMark), page, pageSize, total, documents: documents.length };
  }
  /** Manager-included mark ("marcação incluída"): treatment with justification; originals stay untouched. */
  async adjustMark(actor: ActorContext, input: MarkAdjustInput) {
    const markedAt = new Date(input.markedAt);
    if (markedAt.getTime() > Date.now()) throw new BadRequestException('Adjusted marks cannot be in the future');
    const row = await this.prisma.$transaction(async tx => {
      await this.scopedEmployee(tx, actor, 'attendance.adjust', input.employeeId);
      const mark = await insertAdjustment(tx, { tenantId: actor.tenantId, actorUserId: actor.userId, employeeId: input.employeeId, markedAt, reason: input.reason.trim(), idempotencyKey: `adjust:${actor.userId}:${input.employeeId}:${markedAt.toISOString()}` });
      return tx.timeMark.findFirstOrThrow({ where: { id: mark.id }, select: markSelect });
    });
    await this.refresh(actor.tenantId, [input.employeeId], [markedAt]);
    return publicMark(row);
  }
  /** Disregards a mark ("marcação desconsiderada"); the original stays in the log and in the AFD. */
  async disregardMark(actor: ActorContext, id: string, input: MarkDisregardInput) {
    const row = await this.prisma.$transaction(async tx => {
      const mark = await tx.timeMark.findFirst({ where: { tenantId: actor.tenantId, id }, select: { id: true, employeeId: true, markedAt: true, timeZone: true, status: true } });
      if (!mark?.employeeId) throw new NotFoundException('Mark not found');
      await this.scopedEmployee(tx, actor, 'attendance.adjust', mark.employeeId);
      if (mark.status !== 'VALID') throw new ConflictException('Mark is already disregarded');
      if (await periodLocked(tx, actor.tenantId, localDate(mark.markedAt, mark.timeZone))) throw new ConflictException('The mark falls in a closed period');
      const claimed = await tx.timeMark.updateMany({ where: { id, status: 'VALID' }, data: { status: 'DISREGARDED', disregardReason: input.reason.trim(), disregardedByUserId: actor.userId, disregardedAt: new Date() } });
      if (!claimed.count) throw new ConflictException('Mark changed concurrently');
      await this.audit(tx, actor, 'time.mark.disregard', 'time_mark', id, { reason: input.reason.trim() });
      return tx.timeMark.findFirstOrThrow({ where: { id }, select: markSelect });
    });
    await this.refresh(actor.tenantId, [row.employeeId!], [row.markedAt]);
    return publicMark(row);
  }

  // ---------- daily computation ----------
  publicDay(row: Prisma.AttendanceDayGetPayload<object>) {
    return { workDate: dayString(row.workDate), dayType: row.dayType, shiftId: row.shiftId, status: row.status, scheduledMinutes: row.scheduledMinutes, workedMinutes: row.workedMinutes, breakMinutes: row.breakMinutes, nightMinutes: row.nightMinutes, nightReducedMinutes: row.nightReducedMinutes, lateMinutes: row.lateMinutes, earlyLeaveMinutes: row.earlyLeaveMinutes, overtimeMinutes: row.overtimeMinutes, absenceMinutes: row.absenceMinutes, restDayWorkMinutes: row.restDayWorkMinutes, interjornadaDeficitMinutes: row.interjornadaDeficitMinutes, suppressedBreakMinutes: row.suppressedBreakMinutes, markCount: row.markCount, firstMarkAt: row.firstMarkAt?.toISOString() ?? null, lastMarkAt: row.lastMarkAt?.toISOString() ?? null, violations: row.violations as unknown as { code: string; minutes?: number }[], locked: row.locked, computedAt: row.computedAt.toISOString() };
  }
  async days(actor: ActorContext, query: DateRangeQuery) {
    const zone = await this.tenantZone(this.prisma, actor.tenantId), window = range(query.from, query.to, zone, 62);
    const { page, pageSize, skip } = pagination({ page: query.page, pageSize: query.pageSize ?? '100' });
    const scope = await this.scopes.where(actor, 'attendance.read');
    const statuses = ['NORMAL', 'IRREGULAR', 'ABSENT', 'MISSING_MARK', 'REST', 'HOLIDAY', 'LEAVE', 'UNSCHEDULED'];
    if (query.status && !statuses.includes(query.status)) throw new BadRequestException('Unknown status');
    const where: Prisma.AttendanceDayWhereInput = { tenantId: actor.tenantId, workDate: { gte: dateOnly(window.from), lte: dateOnly(window.to) }, ...(query.status ? { status: query.status as Prisma.AttendanceDayWhereInput['status'] } : {}), employee: { AND: [scope, ...(query.employeeId ? [{ id: query.employeeId }] : [])] } };
    const [rows, total, groups] = await Promise.all([
      this.prisma.attendanceDay.findMany({ where, include: { employee: { select: employeeSelect } }, orderBy: [{ workDate: 'desc' }, { employeeId: 'asc' }], skip, take: pageSize }),
      this.prisma.attendanceDay.count({ where }),
      this.prisma.attendanceDay.groupBy({ by: ['status'], where: { ...where, status: undefined }, _count: { _all: true } }),
    ]);
    return { items: rows.map(row => ({ ...this.publicDay(row), employee: publicEmployee(row.employee) })), page, pageSize, total, statusCounts: Object.fromEntries(groups.map(group => [group.status, group._count._all])) };
  }

  /** Recomputes days for employees in scope. Locked (closed-period) days are never touched. */
  async compute(actor: ActorContext, input: ComputeInput) {
    const tenantZone = await this.tenantZone(this.prisma, actor.tenantId), window = range(input.from, input.to, tenantZone, MAX_COMPUTE_DAYS);
    const scope = await this.scopes.where(actor, 'attendance.close_period');
    const baseWhere: Prisma.EmployeeWhereInput = { AND: [scope, { tenantId: actor.tenantId, status: { in: [...ACTIVE] } }, ...(input.employeeIds ? [{ id: { in: input.employeeIds } }] : [])] };
    const limit = input.limit ?? 20000;
    const page = await this.prisma.employee.findMany({ where: { AND: [baseWhere, ...(input.cursor ? [{ id: { gt: input.cursor } }] : [])] }, select: { id: true }, orderBy: { id: 'asc' }, take: limit + 1 });
    const employees = page.slice(0, limit), nextCursor = page.length > limit ? employees[employees.length - 1].id : null;
    const totalEmployees = input.cursor ? null : await this.prisma.employee.count({ where: baseWhere });
    const started = Date.now();
    const result = await this.computeRange(actor.tenantId, employees.map(employee => employee.id), window.from, window.to);
    await this.prisma.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'time.days.compute', resourceType: 'attendance_day', resourceId: actor.tenantId, summary: JSON.stringify({ from: window.from, to: window.to, employees: employees.length, cursor: input.cursor ?? null, nextCursor, ...result }) } });
    return { from: window.from, to: window.to, employees: employees.length, totalEmployees, nextCursor, daysWritten: result.written, lockedSkipped: result.lockedSkipped, durationMs: Date.now() - started };
  }

  /** Recomputes `from..to` (at most 62 days) for the given employees in parallel chunks; locked days are kept. */
  async computeRange(tenantId: string, employeeIds: string[], from: string, to: string): Promise<{ written: number; lockedSkipped: number }> {
    const tenantZone = await this.tenantZone(this.prisma, tenantId);
    const ruleSets = await this.prisma.attendanceRuleSet.findMany({ where: { tenantId }, orderBy: { effectiveFrom: 'desc' } });
    const chunks: string[][] = [];
    for (let index = 0; index < employeeIds.length; index += COMPUTE_CHUNK) chunks.push(employeeIds.slice(index, index + COMPUTE_CHUNK));
    let next = 0, written = 0, lockedSkipped = 0;
    const worker = async (): Promise<void> => {
      while (next < chunks.length) {
        const result = await this.computeChunk(tenantId, chunks[next++], from, to, tenantZone, ruleSets);
        written += result.written; lockedSkipped += result.lockedSkipped;
      }
    };
    await Promise.all(Array.from({ length: Math.min(COMPUTE_WORKERS, chunks.length) }, worker));
    return { written, lockedSkipped };
  }

  /**
   * Keeps computed days current after marks arrive or change: recomputes the days around `instants` (one day either
   * side, so overnight shifts and interjornada follow). Never fails the caller; a failure leaves the days for the next
   * computation, which period close always runs.
   */
  async refresh(tenantId: string, employeeIds: string[], instants: Date[]): Promise<number> {
    if (!employeeIds.length || !instants.length) return 0;
    try {
      const zone = await this.tenantZone(this.prisma, tenantId);
      const days = instants.map(at => localDate(at, zone)).sort();
      let written = 0;
      for (let from = addDays(days[0], -1); from <= addDays(days[days.length - 1], 1); from = addDays(from, MAX_COMPUTE_DAYS)) {
        const end = addDays(from, MAX_COMPUTE_DAYS - 1), last = addDays(days[days.length - 1], 1);
        written += (await this.computeRange(tenantId, employeeIds, from, end < last ? end : last)).written;
      }
      return written;
    } catch (error) {
      this.logger.warn(`Day refresh failed: ${error instanceof Error ? error.message : String(error)}`);
      return 0;
    }
  }

  private async computeChunk(tenantId: string, employeeIds: string[], from: string, to: string, tenantZone: string, ruleSets: RuleRow[]) {
    const lookbackFrom = addDays(from, -7), loadFrom = addDays(lookbackFrom, -1), loadTo = addDays(to, 1);
    const instantFrom = new Date(dateOnly(loadFrom).getTime() - dayMs), instantTo = new Date(dateOnly(loadTo).getTime() + 2 * dayMs);
    const [profiles, roster, holidays, marks, leaves, locked, shifts] = await Promise.all([
      this.prisma.employeeTimeProfile.findMany({ where: { tenantId, employeeId: { in: employeeIds } }, include: { site: { select: { timeZone: true, countryCode: true, stateCode: true, cityCode: true } }, timeClock: { select: { timeZone: true } } } }),
      this.prisma.rosterDay.findMany({ where: { tenantId, employeeId: { in: employeeIds }, workDate: { gte: dateOnly(loadFrom), lte: dateOnly(loadTo) } }, select: { employeeId: true, workDate: true, dayType: true, shiftId: true } }),
      this.prisma.publicHoliday.findMany({ where: { tenantId, optional: false, date: { gte: dateOnly(loadFrom), lte: dateOnly(loadTo) } }, select: { date: true, countryCode: true, stateCode: true, cityCode: true } }),
      this.prisma.timeMark.findMany({ where: { tenantId, employeeId: { in: employeeIds }, status: 'VALID', markedAt: { gte: instantFrom, lt: instantTo } }, select: { employeeId: true, markedAt: true } }),
      this.prisma.leaveRequest.findMany({ where: { tenantId, employeeId: { in: employeeIds }, status: 'APPROVED', startAt: { lt: instantTo }, endAt: { gt: instantFrom } }, select: { employeeId: true, startAt: true, endAt: true } }),
      this.prisma.attendanceDay.findMany({ where: { tenantId, employeeId: { in: employeeIds }, locked: true, workDate: { gte: dateOnly(from), lte: dateOnly(to) } }, select: { employeeId: true, workDate: true } }),
      this.prisma.shiftDefinition.findMany({ where: { tenantId }, select: { id: true, startTime: true, endTime: true, breakMinutes: true } }),
    ]);
    const shiftById = new Map(shifts.map(shift => [shift.id, { startMinute: parseClock(shift.startTime), endMinute: parseClock(shift.endTime), breakMinutes: shift.breakMinutes }]));
    const profileBy = new Map(profiles.map(profile => [profile.employeeId, profile]));
    const rosterBy = new Map(roster.map(row => [`${row.employeeId}|${dayString(row.workDate)}`, row]));
    const lockedSet = new Set(locked.map(row => `${row.employeeId}|${dayString(row.workDate)}`));
    const marksBy = new Map<string, Date[]>(), leavesBy = new Map<string, typeof leaves>();
    for (const row of marks) marksBy.set(row.employeeId!, [...(marksBy.get(row.employeeId!) ?? []), row.markedAt]);
    for (const row of leaves) leavesBy.set(row.employeeId, [...(leavesBy.get(row.employeeId) ?? []), row]);
    const rulesFor = (code: string, day: string): RuleParams => {
      const match = ruleSets.find(set => set.code === code && dayString(set.effectiveFrom) <= day);
      try { return normalizeRuleParams(match?.params ?? {}); } catch { return normalizeRuleParams({}); }
    };
    const rows: Prisma.AttendanceDayCreateManyInput[] = [];
    const holidaysByPlace = new Map<string, Set<string>>();
    let lockedSkipped = 0;
    for (const employeeId of employeeIds) {
      const profile = profileBy.get(employeeId);
      const zone = profile?.site?.timeZone ?? profile?.timeClock?.timeZone ?? tenantZone;
      const place = placeOfSite(profile?.site), key = placeKey(place);
      if (!holidaysByPlace.has(key)) holidaysByPlace.set(key, holidayDaysAt(holidays, place));
      const holidaySet = holidaysByPlace.get(key)!;
      const plans: DayPlan[] = [];
      for (let day = loadFrom; day <= loadTo; day = addDays(day, 1)) {
        const entry = rosterBy.get(`${employeeId}|${day}`);
        const dayType = entry ? entry.dayType : patternDay(profile?.workPattern ?? '6x1', day, holidaySet.has(day));
        const shiftId = entry ? entry.shiftId : dayType === 'WORK' ? profile?.defaultShiftId ?? null : null;
        const shift = shiftId ? shiftById.get(shiftId) ?? null : null;
        const plan: DayPlan = { workDate: day, dayType: dayType === 'WORK' && !shift ? null : dayType, shift };
        const interval = scheduledInterval(plan, zone);
        const cover = interval ? { start: interval.start.getTime(), end: interval.end.getTime() } : { start: zonedInstant(day, 0, zone).getTime(), end: zonedInstant(addDays(day, 1), 0, zone).getTime() };
        plan.onLeave = (leavesBy.get(employeeId) ?? []).some(leave => leave.startAt.getTime() <= cover.start && leave.endAt.getTime() >= cover.end);
        plans.push(plan);
      }
      const ruleParams = rulesFor(profile?.ruleSetCode ?? 'BR-CLT', to);
      const assigned = assignMarksToDays(marksBy.get(employeeId) ?? [], plans, zone, ruleParams);
      const results: (DayResult & { dayType: RosterKind | null })[] = [];
      let previousLast: Date | null = null;
      for (const plan of plans) {
        if (plan.workDate < lookbackFrom) { const own = assigned.get(plan.workDate); if (own?.length) previousLast = own[own.length - 1]; continue; }
        if (plan.workDate > to) break;
        const result = computeDay(plan, assigned.get(plan.workDate) ?? [], zone, rulesFor(profile?.ruleSetCode ?? 'BR-CLT', plan.workDate), previousLast);
        if (result.lastMarkAt && result.markCount % 2 === 0) previousLast = result.lastMarkAt;
        results.push({ ...result, dayType: plan.dayType });
      }
      const weekly = weeklyViolations(results, ruleParams);
      const planByDay = new Map(plans.map(item => [item.workDate, item]));
      for (const result of results) {
        if (result.workDate < from) continue;
        if (lockedSet.has(`${employeeId}|${result.workDate}`)) { lockedSkipped++; continue; }
        const extra = weekly.get(result.workDate) ?? [];
        const status = extra.length && result.status === 'NORMAL' ? 'IRREGULAR' : result.status;
        const { workDate, dayType, violations, ...minutes } = result;
        rows.push({ ...minutes, tenantId, employeeId, workDate: dateOnly(workDate), dayType, shiftId: planByDay.get(workDate)?.shift ? (rosterBy.get(`${employeeId}|${workDate}`)?.shiftId ?? profile?.defaultShiftId ?? null) : null, status, violations: [...violations, ...extra] as unknown as Prisma.InputJsonValue, computedAt: new Date() });
      }
    }
    await this.prisma.$transaction(async tx => {
      await tx.attendanceDay.deleteMany({ where: { tenantId, employeeId: { in: employeeIds }, locked: false, workDate: { gte: dateOnly(from), lte: dateOnly(to) } } });
      if (rows.length) await tx.attendanceDay.createMany({ data: rows, skipDuplicates: true });
    }, { timeout: 120_000 });
    return { written: rows.length, lockedSkipped };
  }

  // ---------- periods ----------
  async periods(actor: ActorContext) {
    const rows = await this.prisma.attendancePeriod.findMany({ where: { tenantId: actor.tenantId }, orderBy: { startDate: 'desc' }, take: 60 });
    return rows.map(row => ({ ...row, startDate: dayString(row.startDate), endDate: dayString(row.endDate) }));
  }
  async createPeriod(actor: ActorContext, input: PeriodInput) {
    validDay(input.startDate, 'startDate'); validDay(input.endDate, 'endDate');
    if (input.endDate < input.startDate) throw new BadRequestException('Period end must not precede its start');
    if ((dateOnly(input.endDate).getTime() - dateOnly(input.startDate).getTime()) / dayMs > 62) throw new BadRequestException('A period covers at most 62 days');
    return this.prisma.$transaction(async tx => {
      const overlap = await tx.attendancePeriod.findFirst({ where: { tenantId: actor.tenantId, startDate: { lte: dateOnly(input.endDate) }, endDate: { gte: dateOnly(input.startDate) } }, select: { code: true } });
      if (overlap) throw new ConflictException(`Overlaps period ${overlap.code}`);
      const row = await tx.attendancePeriod.create({ data: { tenantId: actor.tenantId, code: input.code, startDate: dateOnly(input.startDate), endDate: dateOnly(input.endDate) } });
      await this.audit(tx, actor, 'time.period.create', 'attendance_period', row.id, input);
      return { ...row, startDate: dayString(row.startDate), endDate: dayString(row.endDate) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  /**
   * OPEN → REVIEW → CLOSED (locks days) → EXPORTED; reopening a closed period unlocks it with a reason. Closing first
   * recomputes the whole period for every active employee, so it never locks results older than the latest marks.
   */
  async transitionPeriod(actor: ActorContext, id: string, target: 'REVIEW' | 'CLOSED' | 'OPEN', input: PeriodTransitionInput) {
    const allowed: Record<string, string[]> = { REVIEW: ['OPEN'], CLOSED: ['OPEN', 'REVIEW'], OPEN: ['REVIEW', 'CLOSED'] };
    if (target === 'OPEN' && !input.reason?.trim()) throw new BadRequestException('Reopening requires a reason');
    if (target === 'CLOSED') {
      const period = await this.prisma.attendancePeriod.findFirst({ where: { tenantId: actor.tenantId, id } });
      if (period && allowed.CLOSED.includes(period.status)) {
        const employees = await this.prisma.employee.findMany({ where: { tenantId: actor.tenantId, status: { in: [...ACTIVE] } }, select: { id: true } });
        await this.computeRange(actor.tenantId, employees.map(row => row.id), dayString(period.startDate), dayString(period.endDate));
      }
    }
    return this.prisma.$transaction(async tx => {
      const period = await tx.attendancePeriod.findFirst({ where: { tenantId: actor.tenantId, id } });
      if (!period) throw new NotFoundException('Period not found');
      if (!allowed[target].includes(period.status)) throw new ConflictException(`Cannot move a ${period.status} period to ${target}`);
      if (target === 'CLOSED' || period.status === 'CLOSED') {
        // The time bank carries balances forward, so periods close in date order and reopen in reverse order.
        const later = await tx.attendancePeriod.findFirst({ where: { tenantId: actor.tenantId, startDate: { gt: period.endDate }, status: { in: ['CLOSED', 'EXPORTED'] } }, select: { code: true } });
        if (later) throw new ConflictException(`Later period ${later.code} is already closed; reopen it first`);
      }
      if (target === 'CLOSED') {
        const pending = await tx.attendanceDay.count({ where: { tenantId: actor.tenantId, workDate: { gte: period.startDate, lte: period.endDate }, status: 'MISSING_MARK' } });
        if (pending) throw new ConflictException(`${pending} day(s) still have missing marks; resolve them before closing`);
        const unmatched = await tx.timeMark.count({ where: { tenantId: actor.tenantId, employeeId: null, markedAt: { gte: new Date(period.startDate.getTime() - dayMs), lt: new Date(period.endDate.getTime() + 2 * dayMs) } } });
        if (unmatched) throw new ConflictException(`${unmatched} device mark(s) in the period match no employee CPF/PIS; register those documents before closing`);
      }
      const claimed = await tx.attendancePeriod.updateMany({ where: { id, version: input.expectedVersion }, data: { status: target, version: { increment: 1 }, ...(target === 'CLOSED' ? { closedAt: new Date(), closedByUserId: actor.userId } : {}) } });
      if (!claimed.count) throw new ConflictException('Period changed; refresh and retry');
      if (target === 'CLOSED' || period.status === 'CLOSED') await tx.attendanceDay.updateMany({ where: { tenantId: actor.tenantId, workDate: { gte: period.startDate, lte: period.endDate } }, data: { locked: target === 'CLOSED' } });
      let bank: { employees: number; entries: number } | { removedEntries: number } | null = null;
      if (target === 'CLOSED') bank = await this.bank.onPeriodClosed(tx, actor, period);
      // Espelho de ponto: everyone with days in the period is asked to confirm or dispute it on the app.
      if (target === 'CLOSED') await notifyTimesheet(tx, actor.tenantId, period, null);
      else if (period.status === 'CLOSED') bank = { removedEntries: await this.bank.onPeriodReopened(tx, actor.tenantId, period.id) };
      await this.audit(tx, actor, `time.period.${target.toLowerCase()}`, 'attendance_period', id, { from: period.status, to: target, reason: input.reason?.trim() ?? null, bank });
      const row = await tx.attendancePeriod.findUniqueOrThrow({ where: { id } });
      return { ...row, startDate: dayString(row.startDate), endDate: dayString(row.endDate), bank };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 180_000 });
  }
  /** Payroll hand-off: per-employee totals. Marks the period EXPORTED when it is closed. */
  async periodSummary(actor: ActorContext, id: string, markExported: boolean) {
    const period = await this.prisma.attendancePeriod.findFirst({ where: { tenantId: actor.tenantId, id } });
    if (!period) throw new NotFoundException('Period not found');
    const scope = await this.scopes.where(actor, 'attendance.export');
    const rows = await this.prisma.attendanceDay.findMany({ where: { tenantId: actor.tenantId, workDate: { gte: period.startDate, lte: period.endDate }, employee: scope }, include: { employee: { select: employeeSelect } }, orderBy: [{ employeeId: 'asc' }, { workDate: 'asc' }] });
    const byEmployee = new Map<string, typeof rows>();
    for (const row of rows) byEmployee.set(row.employeeId, [...(byEmployee.get(row.employeeId) ?? []), row]);
    // Pay vs bank split for everyone (employees without a bank get every overtime minute as payable).
    const plans = await this.bank.planPeriod(this.prisma, actor.tenantId, period, [...byEmployee.keys()], rows);
    const items = [...byEmployee.entries()].map(([employeeId, list]) => {
      const plan = plans.get(employeeId);
      return {
        employee: publicEmployee(list[0].employee), days: list.length, ...summarizePeriod(list.map(row => this.publicDay(row))),
        ruleSetCode: plan?.ruleSetCode ?? 'BR-CLT', premiums: plan?.premiums ?? premiumsFrom(normalizeRuleParams({})),
        timeBankMode: plan?.mode ?? 'NONE', payOvertimeMinutes: plan?.payOvertimeMinutes ?? 0, payOvertimeTier2Minutes: plan?.payOvertimeTier2Minutes ?? 0, payRestDayMinutes: plan?.payRestDayMinutes ?? 0,
        bankedMinutes: plan?.bankedMinutes ?? 0, bankDebitedMinutes: plan?.debitedMinutes ?? 0, bankPayoutMinutes: plan?.expiredPayoutMinutes ?? 0,
        unpaidShortfallMinutes: plan?.uncoveredShortfallMinutes ?? 0, bankBalanceMinutes: plan?.closingBalanceMinutes ?? 0,
      };
    });
    if (markExported) {
      if (period.status !== 'CLOSED' && period.status !== 'EXPORTED') throw new ConflictException('Close the period before exporting it to payroll');
      await this.prisma.$transaction(async tx => {
        await tx.attendancePeriod.updateMany({ where: { id, status: 'CLOSED' }, data: { status: 'EXPORTED', version: { increment: 1 } } });
        await this.audit(tx, actor, 'time.period.export', 'attendance_period', id, { employees: items.length });
      });
    }
    return { period: { ...period, startDate: dayString(period.startDate), endDate: dayString(period.endDate), status: markExported ? 'EXPORTED' : period.status }, items };
  }

  // ---------- AFD of our REP-P (Portaria 671, Anexo V) ----------
  /**
   * AFD for one of our REP-P clocks: only its original records (NSR order). REP-C devices produce their own AFD; the
   * file still has to pass the official MTE validator and be signed (CAdES) before legal use.
   */
  async afd(actor: ActorContext, query: AfdQuery): Promise<{ filename: string; content: string }> {
    validDay(query.from, 'from'); validDay(query.to, 'to');
    if (query.to < query.from) throw new BadRequestException('to must not precede from');
    const clock = await this.prisma.timeClock.findFirst({ where: { tenantId: actor.tenantId, id: query.timeClockId } });
    if (!clock) throw new NotFoundException('Time clock not found');
    if (clock.kind !== 'REP_P') throw new BadRequestException('A REP-C device exports its own AFD; import it instead');
    const marks = await this.prisma.timeMark.findMany({ where: { tenantId: actor.tenantId, timeClockId: clock.id, nsr: { not: null }, source: { in: ['MOBILE', 'WEB', 'KIOSK'] }, markedAt: { gte: zonedInstant(query.from, 0, clock.timeZone), lt: zonedInstant(addDays(query.to, 1), 0, clock.timeZone) } }, select: { nsr: true, markedAt: true, recordedAt: true, online: true, source: true, employee: { select: { timeProfile: { select: { documentNumber: true } } } } }, orderBy: { nsr: 'asc' } });
    const missing = marks.filter(mark => !mark.employee?.timeProfile?.documentNumber).length;
    if (missing) throw new UnprocessableEntityException(`${missing} mark(s) belong to employees without a CPF on their time profile`);
    const content = buildRepPAfd({ employerDocument: clock.employerDocument ?? '', employerName: clock.employerName ?? '', inpiRegistration: clock.inpiRegistration ?? '', zone: clock.timeZone, from: query.from, to: query.to, generatedAt: new Date(), marks: marks.map(mark => ({ nsr: mark.nsr!, markedAt: mark.markedAt, recordedAt: mark.recordedAt, cpf: mark.employee!.timeProfile!.documentNumber!, source: mark.source, online: mark.online })) });
    await this.prisma.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'time.afd.export', resourceType: 'time_clock', resourceId: clock.id, summary: JSON.stringify({ from: query.from, to: query.to, marks: marks.length }) } });
    const owner = (clock.employerDocument ?? '').replace(/\D/g, '') || clock.code;
    return { filename: `AFD${owner}REP_P_${query.from.replace(/-/g, '')}_${query.to.replace(/-/g, '')}.txt`, content };
  }
}
