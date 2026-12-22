import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from '../platform/authorization-policy';
import { PrismaService } from '../prisma.service';
import { TimeClockService } from './time-clock.service';
import { TOTVS_TOTALS, TotvsLayout, totvsFile } from './totvs-export';

import { PayrollLayoutInput } from './time-clock.dto';
const CODE = /^[A-Za-z0-9]{1,10}$/;

/** Hand-off of a closed attendance period to an external TOTVS payroll. */
@Injectable()
export class TimeTotvsService {
  constructor(private readonly prisma: PrismaService, private readonly time: TimeClockService) {}

  async layout(actor: ActorContext) {
    const row = await this.prisma.timePayrollLayout.findUnique({ where: { tenantId: actor.tenantId } });
    return { system: row?.system ?? 'PROTHEUS', codes: (row?.codes ?? {}) as Record<string, string>, branches: (row?.branches ?? {}) as Record<string, string>, defaultBranch: row?.defaultBranch ?? '01', hoursFormat: row?.hoursFormat ?? 'DECIMAL', version: row?.version ?? 0, totals: TOTVS_TOTALS };
  }

  async saveLayout(actor: ActorContext, input: PayrollLayoutInput) {
    if (!rolesForPermission(actor.roles, 'attendance.manage').some(role => role.dataScope === 'TENANT')) throw new ForbiddenException('Tenant-wide attendance.manage is required');
    const unknown = Object.keys(input.codes).find(key => !(key in TOTVS_TOTALS));
    if (unknown) throw new BadRequestException(`Unknown total ${unknown}`);
    if ([...Object.values(input.codes), ...Object.values(input.branches ?? {})].some(value => typeof value !== 'string')) throw new BadRequestException('Codes must be text');
    const codes: Record<string, string> = Object.fromEntries(Object.entries(input.codes).map(([key, code]) => [key, code.trim()]).filter(([, code]) => code));
    const branches: Record<string, string> = Object.fromEntries(Object.entries(input.branches ?? {}).map(([unit, branch]) => [unit.trim(), branch.trim()]).filter(([unit, branch]) => unit && branch));
    if ([...Object.values(codes), ...Object.values(branches), input.defaultBranch ?? '01'].some(value => !CODE.test(value))) throw new BadRequestException('Event and branch codes are 1-10 letters or digits');
    const data = { system: input.system, codes, branches, defaultBranch: input.defaultBranch ?? '01', hoursFormat: input.hoursFormat ?? 'DECIMAL' };
    await this.prisma.$transaction(async tx => {
      const current = await tx.timePayrollLayout.findUnique({ where: { tenantId: actor.tenantId }, select: { version: true } });
      if ((current?.version ?? 0) !== (input.expectedVersion ?? current?.version ?? 0)) throw new ConflictException('The layout changed; reload it');
      if (current) await tx.timePayrollLayout.update({ where: { tenantId: actor.tenantId }, data: { ...data, version: { increment: 1 } } });
      else await tx.timePayrollLayout.create({ data: { tenantId: actor.tenantId, ...data } });
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'time.payroll_layout.save', resourceType: 'time_payroll_layout', resourceId: actor.tenantId, summary: JSON.stringify(data) } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return this.layout(actor);
  }

  /** The TOTVS import file of a closed period; exporting marks the period EXPORTED. Refused while totals are unmapped. */
  async export(actor: ActorContext, periodId: string): Promise<{ filename: string; content: string; lines: number }> {
    const layout = await this.layout(actor);
    const { period, items } = await this.time.periodSummary(actor, periodId, false);
    if (period.status !== 'CLOSED' && period.status !== 'EXPORTED') throw new ConflictException('Close the period before exporting it to payroll');
    const employees = await this.prisma.employee.findMany({ where: { tenantId: actor.tenantId, id: { in: items.map(item => item.employee.id) } }, select: { id: true, orgUnitId: true } });
    const units = new Map((await this.prisma.orgUnit.findMany({ where: { tenantId: actor.tenantId }, select: { id: true, parentId: true, code: true } })).map(unit => [unit.id, unit]));
    const chain = (id: string | null): string[] => { const codes: string[] = []; for (let unit = id ? units.get(id) : undefined; unit && codes.length < 50; unit = unit.parentId ? units.get(unit.parentId) : undefined) codes.push(unit.code); return codes; };
    const orgOf = new Map(employees.map(row => [row.id, row.orgUnitId]));
    const file = totvsFile(items.map(item => ({ ...item, employeeNo: item.employee.employeeNo, orgUnitCodes: chain(orgOf.get(item.employee.id) ?? null) })), layout as TotvsLayout, period.endDate);
    if (file.unmapped.length) throw new BadRequestException(`Map these totals to TOTVS event codes first: ${file.unmapped.join(', ')}`);
    await this.time.periodSummary(actor, periodId, true);
    return { filename: `totvs-${layout.system.toLowerCase()}-${period.code}.txt`, content: file.content, lines: file.lines };
  }
}
