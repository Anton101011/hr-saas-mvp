import { OrganizationCapacityService } from './organization-capacity.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { isISO8601 } from 'class-validator';
import { capacityViolation, peakHeadcount, PositionLoad } from './position-ledger-policy';

export { effectiveAt } from './effective-period';
import { effectiveAt } from './effective-period';
export const overlaps = (from: Date, to: Date | null) => ({ ...(to ? { validFrom: { lt: to } } : {}), OR: [{ validTo: null }, { validTo: { gt: from } }] });
export const fteUnits = (value: Prisma.Decimal | number) => Math.round(Number(value) * 1000);
export function parseSnapshotTime(value?: string): Date {
  if (!value) return new Date();
  if (!isISO8601(value, { strict: true, strictSeparator: true }) || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) throw new BadRequestException('asOf must be a valid ISO timestamp with timezone');
  return new Date(value);
}

type PositionRow = Prisma.PositionGetPayload<object>;
export type PositionSnapshot = PositionRow & {
  gradeId: string | null; costCenterId: string | null;
  orgUnit: Prisma.OrgUnitGetPayload<object>;
  job: { id: string; code: string; title: string; description: string; active: boolean } | null;
  versionId: string; jobVersionId: string | null; validFrom: Date; validTo: Date | null; allowMultipleHolders: boolean;
  capacityId: string; approvedHc: number; approvedFte: number;
};
type HeadcountLoad = Pick<PositionLoad, 'validFrom' | 'validTo' | 'hc'> & { positionId: string };
type SnapshotParts = {
  position: PositionRow;
  version: Prisma.PositionVersionGetPayload<{ include: { orgUnit: true } }>;
  capacity: Prisma.PositionCapacityGetPayload<object>;
  orgVersion: Prisma.OrgUnitVersionGetPayload<object>;
  job: Prisma.JobVersionGetPayload<object> | null;
  jobCode: string | null;
};
function composeSnapshot({ position, version, capacity, orgVersion, job, jobCode }: SnapshotParts): PositionSnapshot {
  return {
    ...position, title: version.title, active: version.active, orgUnitId: version.orgUnitId, jobId: version.jobId,
    gradeId: version.gradeId, costCenterId: version.costCenterId ?? orgVersion.costCenterId,
    orgUnit: { ...version.orgUnit, name: orgVersion.name, type: orgVersion.type, active: orgVersion.active, parentId: orgVersion.parentOrgUnitId, costCenterId: orgVersion.costCenterId },
    job: job ? { id: job.jobId, code: jobCode!, title: job.title, description: job.description, active: job.active } : null,
    versionId: version.id, jobVersionId: job?.id ?? null, validFrom: version.validFrom, validTo: version.validTo,
    allowMultipleHolders: version.allowMultipleHolders,
    maxOccupants: capacity.approvedHc, capacityId: capacity.id, approvedHc: capacity.approvedHc, approvedFte: Number(capacity.approvedFte),
  };
}

@Injectable()
export class PositionLedgerService {
  constructor(private readonly organizations: OrganizationCapacityService) {}
  async snapshot(tx: Prisma.TransactionClient, tenantId: string, positionId: string, at: Date): Promise<PositionSnapshot> {
    const position = await tx.position.findFirst({ where: { tenantId, id: positionId } });
    if (!position) throw new NotFoundException('Position not found');
    const [version, capacity] = await Promise.all([
      tx.positionVersion.findFirst({ where: { tenantId, positionId, ...effectiveAt(at) }, include: { orgUnit: true } }),
      tx.positionCapacity.findFirst({ where: { tenantId, positionId, ...effectiveAt(at) } }),
    ]);
    if (!version || !capacity) throw new NotFoundException('No position definition/capacity covers this date; pre-baseline history is unavailable');
    const orgVersion = await tx.orgUnitVersion.findFirst({ where: { tenantId, orgUnitId: version.orgUnitId, recordedTo: null, ...effectiveAt(at) } });
    if (!orgVersion) throw new NotFoundException('Organization history does not cover this time');
    const job = version.jobId ? await tx.jobVersion.findFirst({ where: { tenantId, jobId: version.jobId, ...effectiveAt(at) } }) : null;
    const jobCode = job ? (await tx.job.findUniqueOrThrow({ where: { id: job.jobId } })).code : null;
    return composeSnapshot({ position, version, capacity, orgVersion, job, jobCode });
  }

