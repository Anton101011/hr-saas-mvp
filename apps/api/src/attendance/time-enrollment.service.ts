import { BadRequestException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from '../platform/authorization-policy';
import { PrismaService } from '../prisma.service';
import { localDate } from './time-engine';

export interface RosterUser { cpf: string; pis: string | null; name: string; registration: string; photo: string | null }
export interface DeviceRoster { clockCode: string; lastNsr: number; generatedAt: string; users: RosterUser[]; missingCpf: { registration: string; name: string }[] }

const MAX_PHOTO_BYTES = 1_000_000;
const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

/**
 * Who belongs on each REP-C device, derived live from the org chart: a device bound to a branch enrolls the employees
 * of that branch and of its sub-units that have no device of their own. Hiring, a transfer or an exit changes the
 * employee's org unit or status, so the next roster the device's agent pulls already reflects it; nothing to keep in
 * sync. The agent adds, updates and removes users on the device to match, and uploads the device's AFD.
 */
@Injectable()
export class TimeEnrollmentService {
  constructor(private readonly prisma: PrismaService) {}

  async roster(token: string | undefined): Promise<DeviceRoster> {
    const device = await this.device(token);
    const { users, missing } = await this.enrolled(device);
    await this.prisma.timeClock.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } });
    return { clockCode: device.code, lastNsr: device.lastNsr, generatedAt: new Date().toISOString(), users, missingCpf: missing };
  }

  /** The face photo of an employee enrolled on the calling device, base64 JPEG. */
  async photo(token: string | undefined, cpf: string): Promise<{ cpf: string; sha256: string; jpeg: string }> {
    if (!/^\d{11}$/.test(cpf)) throw new BadRequestException('CPF must be 11 digits');
    const device = await this.device(token);
    const employeeId = (await this.enrolled(device)).ids.get(cpf);
    const row = employeeId ? await this.prisma.employeeFacePhoto.findFirst({ where: { tenantId: device.tenantId, employeeId }, select: { image: true, sha256: true } }) : null;
    if (!row) throw new NotFoundException('No photo for this CPF on this device');
    return { cpf, sha256: row.sha256, jpeg: Buffer.from(row.image).toString('base64') };
  }

  /** HR (tenant-wide attendance.manage) or the employee themself; the employee's consent is required (LGPD art. 11). */
  async savePhoto(actor: ActorContext, employeeId: string, input: { jpeg: string; consent: boolean }): Promise<{ sha256: string; bytes: number }> {
    this.allowed(actor, employeeId);
    if (input.consent !== true) throw new BadRequestException('The employee must consent to the use of their face photo');
    const image = Buffer.from(input.jpeg, 'base64');
    if (image.length < 1000 || image.length > MAX_PHOTO_BYTES || image[0] !== 0xff || image[1] !== 0xd8 || image[2] !== 0xff) throw new BadRequestException('Send a JPEG photo of at most 1 MB');
    if (!await this.prisma.employee.findFirst({ where: { tenantId: actor.tenantId, id: employeeId }, select: { id: true } })) throw new NotFoundException('Employee not found');
    const sha256 = createHash('sha256').update(image).digest('hex'), now = new Date();
    await this.prisma.$transaction(async tx => {
      await tx.employeeFacePhoto.upsert({ where: { tenantId_employeeId: { tenantId: actor.tenantId, employeeId } }, create: { tenantId: actor.tenantId, employeeId, image, sha256, consentAt: now, uploadedByUserId: actor.userId }, update: { image, sha256, consentAt: now, uploadedByUserId: actor.userId } });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'time.face_photo.save', resourceType: 'employee', resourceId: employeeId, summary: JSON.stringify({ sha256, bytes: image.length }) } });
    });
    return { sha256, bytes: image.length };
  }

  /** Withdrawn consent or erasure: the devices drop the photo on their next sync. */
  async deletePhoto(actor: ActorContext, employeeId: string): Promise<{ deleted: boolean }> {
    this.allowed(actor, employeeId);
    const deleted = await this.prisma.$transaction(async tx => {
      const { count } = await tx.employeeFacePhoto.deleteMany({ where: { tenantId: actor.tenantId, employeeId } });
      if (count) await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'time.face_photo.delete', resourceType: 'employee', resourceId: employeeId, summary: '{}' } });
      return count > 0;
    });
    return { deleted };
  }

  private allowed(actor: ActorContext, employeeId: string): void {
    if (actor.employeeId === employeeId) return;
    if (!rolesForPermission(actor.roles, 'attendance.manage').some(role => role.dataScope === 'TENANT')) throw new ForbiddenException('Tenant-wide attendance.manage is required');
  }

  private async device(token: string | undefined) {
    if (!token || token.length < 32) throw new UnauthorizedException('Device token required');
    const device = await this.prisma.timeClock.findFirst({ where: { pushTokenHash: hashToken(token), kind: 'REP_C' }, select: { id: true, tenantId: true, code: true, orgUnitId: true, timeZone: true, lastNsr: true, active: true } });
    if (!device?.active) throw new UnauthorizedException('Unknown or inactive device');
    return device;
  }

  private async enrolled(device: { tenantId: string; orgUnitId: string | null; timeZone: string }) {
    const users: RosterUser[] = [], missing: DeviceRoster['missingCpf'] = [], ids = new Map<string, string>();
    if (!device.orgUnitId) return { users, missing, ids };
    const tenantId = device.tenantId;
    const [units, branches] = await Promise.all([
      this.prisma.orgUnit.findMany({ where: { tenantId }, select: { id: true, parentId: true } }),
      this.prisma.timeClock.findMany({ where: { tenantId, kind: 'REP_C', active: true, orgUnitId: { not: null } }, select: { orgUnitId: true } }),
    ]);
    // The branch and its sub-units, stopping at sub-units that have devices of their own.
    const withDevices = new Set(branches.map(row => row.orgUnitId!)), children = new Map<string, string[]>();
    for (const unit of units) if (unit.parentId) children.set(unit.parentId, [...(children.get(unit.parentId) ?? []), unit.id]);
    const scope = new Set([device.orgUnitId]), queue = [device.orgUnitId];
    while (queue.length) for (const child of children.get(queue.pop()!) ?? []) if (!withDevices.has(child) && !scope.has(child)) { scope.add(child); queue.push(child); }
    // New hires are enrolled from the day before they start, so they can mark on their first day.
    const tomorrow = localDate(new Date(Date.now() + 86_400_000), device.timeZone);
    const employees = await this.prisma.employee.findMany({
      where: { tenantId, orgUnitId: { in: [...scope] }, OR: [{ status: { in: ['ACTIVE', 'PENDING_EXIT'] } }, { status: 'PRE_ONBOARDING', hireDate: { lte: new Date(`${tomorrow}T00:00:00Z`) } }] },
      select: { id: true, employeeNo: true, fullName: true, timeProfile: { select: { documentNumber: true, pisNumber: true } }, facePhoto: { select: { sha256: true } } },
      orderBy: { employeeNo: 'asc' },
    });
    for (const employee of employees) {
      const cpf = employee.timeProfile?.documentNumber?.replace(/\D/g, '') ?? '';
      if (cpf.length !== 11 || ids.has(cpf)) { missing.push({ registration: employee.employeeNo, name: employee.fullName }); continue; }
      ids.set(cpf, employee.id);
      users.push({ cpf, pis: employee.timeProfile?.pisNumber ?? null, name: employee.fullName, registration: employee.employeeNo, photo: employee.facePhoto?.sha256 ?? null });
    }
    return { users, missing, ids };
  }
}
