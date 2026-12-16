import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from '../platform/authorization-policy';
import { EmployeeScopeService } from '../platform/employee-scope.service';
import { PrismaService } from '../prisma.service';
import { KioskInput, KioskMarkInput, KioskPinInput } from './time-clock.dto';
import { markSelect, TimeClockService } from './time-clock.service';

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;
const PIN_FAILURES_BEFORE_LOCK = 5;
const PIN_LOCK_MS = 15 * 60_000;
const KIOSK_FAILURES_PER_WINDOW = 30;
const KIOSK_WINDOW_MS = 10 * 60_000;
const KIOSK_LOCK_MS = 10 * 60_000;
/** One message for unknown employee, missing PIN and wrong PIN, so the kiosk cannot be used to probe numbers. */
const BAD_CREDENTIALS = 'Invalid employee number or PIN';

export const hashKioskToken = (token: string): string => createHash('sha256').update(token, 'utf8').digest('hex');

/** Rejects PINs that are trivially guessed: one repeated digit or a straight run (123456, 987654). */
export function weakPin(pin: string): boolean {
  if (/^(\d)\1+$/.test(pin)) return true;
  const digits = [...pin].map(Number);
  const steps = new Set(digits.slice(1).map((digit, index) => (digit - digits[index] + 10) % 10));
  return steps.size === 1 && (steps.has(1) || steps.has(9));
}