  /** Batched snapshot(): a fixed number of queries for any number of positions. Positions without complete coverage are omitted. */
  async snapshotMany(tx: Prisma.TransactionClient, tenantId: string, positionIds: string[], at: Date): Promise<Map<string, PositionSnapshot>> {
    const ids = [...new Set(positionIds)];
    if (!ids.length) return new Map();
    const [positions, versions, capacities] = await Promise.all([
      tx.position.findMany({ where: { tenantId, id: { in: ids } } }),
      tx.positionVersion.findMany({ where: { tenantId, positionId: { in: ids }, ...effectiveAt(at) }, include: { orgUnit: true } }),
      tx.positionCapacity.findMany({ where: { tenantId, positionId: { in: ids }, ...effectiveAt(at) } }),
    ]);
    const jobIds = [...new Set(versions.flatMap(version => version.jobId ? [version.jobId] : []))];
    const [orgVersions, jobVersions] = await Promise.all([
      tx.orgUnitVersion.findMany({ where: { tenantId, orgUnitId: { in: [...new Set(versions.map(version => version.orgUnitId))] }, recordedTo: null, ...effectiveAt(at) } }),
      tx.jobVersion.findMany({ where: { tenantId, jobId: { in: jobIds }, ...effectiveAt(at) }, include: { job: { select: { code: true } } } }),
    ]);
    const versionByPosition = new Map(versions.map(version => [version.positionId, version]));
    const capacityByPosition = new Map(capacities.map(capacity => [capacity.positionId, capacity]));
    const orgById = new Map(orgVersions.map(org => [org.orgUnitId, org]));
    const jobById = new Map(jobVersions.map(job => [job.jobId, job]));
    const snapshots = new Map<string, PositionSnapshot>();
    for (const position of positions) {
      const version = versionByPosition.get(position.id), capacity = capacityByPosition.get(position.id);
      const orgVersion = version && orgById.get(version.orgUnitId);
      if (!version || !capacity || !orgVersion) continue;
      const job = version.jobId ? jobById.get(version.jobId) ?? null : null;
      snapshots.set(position.id, composeSnapshot({ position, version, capacity, orgVersion, job, jobCode: job?.job.code ?? null }));
    }
    return snapshots;
  }

  async loads(tx: Prisma.TransactionClient, tenantId: string, positionId: string, from: Date, to: Date | null, options: { excludeReservationIds?: string[]; excludeAssignmentIds?: string[]; excludeLegacyEmployeeId?: string } = {}): Promise<PositionLoad[]> {
    const [assignments, reservations, legacy] = await Promise.all([
      tx.employmentAssignment.findMany({ where: { tenantId, positionId, ...(options.excludeAssignmentIds?.length ? { id: { notIn: options.excludeAssignmentIds } } : {}), cancelledAt: null, employee: { status: { in: ['ACTIVE', 'SUSPENDED', 'PENDING_EXIT'] } }, ...overlaps(from, to) }, select: { validFrom: true, validTo: true, hcUnits: true, workloadFte: true } }),
      tx.positionReservation.findMany({ where: { tenantId, positionId, ...(options.excludeReservationIds?.length ? { id: { notIn: options.excludeReservationIds } } : {}), ...overlaps(from, to) } }),
      tx.employee.count({ where: { tenantId, positionId, ...(options.excludeLegacyEmployeeId ? { id: { not: options.excludeLegacyEmployeeId } } : {}), status: { in: ['ACTIVE', 'SUSPENDED', 'PENDING_EXIT'] }, assignments: { none: { positionId, cancelledAt: null, ...overlaps(from, to) } } } }),
    ]);
    return [
      ...assignments.map(item => ({ validFrom: item.validFrom, validTo: item.validTo, hc: item.hcUnits, fteUnits: fteUnits(item.workloadFte), holders: 1 })),
      ...reservations.map(item => ({ validFrom: item.validFrom, validTo: item.endedAt && (!item.validTo || item.endedAt < item.validTo) ? item.endedAt : item.validTo, hc: item.reservedHc, fteUnits: fteUnits(item.reservedFte), holders: 1 })),
      ...(legacy ? [{ validFrom: from, validTo: to, hc: legacy, fteUnits: legacy * 1000, holders: legacy }] : []),
    ];
  }

