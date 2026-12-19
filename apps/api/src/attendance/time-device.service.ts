import { BadRequestException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from '../platform/authorization-policy';
import { PrismaService } from '../prisma.service';
import { AfdIssue, AfdRead, parseAfd, readAfdHeader } from './afd';
import { DeviceAfdImportInput, DevicePushInput } from './time-clock.dto';
import { TimeClockService } from './time-clock.service';
import { localDate } from './time-engine';

type Device = { id: string; tenantId: string; code: string; kind: string; serialNumber: string | null; employerDocument: string | null; timeZone: string; lastNsr: number; active: boolean };
const FUTURE_SKEW_MS = 5 * 60_000;
const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');
const deviceSelect = { id: true, tenantId: true, code: true, kind: true, serialNumber: true, employerDocument: true, timeZone: true, lastNsr: true, active: true } as const;

export interface IngestResult {
  clockCode: string; format: string | null; records: number; marks: number; inserted: number; duplicates: number;
  conflicts: number[]; unmatchedDocuments: number; rejected: AfdIssue[]; warnings: { code: string; count?: number; from?: number; to?: number }[]; recomputedDays: number;
}

/**
 * REP-C time clocks (any brand): marks arrive as AFD records, either the device's AFD file uploaded by HR or AFD
 * lines pushed by the device / its on-site agent. One path for both, idempotent on (device, NSR): re-sending the
 * same file is harmless, and a different record under a known NSR is reported as a conflict, never overwritten.
 */
@Injectable()
export class TimeDeviceService {
  constructor(private readonly prisma: PrismaService, private readonly time: TimeClockService) {}

  /** HR uploads a device AFD; the header's serial number and CNPJ pick and check the device. */
  async importAfd(actor: ActorContext, input: DeviceAfdImportInput): Promise<IngestResult> {
    if (!rolesForPermission(actor.roles, 'attendance.manage').some(role => role.dataScope === 'TENANT')) throw new ForbiddenException('Tenant-wide attendance.manage is required');
    const header = readAfdHeader(input.content);
    const device = await this.prisma.timeClock.findFirst({ where: { tenantId: actor.tenantId, kind: 'REP_C', ...(input.timeClockId ? { id: input.timeClockId } : header ? { serialNumber: header.serialNumber } : { id: '00000000-0000-0000-0000-000000000000' }) }, select: deviceSelect });
    if (!device) throw new NotFoundException(header ? `No REP-C device registered with serial ${header.serialNumber}` : 'The file has no AFD header; choose the device');
    if (header && header.serialNumber !== device.serialNumber) throw new BadRequestException(`The file belongs to device ${header.serialNumber}, not ${device.serialNumber}`);
    if (header && device.employerDocument && header.employerDocument !== device.employerDocument) throw new BadRequestException(`The file's employer ${header.employerDocument} differs from the device's ${device.employerDocument}`);
    return this.ingest(device, parseAfd(input.content, device.timeZone), actor.userId, 'FILE');
  }

  /** A device or its agent pushes AFD records, authenticated by its token (shown once at issue). */
  async push(token: string | undefined, input: DevicePushInput): Promise<IngestResult> {
    if (!token || token.length < 32) throw new UnauthorizedException('Device token required');
    const device = await this.prisma.timeClock.findFirst({ where: { pushTokenHash: hashToken(token), kind: 'REP_C' }, select: deviceSelect });
    if (!device?.active) throw new UnauthorizedException('Unknown or inactive device');
    return this.ingest(device, parseAfd(input.records.join('\n'), device.timeZone), null, 'PUSH');
  }

  async issueToken(actor: ActorContext, id: string): Promise<{ clockCode: string; token: string }> {
    if (!rolesForPermission(actor.roles, 'attendance.manage').some(role => role.dataScope === 'TENANT')) throw new ForbiddenException('Tenant-wide attendance.manage is required');
    const token = randomBytes(32).toString('base64url');
    return this.prisma.$transaction(async tx => {
      const device = await tx.timeClock.findFirst({ where: { tenantId: actor.tenantId, id, kind: 'REP_C' }, select: { code: true } });
      if (!device) throw new NotFoundException('REP-C device not found');
      await tx.timeClock.update({ where: { id }, data: { pushTokenHash: hashToken(token) } });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'time.device.token', resourceType: 'time_clock', resourceId: id, summary: JSON.stringify({ code: device.code }) } });
      return { clockCode: device.code, token };
    });
  }

  private async ingest(device: Device, read: AfdRead, actorUserId: string | null, via: 'FILE' | 'PUSH'): Promise<IngestResult> {
    const tenantId = device.tenantId, now = Date.now();
    // A break in the file's NSR sequence is reported, but its marks are still evidence and are kept.
    const sequence = read.errors.filter(issue => issue.code === 'NSR_GAP' || issue.code === 'NSR_ORDER');
    const rejected = read.errors.filter(issue => !sequence.includes(issue));
    const warnings: IngestResult['warnings'] = [];
    if (sequence.length) warnings.push({ code: 'NSR_SEQUENCE', count: sequence.length });
    if (read.warnings.length) warnings.push({ code: 'CRC_MISMATCH', count: read.warnings.length });
    const marks = read.marks.filter(mark => {
      if (mark.markedAt.getTime() <= now + FUTURE_SKEW_MS) return true;
      rejected.push({ line: mark.line, code: 'BAD_DATE' });
      return false;
    });
    // A known NSR with the same content is a re-send; with different content it is a conflict (possible tampering).
    const known = new Map((await this.prisma.timeMark.findMany({ where: { tenantId, timeClockId: device.id, nsr: { in: marks.map(mark => mark.nsr) } }, select: { nsr: true, hash: true, markedAt: true, document: true } })).map(row => [row.nsr!, row]));
    const conflicts: number[] = [];
    let duplicates = 0;
    const fresh = marks.filter(mark => {
      const prior = known.get(mark.nsr);
      if (!prior) return true;
      if (prior.hash === mark.hash || (prior.markedAt.getTime() === mark.markedAt.getTime() && prior.document === mark.document)) duplicates++;
      else conflicts.push(mark.nsr);
      return false;
    });
    const cpfs = [...new Set(fresh.filter(mark => mark.format === '671').map(mark => mark.document))], pis = [...new Set(fresh.filter(mark => mark.format === '1510').map(mark => mark.document))];
    const profiles = await this.prisma.employeeTimeProfile.findMany({ where: { tenantId, OR: [{ documentNumber: { in: cpfs } }, { pisNumber: { in: pis } }] }, select: { employeeId: true, documentNumber: true, pisNumber: true } });
    const byCpf = new Map(profiles.filter(row => row.documentNumber).map(row => [row.documentNumber!, row.employeeId])), byPis = new Map(profiles.filter(row => row.pisNumber).map(row => [row.pisNumber!, row.employeeId]));
    const recordedAt = new Date();
    const rows = fresh.map(mark => {
      const employeeId = (mark.format === '671' ? byCpf : byPis).get(mark.document) ?? null;
      return { tenantId, employeeId, timeClockId: device.id, nsr: mark.nsr, document: mark.document, markedAt: mark.markedAt, recordedAt, timeZone: device.timeZone, source: 'DEVICE' as const, online: via === 'PUSH', warnings: employeeId ? [] : ['UNKNOWN_EMPLOYEE'], idempotencyKey: `device:${device.id}:${mark.nsr}`, prevHash: '', hash: mark.hash, createdByUserId: actorUserId ?? undefined };
    });
    const unmatched = new Set(rows.filter(row => !row.employeeId).map(row => row.document)).size;
    if (read.firstNsr !== null && device.lastNsr > 0 && read.firstNsr > device.lastNsr + 1) warnings.push({ code: 'NSR_GAP', from: device.lastNsr + 1, to: read.firstNsr - 1 });
    const inserted = await this.prisma.$transaction(async tx => {
      const count = rows.length ? (await tx.timeMark.createMany({ data: rows, skipDuplicates: true })).count : 0;
      await tx.$executeRaw`UPDATE "TimeClock" SET "lastNsr" = GREATEST("lastNsr", ${read.lastNsr ?? 0}), "lastSeenAt" = now() WHERE "id" = ${device.id}::uuid`;
      // A push has no user session: it is attributed to whoever issued the device's token.
      const actor = actorUserId ?? (await tx.auditLog.findFirst({ where: { tenantId, action: 'time.device.token', resourceId: device.id }, orderBy: { createdAt: 'desc' }, select: { actorUserId: true } }))?.actorUserId;
      if (actor) await tx.auditLog.create({ data: { tenantId, actorUserId: actor, action: `time.device.${via === 'FILE' ? 'import' : 'push'}`, resourceType: 'time_clock', resourceId: device.id, summary: JSON.stringify({ records: read.records, marks: marks.length, inserted: count, duplicates, conflicts: conflicts.length, unmatched, rejected: rejected.length, firstNsr: read.firstNsr, lastNsr: read.lastNsr }) } });
      return count;
    }, { timeout: 120_000 });
    if (inserted < rows.length) duplicates += rows.length - inserted;
    // Marks in a closed period are stored as evidence but leave its locked days untouched.
    const matched = rows.filter(row => row.employeeId);
    const lockedDays = new Set<string>();
    for (const period of await this.prisma.attendancePeriod.findMany({ where: { tenantId, status: { in: ['CLOSED', 'EXPORTED'] } }, select: { startDate: true, endDate: true } })) {
      const from = period.startDate.toISOString().slice(0, 10), to = period.endDate.toISOString().slice(0, 10);
      for (const row of matched) { const day = localDate(row.markedAt, row.timeZone); if (day >= from && day <= to) lockedDays.add(`${row.employeeId}|${day}`); }
    }
    if (lockedDays.size) warnings.push({ code: 'CLOSED_PERIOD', count: lockedDays.size });
    const recomputedDays = await this.time.refresh(tenantId, [...new Set(matched.map(row => row.employeeId!))], matched.map(row => row.markedAt));
    return { clockCode: device.code, format: read.marks[0]?.format ?? read.header?.format ?? null, records: read.records, marks: marks.length, inserted, duplicates, conflicts, unmatchedDocuments: unmatched, rejected: rejected.slice(0, 200), warnings, recomputedDays };
  }
}
