import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { isUUID } from 'class-validator';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from '../platform/authorization-policy';
import { effectiveAt } from '../platform/effective-period';
import { atTime } from '../platform/organization-temporal-policy';
import { parseSnapshotTime } from '../platform/position-ledger.service';
import { PrismaService } from '../prisma.service';

type Tx = Prisma.TransactionClient;
type Item = { costCenterId: string; basisPoints: number };
type Allocation = Prisma.EmployeeCostAllocationGetPayload<{ include: { lines: true } }>;

export function validateCostAllocationPayload(p: Record<string, unknown>): Item[] {
  if (!Array.isArray(p.items) || p.items.length < 1 || p.items.length > 20) throw new BadRequestException('Provide 1 to 20 cost centers');
  const ids = new Set<string>();
  let sum = 0;
  const items = p.items.map(value => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException('Invalid cost allocation item');
    const item = value as Record<string, unknown>;
    if (Object.keys(item).some(key => !['costCenterId', 'basisPoints'].includes(key)) || typeof item.costCenterId !== 'string' || !isUUID(item.costCenterId, '4') || typeof item.basisPoints !== 'number' || !Number.isInteger(item.basisPoints) || item.basisPoints < 1 || item.basisPoints > 10000) {
      throw new BadRequestException('Each item requires a cost center UUID and integer basis points from 1 to 10000');
    }
    const id = item.costCenterId.toLowerCase();
    if (ids.has(id)) throw new BadRequestException('Cost centers must be unique');
    ids.add(id); sum += item.basisPoints;
    return { costCenterId: id, basisPoints: item.basisPoints };
  });
  if (sum !== 10000) throw new BadRequestException('Cost allocation must total 10000 basis points');
  return items;
}

export async function costAllocationBase(tx: Tx, tenantId: string, employeeId: string): Promise<{ id: string }> {
  const profile = await tx.employeeCostAllocationProfile.findFirst({ where: { tenantId, employeeId } });
  return { id: `${profile?.id ?? 'none'}:${profile?.revision ?? 0}` };
}

export async function publishCostAllocation(tx: Tx, actor: ActorContext, employeeId: string, p: Record<string, unknown>, at: Date, reason: string, changeId: string) {
  const items = validateCostAllocationPayload(p);
  const employee = await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: employeeId }, select: { id: true, status: true } });
  if (!employee) throw new NotFoundException('Employee not found');
  if (['SEPARATED', 'CANCELLED'].includes(employee.status)) throw new ConflictException('Available employment is required');
  const before = await tx.employeeCostAllocationProfile.findFirst({ where: { tenantId: actor.tenantId, employeeId } });
  if (p._baseVersionId !== undefined && p._baseVersionId !== `${before?.id ?? 'none'}:${before?.revision ?? 0}`) throw new ConflictException('Cost allocation changed; refresh and resubmit');
  const centers = await tx.costCenter.findMany({ where: { tenantId: actor.tenantId, id: { in: items.map(item => item.costCenterId) }, active: true }, select: { id: true, code: true, name: true } });
  const centerMap = new Map(centers.map(center => [center.id, center]));
  if (items.some(item => !centerMap.has(item.costCenterId))) throw new ConflictException('Active tenant cost centers are required');
  const profile = await tx.employeeCostAllocationProfile.upsert({
    where: { tenantId_employeeId: { tenantId: actor.tenantId, employeeId } },
    create: { tenantId: actor.tenantId, employeeId }, update: {},
  });
  const claimed = await tx.employeeCostAllocationProfile.updateMany({ where: { tenantId: actor.tenantId, id: profile.id, revision: profile.revision }, data: { revision: { increment: 1 } } });
  if (!claimed.count) throw new ConflictException('Cost allocation changed; refresh and resubmit');
  const rows = await tx.employeeCostAllocation.findMany({ where: { tenantId: actor.tenantId, employeeId, cancelledAt: null }, orderBy: [{ validFrom: 'asc' }, { id: 'asc' }] });
  const source = rows.find(row => atTime(row, at));
  const next = rows.filter(row => row.validFrom > at).sort((a, b) => a.validFrom.getTime() - b.validFrom.getTime())[0];
  const validTo = source ? source.validTo : next?.validFrom ?? null;
  if (source) {
    const closed = await tx.employeeCostAllocation.updateMany({ where: { tenantId: actor.tenantId, id: source.id, cancelledAt: null }, data: source.validFrom.getTime() === at.getTime() ? { cancelledAt: new Date() } : { validTo: at } });
    if (!closed.count) throw new ConflictException('Cost allocation changed; refresh and resubmit');
  }
  return tx.employeeCostAllocation.create({ data: {
    tenantId: actor.tenantId, profileId: profile.id, employeeId, versionNo: profile.revision + 1, changeId, validFrom: at, validTo, reason,
    lines: { create: items.map((item): Prisma.EmployeeCostAllocationLineUncheckedCreateWithoutAllocationInput => {
      const center = centerMap.get(item.costCenterId)!;
      return { costCenterId: item.costCenterId, basisPoints: item.basisPoints, codeSnapshot: center.code, nameSnapshot: center.name };
    }) },
  }, include: { lines: true } });
}