  async pendingRequestLoads(tx: Prisma.TransactionClient, tenantId: string, positionId: string, from: Date, to: Date | null, options: { consumedRequestId?: string } = {}): Promise<PositionLoad[]> {
    const requests = await tx.hCRequest.findMany({ where: { tenantId, positionId, status: { in: ['PENDING','APPROVED'] } }, include: { budget: { select: { fiscalYear: true } }, offers: { where: { status: 'ACCEPTED' }, select: { id: true } } } });
    const workflowIds = requests.flatMap(request => request.workflowId ? [request.workflowId] : []);
    const workflows = workflowIds.length ? await tx.workflowInstance.findMany({ where: { tenantId, id: { in: workflowIds } }, select: { id: true, submittedAt: true } }) : [];
    const submissionTimes = new Map(workflows.map(workflow => [workflow.id, workflow.submittedAt]));
    return requests.flatMap(request => {
      const count = Math.max(0, request.requestedCount - request.offers.length - (request.id === options.consumedRequestId ? 1 : 0));
      const start = (request.workflowId ? submissionTimes.get(request.workflowId) : null) ?? request.createdAt;
      const end = new Date(Date.UTC(request.budget.fiscalYear + 1, 0, 1));
      if (!count || end <= from || (to && start >= to)) return [];
      return [{ validFrom: start, validTo: end, hc: count, fteUnits: count * 1000, holders: count }];
    });
  }

  async assertPositionAvailable(tx: Prisma.TransactionClient, tenantId: string, positionId: string, demand: PositionLoad | null, from: Date, to: Date | null, options: { excludeReservationIds?: string[]; excludeAssignmentIds?: string[]; excludeLegacyEmployeeId?: string; consumedRequestId?: string } = {}) {
    const [versions, existingCapacities, loads, pending] = await Promise.all([
      tx.positionVersion.findMany({ where: { tenantId, positionId, ...overlaps(from, to) } }),
      tx.positionCapacity.findMany({ where: { tenantId, positionId, ...overlaps(from, to) } }),
      this.loads(tx, tenantId, positionId, from, to, options),
      this.pendingRequestLoads(tx, tenantId, positionId, from, to, options),
    ]);
    if (demand?.holders && new Set(versions.map(v => v.orgUnitId)).size > 1) throw new ConflictException('Assignment cannot span a scheduled position organization move; end it at the boundary or resolve the scheduled move');
    const violation = capacityViolation(demand ? [...loads, ...pending, demand] : [...loads, ...pending], existingCapacities.map(item => ({ ...item, approvedFteUnits: fteUnits(item.approvedFte) })), versions, from, to);
    if (violation) throw new ConflictException(`Position staffing constraint: ${violation}`);
    return { existingCapacities };
  }