export async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('base64')}$${(await scryptAsync(pin, salt, 32)).toString('base64')}`;
}

export async function verifyPin(pin: string, stored: string | null | undefined): Promise<boolean> {
  const [scheme, salt, hash] = (stored ?? '').split('$');
  if (scheme !== 'scrypt' || !salt || !hash) { await scryptAsync(pin, randomBytes(16), 32); return false; }
  const expected = Buffer.from(hash, 'base64'), actual = await scryptAsync(pin, Buffer.from(salt, 'base64'), expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const publicKiosk = (row: { id: string; code: string; name: string; timeClockId: string; siteId: string | null; active: boolean; lockedUntil: Date | null; lastSeenAt: Date | null; createdAt: Date; version: number }) => ({ id: row.id, code: row.code, name: row.name, timeClockId: row.timeClockId, siteId: row.siteId, active: row.active, lockedUntil: row.lockedUntil?.toISOString() ?? null, lastSeenAt: row.lastSeenAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString(), version: row.version });

/**
 * Shared hub tablets (REP-P kiosk). The device proves itself with a token shown once at registration; each employee
 * proves themselves with employee number and personal PIN. Marks go to the kiosk's REP-P clock, at the kiosk's site.
 */
@Injectable()
export class TimeKioskService {
  constructor(private readonly prisma: PrismaService, private readonly scopes: EmployeeScopeService, private readonly time: TimeClockService) {}

  private tenantWide(actor: ActorContext): void {
    if (!rolesForPermission(actor.roles, 'attendance.manage').some(role => role.dataScope === 'TENANT')) throw new ForbiddenException('Tenant-wide attendance.manage is required');
  }

  async list(actor: ActorContext) {
    const rows = await this.prisma.timeKiosk.findMany({ where: { tenantId: actor.tenantId }, orderBy: { code: 'asc' } });
    return rows.map(publicKiosk);
  }

  /** Registers a kiosk and returns its activation token once; only the hash is stored. */
  async create(actor: ActorContext, input: KioskInput) {
    this.tenantWide(actor);
    const token = `kio_${randomBytes(32).toString('base64url')}`;
    return this.prisma.$transaction(async tx => {
      await this.validateTargets(tx, actor.tenantId, input.timeClockId, input.siteId ?? null);
      try {
        const row = await tx.timeKiosk.create({ data: { tenantId: actor.tenantId, code: input.code.trim(), name: input.name.trim(), timeClockId: input.timeClockId, siteId: input.siteId ?? null, tokenHash: hashKioskToken(token), createdByUserId: actor.userId } });
        await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'time.kiosk.create', resourceType: 'time_kiosk', resourceId: row.id, summary: JSON.stringify({ code: row.code, timeClockId: row.timeClockId, siteId: row.siteId }) } });
        return { kiosk: publicKiosk(row), activationToken: token };
      } catch (error) {
        if ((error as { code?: string }).code === 'P2002') throw new ConflictException('A kiosk with this code already exists');
        throw error;
      }
    });
  }

  /** Issues a new token (the old one stops working at once) and re-enables a deactivated kiosk. */
  async rotate(actor: ActorContext, id: string) {
    this.tenantWide(actor);
    const token = `kio_${randomBytes(32).toString('base64url')}`;
    return this.prisma.$transaction(async tx => {
      const claimed = await tx.timeKiosk.updateMany({ where: { tenantId: actor.tenantId, id }, data: { tokenHash: hashKioskToken(token), active: true, failureCount: 0, failureWindowStart: null, lockedUntil: null, version: { increment: 1 } } });
      if (!claimed.count) throw new NotFoundException('Kiosk not found');
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'time.kiosk.rotate', resourceType: 'time_kiosk', resourceId: id, summary: '{}' } });
      return { kiosk: publicKiosk(await tx.timeKiosk.findUniqueOrThrow({ where: { id } })), activationToken: token };
    });
  }

  async deactivate(actor: ActorContext, id: string) {
    this.tenantWide(actor);
    return this.prisma.$transaction(async tx => {
      const claimed = await tx.timeKiosk.updateMany({ where: { tenantId: actor.tenantId, id, active: true }, data: { active: false, version: { increment: 1 } } });
      if (!claimed.count) throw new NotFoundException('Active kiosk not found');
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'time.kiosk.deactivate', resourceType: 'time_kiosk', resourceId: id, summary: '{}' } });
      return publicKiosk(await tx.timeKiosk.findUniqueOrThrow({ where: { id } }));
    });
  }

  private async validateTargets(db: Prisma.TransactionClient, tenantId: string, timeClockId: string, siteId: string | null): Promise<void> {
    if (!await db.timeClock.findFirst({ where: { tenantId, id: timeClockId, active: true }, select: { id: true } })) throw new BadRequestException('Active time clock not found');
    if (siteId && !await db.attendanceSite.findFirst({ where: { tenantId, id: siteId, active: true }, select: { id: true } })) throw new BadRequestException('Active site not found');
  }

  /** Employee sets or changes their own kiosk PIN. */
  async setMyPin(actor: ActorContext, input: KioskPinInput) {
    if (!actor.employeeId) throw new ForbiddenException('An active linked employee is required');
    if (weakPin(input.pin)) throw new BadRequestException('Choose a PIN that is not a repeated digit or a sequence');
    const hash = await hashPin(input.pin);
    return this.prisma.$transaction(async tx => {
      const existing = await tx.employeeTimeProfile.findFirst({ where: { tenantId: actor.tenantId, employeeId: actor.employeeId! }, select: { id: true } });
      const data = { kioskPinHash: hash, kioskPinFailures: 0, kioskPinLockedUntil: null };
      const row = existing ? await tx.employeeTimeProfile.update({ where: { id: existing.id }, data: { ...data, version: { increment: 1 } } }) : await tx.employeeTimeProfile.create({ data: { tenantId: actor.tenantId, employeeId: actor.employeeId!, ...data } });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'time.kiosk.pin.set', resourceType: 'employee_time_profile', resourceId: row.id, summary: '{}' } });
      return { pinSet: true };
    });
  }

  async myPinStatus(actor: ActorContext) {
    if (!actor.employeeId) return { linked: false, pinSet: false, lockedUntil: null };
    const row = await this.prisma.employeeTimeProfile.findFirst({ where: { tenantId: actor.tenantId, employeeId: actor.employeeId }, select: { kioskPinHash: true, kioskPinLockedUntil: true } });
    return { linked: true, pinSet: !!row?.kioskPinHash, lockedUntil: row?.kioskPinLockedUntil && row.kioskPinLockedUntil > new Date() ? row.kioskPinLockedUntil.toISOString() : null };
  }

  /** Manager clears a forgotten PIN (and its lock); the employee then sets a new one in the app. */
  async resetPin(actor: ActorContext, employeeId: string) {
    return this.prisma.$transaction(async tx => {
      const scope = await this.scopes.where(actor, 'attendance.manage', tx);
      if (!await tx.employee.findFirst({ where: { AND: [scope, { tenantId: actor.tenantId, id: employeeId }] }, select: { id: true } })) throw new NotFoundException('Employee not found in your data scope');
      const claimed = await tx.employeeTimeProfile.updateMany({ where: { tenantId: actor.tenantId, employeeId }, data: { kioskPinHash: null, kioskPinFailures: 0, kioskPinLockedUntil: null, version: { increment: 1 } } });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'time.kiosk.pin.reset', resourceType: 'employee', resourceId: employeeId, summary: JSON.stringify({ profiles: claimed.count }) } });
      return { reset: claimed.count > 0 };
    });
  }

  /** Resolves the device from its token; refuses unknown, deactivated and temporarily locked kiosks. */
  private async device(token: string | undefined) {
    if (!token || token.length > 200) throw new UnauthorizedException('Kiosk token required');
    const kiosk = await this.prisma.timeKiosk.findUnique({ where: { tokenHash: hashKioskToken(token) }, include: { timeClock: { select: { code: true, name: true, employerName: true, timeZone: true, active: true } }, site: { select: { code: true, name: true, timeZone: true } } } });
    if (!kiosk || !kiosk.active) throw new UnauthorizedException('Kiosk is not registered or was deactivated');
    if (kiosk.lockedUntil && kiosk.lockedUntil > new Date()) throw new HttpException('Too many failed attempts on this kiosk; try again later', HttpStatus.TOO_MANY_REQUESTS);
    return kiosk;
  }

  /** What the tablet shows while idle. */
  async kioskInfo(token: string | undefined) {
    const kiosk = await this.device(token);
    await this.prisma.timeKiosk.update({ where: { id: kiosk.id }, data: { lastSeenAt: new Date() } });
    return { code: kiosk.code, name: kiosk.name, clock: { code: kiosk.timeClock.code, name: kiosk.timeClock.name, employerName: kiosk.timeClock.employerName }, site: kiosk.site ? { code: kiosk.site.code, name: kiosk.site.name } : null, timeZone: kiosk.site?.timeZone ?? kiosk.timeClock.timeZone, serverTime: new Date().toISOString() };
  }

  private async kioskFailure(kioskId: string): Promise<void> {
    const now = new Date();
    await this.prisma.$transaction(async tx => {
      const row = await tx.timeKiosk.findUniqueOrThrow({ where: { id: kioskId }, select: { failureCount: true, failureWindowStart: true } });
      const fresh = !row.failureWindowStart || now.getTime() - row.failureWindowStart.getTime() > KIOSK_WINDOW_MS;
      const count = fresh ? 1 : row.failureCount + 1;
      await tx.timeKiosk.update({ where: { id: kioskId }, data: { failureCount: count, failureWindowStart: fresh ? now : row.failureWindowStart, ...(count >= KIOSK_FAILURES_PER_WINDOW ? { lockedUntil: new Date(now.getTime() + KIOSK_LOCK_MS), failureCount: 0, failureWindowStart: null } : {}) } });
    });
  }

  /** A mark from the kiosk: online only (the PIN cannot be checked offline), server time, the kiosk's clock and site. */
  async mark(token: string | undefined, input: KioskMarkInput) {
    const kiosk = await this.device(token);
    const tenantId = kiosk.tenantId, key = input.idempotencyKey.toLowerCase();
    const employee = await this.prisma.employee.findFirst({ where: { tenantId, employeeNo: input.employeeNo.trim(), status: { in: ['ACTIVE', 'PENDING_EXIT'] } }, select: { id: true, userId: true, fullName: true, timeProfile: { select: { id: true, kioskPinHash: true, kioskPinFailures: true, kioskPinLockedUntil: true } } } });
    const profile = employee?.timeProfile ?? null;
    if (profile?.kioskPinLockedUntil && profile.kioskPinLockedUntil > new Date()) throw new HttpException('PIN locked after repeated failures; try again later or ask your manager to reset it', HttpStatus.TOO_MANY_REQUESTS);
    const valid = await verifyPin(input.pin, profile?.kioskPinHash);
    if (!employee || !profile || !valid) {
      await this.kioskFailure(kiosk.id);
      if (profile) {
        const failures = profile.kioskPinFailures + 1;
        await this.prisma.employeeTimeProfile.update({ where: { id: profile.id }, data: failures >= PIN_FAILURES_BEFORE_LOCK ? { kioskPinFailures: 0, kioskPinLockedUntil: new Date(Date.now() + PIN_LOCK_MS) } : { kioskPinFailures: failures } });
      }
      throw new UnauthorizedException(BAD_CREDENTIALS);
    }
    // The mark is the employee's own act; employees without an app account are recorded under the kiosk's registrar.
    const actor: ActorContext = { userId: employee.userId ?? kiosk.createdByUserId, tenantId, displayName: employee.fullName, employeeId: employee.id, orgUnitId: null, permissionCodes: [], roles: [] };
    const work = () => this.prisma.$transaction(async tx => {
      const prior = await tx.timeMark.findFirst({ where: { tenantId, employeeId: employee.id, idempotencyKey: key }, select: markSelect });
      if (prior) return this.time.receipt(tx, prior);
      if (profile.kioskPinFailures) await tx.employeeTimeProfile.update({ where: { id: profile.id }, data: { kioskPinFailures: 0 } });
      const row = await this.time.appendMark(tx, actor, employee.id, { markedAt: new Date(), source: 'KIOSK', online: true, latitude: null, longitude: null, accuracyMeters: null, deviceId: `kiosk:${kiosk.code}`, idempotencyKey: key, reason: null, geofenceMode: 'OFF', fieldWork: true, siteIds: [], clockId: kiosk.timeClockId, fixedSiteId: kiosk.siteId });
      await tx.timeKiosk.update({ where: { id: kiosk.id }, data: { lastSeenAt: new Date() } });
      return this.time.receipt(tx, row);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    try { return await work(); } catch (error) {
      if ((error as { code?: string }).code === 'P2002') return work();
      throw error;
    }
  }
}