export async function endCostAllocations(tx: Tx, tenantId: string, employeeId: string, at: Date): Promise<void> {
  await tx.employeeCostAllocation.updateMany({ where: { tenantId, employeeId, cancelledAt: null, validFrom: { gte: at } }, data: { cancelledAt: at } });
  await tx.employeeCostAllocation.updateMany({ where: { tenantId, employeeId, cancelledAt: null, validFrom: { lt: at }, OR: [{ validTo: null }, { validTo: { gt: at } }] }, data: { validTo: at } });
  await tx.employeeCostAllocationProfile.updateMany({ where: { tenantId, employeeId }, data: { revision: { increment: 1 } } });
}

function record(row: Allocation) {
  return {
    id: row.id, versionNo: row.versionNo, validFrom: row.validFrom.toISOString(), validTo: row.validTo?.toISOString() ?? null, cancelledAt: row.cancelledAt?.toISOString() ?? null,
    items: row.lines.map(line => ({ costCenterId: line.costCenterId, code: line.codeSnapshot, name: line.nameSnapshot, basisPoints: line.basisPoints })).sort((a, b) => a.code.localeCompare(b.code) || a.costCenterId.localeCompare(b.costCenterId)),
  };
}

@Injectable()
export class CostAllocationService {
  constructor(private readonly prisma: PrismaService) {}

  async list(actor: ActorContext, employeeId: string, asOf?: string) {
    if (!rolesForPermission(actor.roles, 'organization.read').some(role => role.dataScope === 'TENANT')) throw new ForbiddenException('Tenant-wide organization.read is required');
    const at = parseSnapshotTime(asOf);
    return this.prisma.$transaction(async tx => {
      if (!await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: employeeId }, select: { id: true } })) throw new NotFoundException('Employee not found');
      const [profile, history] = await Promise.all([
        tx.employeeCostAllocationProfile.findFirst({ where: { tenantId: actor.tenantId, employeeId } }),
        tx.employeeCostAllocation.findMany({ where: { tenantId: actor.tenantId, employeeId }, include: { lines: true }, orderBy: [{ validFrom: 'desc' }, { id: 'asc' }] }),
      ]);
      const current = history.find(row => atTime(row, at));
      return { employeeId, timelineVersion: profile?.revision ?? 0, asOf: at.toISOString(), state: current ? 'CONFIGURED' as const : 'UNCONFIGURED' as const, metadataScope: 'CONFIGURATION_SNAPSHOT' as const, allocation: current ? record(current) : null, history: history.map(record) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async self(actor: ActorContext) {
    const at = new Date();
    const base = { linked: !!actor.employeeId, asOf: at.toISOString(), metadataScope: 'CONFIGURATION_SNAPSHOT' as const };
    const employeeId = actor.employeeId;
    if (!employeeId) return { ...base, state: 'UNCONFIGURED' as const, allocation: null };
    return this.prisma.$transaction(async tx => {
      const current = await tx.employeeCostAllocation.findFirst({ where: { tenantId: actor.tenantId, employeeId, cancelledAt: null, ...effectiveAt(at) }, include: { lines: true } });
      return { ...base, state: current ? 'CONFIGURED' as const : 'UNCONFIGURED' as const, allocation: current ? record(current) : null };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