  async assertAvailable(tx: Prisma.TransactionClient, tenantId: string, positionId: string, demand: PositionLoad | null, from: Date, to: Date | null, options: { excludeReservationIds?: string[]; excludeAssignmentIds?: string[]; excludeLegacyEmployeeId?: string; consumedRequestId?: string } = {}) {
    const { existingCapacities } = await this.assertPositionAvailable(tx, tenantId, positionId, demand, from, to, options);
    await this.organizations.assertTimeline(tx, tenantId, from, to, demand ? { ...demand, positionId } : undefined, options);
    if (demand && (demand.hc > 0 || demand.fteUnits > 0)) {
      const budgets = await tx.hCBudget.findMany({ where: { tenantId, positionId, fiscalYear: { gte: from.getUTCFullYear(), ...(to ? { lte: to.getUTCFullYear() } : {}) } } });
      for (const budget of budgets) {
        const start = new Date(Math.max(from.getTime(), Date.UTC(budget.fiscalYear, 0, 1)));
        const end = new Date(Math.min(to?.getTime() ?? Infinity, Date.UTC(budget.fiscalYear + 1, 0, 1)));
        if (start >= end) continue;
        const used = await this.budgetUsage(tx, budget, start, end, options, demand);
        const capacities = existingCapacities.filter(capacity => capacity.validFrom < end && (!capacity.validTo || capacity.validTo > start));
        if (used > Math.min(budget.plannedCount, ...capacities.map(capacity => capacity.approvedHc))) throw new ConflictException('Annual HC budget or position HC is occupied or reserved for recruiting');
        const usedFte = await this.budgetFteUsage(tx, budget, start, end, options, demand);
        if (Math.round(usedFte * 1000) > Math.min(...capacities.map(capacity => fteUnits(capacity.approvedFte)))) throw new ConflictException('Position FTE is occupied or reserved for recruiting');
      }
    }
  }

  async budgetUsage(tx: Prisma.TransactionClient, budget: { id: string; tenantId: string; positionId: string }, from: Date, to: Date, options: { excludeReservationIds?: string[]; excludeAssignmentIds?: string[]; excludeLegacyEmployeeId?: string; consumedRequestId?: string } = {}, demand?: PositionLoad) {
    const [loads, requests] = await Promise.all([
      this.loads(tx, budget.tenantId, budget.positionId, from, to, options),
      tx.hCRequest.findMany({ where: { tenantId: budget.tenantId, budgetId: budget.id, status: { in: ['PENDING', 'APPROVED'] } }, include: { offers: { where: { status: 'ACCEPTED' }, select: { id: true } } } }),
    ]);
    const reserved = requests.reduce((sum, request) => sum + Math.max(0, request.requestedCount - request.offers.length - (request.id === options.consumedRequestId ? 1 : 0)), 0);
    return peakHeadcount(demand ? [...loads, demand] : loads, from, to) + reserved;
  }

  /** Batched budgetUsage() for the open part of each budget year, keyed by budget id. */
  async budgetUsageMany(tx: Prisma.TransactionClient, tenantId: string, budgets: { id: string; positionId: string; fiscalYear: number }[], now: Date): Promise<Map<string, number>> {
    const usage = new Map<string, number>();
    if (!budgets.length) return usage;
    const requests = await tx.hCRequest.findMany({ where: { tenantId, budgetId: { in: budgets.map(budget => budget.id) }, status: { in: ['PENDING', 'APPROVED'] } }, select: { budgetId: true, requestedCount: true, offers: { where: { status: 'ACCEPTED' }, select: { id: true } } } });
    for (const request of requests) usage.set(request.budgetId, (usage.get(request.budgetId) ?? 0) + Math.max(0, request.requestedCount - request.offers.length));
    for (const year of new Set(budgets.map(budget => budget.fiscalYear))) {
      const from = new Date(Math.max(now.getTime(), Date.UTC(year, 0, 1))), to = new Date(Date.UTC(year + 1, 0, 1));
      const loads = await this.headcountLoads(tx, tenantId, from, to);
      for (const budget of budgets) if (budget.fiscalYear === year) usage.set(budget.id, (usage.get(budget.id) ?? 0) + peakHeadcount(loads.get(budget.positionId) ?? [], from, to));
    }
    return usage;
  }

  /** The HC part of loads() for every position, aggregated by PostgreSQL. Starts are clamped to the window, so holders collapse into a few rows. */
  private async headcountLoads(tx: Prisma.TransactionClient, tenantId: string, from: Date, to: Date): Promise<Map<string, HeadcountLoad[]>> {
    const rows = await tx.$queryRaw<HeadcountLoad[]>`
      SELECT a."positionId", GREATEST(a."validFrom", ${from}::timestamptz) AS "validFrom", a."validTo", SUM(a."hcUnits")::int AS hc
      FROM "EmploymentAssignment" a JOIN "Employee" e ON e."tenantId" = a."tenantId" AND e.id = a."employeeId"
      WHERE a."tenantId" = ${tenantId}::uuid AND a."cancelledAt" IS NULL AND e.status IN ('ACTIVE', 'SUSPENDED', 'PENDING_EXIT')
        AND a."validFrom" < ${to}::timestamptz AND (a."validTo" IS NULL OR a."validTo" > ${from}::timestamptz)
      GROUP BY 1, 2, 3
      UNION ALL
      SELECT "positionId", GREATEST("validFrom", ${from}::timestamptz), LEAST("validTo", "endedAt"), SUM("reservedHc")::int
      FROM "PositionReservation"
      WHERE "tenantId" = ${tenantId}::uuid AND "validFrom" < ${to}::timestamptz AND ("validTo" IS NULL OR "validTo" > ${from}::timestamptz)
      GROUP BY 1, 2, 3
      UNION ALL
      SELECT e."positionId", ${from}::timestamptz, ${to}::timestamptz, COUNT(*)::int
      FROM "Employee" e
      WHERE e."tenantId" = ${tenantId}::uuid AND e.status IN ('ACTIVE', 'SUSPENDED', 'PENDING_EXIT') AND NOT EXISTS (
        SELECT 1 FROM "EmploymentAssignment" a WHERE a."tenantId" = e."tenantId" AND a."employeeId" = e.id AND a."positionId" = e."positionId" AND a."cancelledAt" IS NULL
          AND a."validFrom" < ${to}::timestamptz AND (a."validTo" IS NULL OR a."validTo" > ${from}::timestamptz))
      GROUP BY 1`;
    const byPosition = new Map<string, HeadcountLoad[]>();
    for (const row of rows) {
      const loads = byPosition.get(row.positionId);
      if (loads) loads.push(row); else byPosition.set(row.positionId, [row]);
    }
    return byPosition;
  }

  // Each unfilled submitted HC reserves one FTE until an accepted offer
  // replaces it with the offer's actual assignment/reservation workload.
  async budgetFteUsage(tx: Prisma.TransactionClient, budget: { id: string; tenantId: string; positionId: string }, from: Date, to: Date, options: { excludeReservationIds?: string[]; excludeAssignmentIds?: string[]; excludeLegacyEmployeeId?: string; consumedRequestId?: string } = {}, demand?: PositionLoad) {
    const [loads, requests] = await Promise.all([
      this.loads(tx, budget.tenantId, budget.positionId, from, to, options),
      tx.hCRequest.findMany({ where: { tenantId: budget.tenantId, budgetId: budget.id, status: { in: ['PENDING', 'APPROVED'] } }, include: { offers: { where: { status: 'ACCEPTED' }, select: { id: true } } } }),
    ]);
    const reserved = requests.reduce((sum, request) => sum + Math.max(0, request.requestedCount - request.offers.length - (request.id === options.consumedRequestId ? 1 : 0)), 0);
    const fteLoads = (demand ? [...loads, demand] : loads).map(load => ({ ...load, hc: load.fteUnits }));
    return peakHeadcount(fteLoads, from, to) / 1000 + reserved;
  }

  async assertDefinitionRange(tx: Prisma.TransactionClient, tenantId: string, positionId: string, from: Date, to: Date | null) {
    const versions = await tx.positionVersion.findMany({ where: { tenantId, positionId, ...overlaps(from, to) } });
    const violation = capacityViolation([{ validFrom: from, validTo: to, hc: 0, fteUnits: 0, holders: 0 }], [{ validFrom: from, validTo: to, approvedHc: 0, approvedFteUnits: 0 }], versions, from, to);
    if (violation) throw new ConflictException(`Position reporting range: ${violation}`);
  }
}
