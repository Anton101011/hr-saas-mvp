import { organizationIdentityMetadata } from './organization-identity-policy';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { organizationPendingHc } from './organization-pending-hc';
import { effectiveAt } from './effective-period';
import { countedEmployeeStatuses, staffingMetrics } from './organization-temporal-policy';

export type PositionStaffing = { positionId: string; actualCount: number; occupancyHc: number; occupancyFte: number; primaryCount: number; secondaryCount: number; activeCount: number; suspendedCount: number; pendingExitCount: number };
type OrganizationCounts = { directCount: number; activeCount: number; suspendedCount: number; pendingExitCount: number };
type LeadershipHolder = { positionId: string; kind: string; status: string; employee: { id: string; fullName: string; employeeNo: string } };

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) { const group = groups.get(key(row)); if (group) group.push(row); else groups.set(key(row), [row]); }
  return groups;
}

/** An employee has one effective PRIMARY assignment (database exclusion constraint), so position counts add up without double counting. */
function organizationCounts(positions: { positionId: string; orgUnitId: string }[], staffing: Map<string, PositionStaffing>): Map<string, OrganizationCounts> {
  const counts = new Map<string, OrganizationCounts>();
  for (const { positionId, orgUnitId } of positions) {
    const holders = staffing.get(positionId);
    if (!holders) continue;
    const total = counts.get(orgUnitId) ?? { directCount: 0, activeCount: 0, suspendedCount: 0, pendingExitCount: 0 };
    total.directCount += holders.primaryCount; total.activeCount += holders.activeCount; total.suspendedCount += holders.suspendedCount; total.pendingExitCount += holders.pendingExitCount;
    counts.set(orgUnitId, total);
  }
  return counts;
}

/** All joins use one business timestamp; current projections are never historical sources. */
@Injectable()
export class OrganizationSnapshotService {
  async read(tx: Prisma.TransactionClient, tenantId: string, at: Date, knownAt?: Date) {
    const recorded = knownAt ? { recordedFrom: { lte: knownAt }, OR: [{ recordedTo: null }, { recordedTo: { gt: knownAt } }] } : { recordedTo: null };
    const [orgs, versions, capacities, staffing, reservations, leadership, centers, events, jdLinks, reporting, issues] = await Promise.all([
      tx.orgUnitVersion.findMany({ where: { tenantId, AND: [effectiveAt(at), recorded] }, include: { orgUnit: { select: { code: true } } } }),
      tx.positionVersion.findMany({ where: { tenantId, ...effectiveAt(at) }, include: { position: { select: { code: true } }, grade: { select: { id: true, code: true, name: true } } } }),
      tx.positionCapacity.findMany({ where: { tenantId, ...effectiveAt(at) } }),
      this.staffing(tx, tenantId, at),
      tx.positionReservation.findMany({ where: { tenantId, AND: [effectiveAt(at), { OR: [{ endedAt: null }, { endedAt: { gt: at } }] }] } }),
      tx.orgLeadershipBinding.findMany({ where: { tenantId, cancelledAt: null, ...effectiveAt(at) } }),
      tx.costCenter.findMany({ where: { tenantId } }),
      tx.organizationEvent.findMany({ where: { tenantId, type: { in: ['HC_REQUEST_STATE', 'OFFER_STATE'] }, effectiveAt: { lte: at } }, orderBy: [{ effectiveAt: 'asc' }, { createdAt: 'asc' }] }),
      tx.positionJDAssignment.findMany({ where: { tenantId, cancelledAt: null, ...effectiveAt(at) }, include: { jdVersion: { include: { jd: true } } } }),
      tx.positionReportingRelation.findMany({ where: { tenantId, cancelledAt: null, ...effectiveAt(at) } }),
      tx.organizationMigrationIssue.findMany({ where: { tenantId, resolvedAt: null } }),
    ]);
    const identityMetadata = await organizationIdentityMetadata(tx,tenantId,orgs.flatMap(org=>[org.legalEntityId,org.operatingUnitId].filter((id):id is string=>!!id)),at,knownAt);
    const baseline = await tx.orgUnitVersion.aggregate({ where: { tenantId }, _min: { validFrom: true } });
    const orgCapacities = await tx.orgCapacity.findMany({ where: { tenantId, ...effectiveAt(at) } });
    const leaders = await this.leadershipHolders(tx, tenantId, [...new Set(leadership.map(l => l.positionId))], at);
    const staffingByPosition = new Map(staffing.map(s => [s.positionId, s]));
    const capacityByPosition = new Map(capacities.map(c => [c.positionId, c]));
    const reservationsByPosition = groupBy(reservations, r => r.positionId), reportingByPosition = groupBy(reporting, r => r.sourcePositionId), jdByPosition = groupBy(jdLinks, j => j.positionId);
    const children = groupBy(orgs.filter(o => o.parentOrgUnitId), o => o.parentOrgUnitId!);
    const counts = organizationCounts(versions, staffingByPosition);
    const centerMap = new Map(centers.map(c => [c.id, c]));
    const orgMap = new Map(orgs.map(o => [o.orgUnitId, o]));
    const {pending,pendingRequestHc}=organizationPendingHc(events,at);
    const positions = versions.filter(v => orgMap.has(v.orgUnitId)).map(v => {
      const cap = capacityByPosition.get(v.positionId);
      const holders = staffingByPosition.get(v.positionId);
      const reserved = reservationsByPosition.get(v.positionId) ?? [];
      const org = orgMap.get(v.orgUnitId);
      const costCenterId = v.costCenterId ?? org?.costCenterId ?? null;
      return { id: v.positionId, code: v.position.code, title: v.title, orgUnitId: v.orgUnitId, jobId: v.jobId, gradeId: v.gradeId, grade: v.grade ?? null,
        costCenterId, costCenter: costCenterId ? centerMap.get(costCenterId) ?? null : null, costCenterSource: v.costCenterId ? 'POSITION' : org?.costCenterId ? 'ORGANIZATION' : null,
        active: v.active, allowMultipleHolders: v.allowMultipleHolders, validFrom: v.validFrom, validTo: v.validTo,
        ...staffingMetrics(cap?.approvedHc ?? null, cap ? Number(cap.approvedFte) : null, holders?.actualCount ?? 0,
          holders?.occupancyHc ?? 0, holders?.occupancyFte ?? 0, reserved.reduce((n,r)=>n+r.reservedHc,0), pending.get(v.positionId) ?? 0),
        reservedFte: reserved.reduce((n,r)=>n+Number(r.reservedFte),0),
        primaryCount: holders?.primaryCount ?? 0,
        secondaryCount: holders?.secondaryCount ?? 0,
        reporting: reportingByPosition.get(v.positionId) ?? [], jdAssignments: jdByPosition.get(v.positionId) ?? [],
      };
    });
    const positionsByOrg = groupBy(positions, p => p.orgUnitId), positionTitles = new Map(positions.map(p => [p.id, p.title]));
    const leadershipByOrg = groupBy(leadership, l => l.orgUnitId), capacitiesByOrg = groupBy(orgCapacities, c => c.orgUnitId);
    const descendants = (id: string): Set<string> => {
      const result = new Set([id]);
      for (const current of result) for (const child of children.get(current) ?? []) result.add(child.orgUnitId);
      return result;
    };
    const units = orgs.map(o => {
      let level = 1, parent = o.parentOrgUnitId; const seen = new Set([o.orgUnitId]);
      while (parent && !seen.has(parent)) { seen.add(parent); level++; parent=orgMap.get(parent)?.parentOrgUnitId ?? null; }
      const subtree = [...descendants(o.orgUnitId)], direct = counts.get(o.orgUnitId);
      const directTotal = (ids: string[]): number => ids.reduce((n, id) => n + (counts.get(id)?.directCount ?? 0), 0);
      const summaries = (capacitiesByOrg.get(o.orgUnitId) ?? []).map(c=>{
        const ids=c.scope==='DIRECT'?[o.orgUnitId]:subtree;
        const selected=ids.flatMap(id=>positionsByOrg.get(id)??[]);
        const actual=directTotal(ids);
        return {id:c.id,scope:c.scope,...staffingMetrics(c.approvedHc,Number(c.approvedFte),actual,selected.reduce((n,p)=>n+p.occupancyHc,0),selected.reduce((n,p)=>n+p.occupancyFte,0),selected.reduce((n,p)=>n+p.reservedHc,0),selected.reduce((n,p)=>n+p.pendingHc,0)),reservedFte:selected.reduce((n,p)=>n+p.reservedFte,0)};
      });
      const unitLeadership=(leadershipByOrg.get(o.orgUnitId)??[]).map(l=>{
        const holders=leaders.filter(a=>a.positionId===l.positionId && (l.selection==='ANY_ONE'||a.kind==='PRIMARY'));
        return {...l,positionTitle:positionTitles.get(l.positionId)??'',holders:[...new Map(holders.map(a=>[a.employee.id,{...a.employee,status:a.status,available:a.status!=='SUSPENDED'}])).values()],vacant:holders.length===0};
      });
      return {id:o.orgUnitId,code:o.orgUnit.code,name:o.name,type:o.type,parentId:o.parentOrgUnitId,active:o.active,validFrom:o.validFrom,validTo:o.validTo,versionId:o.id,revision:o.revision,level,legalEntityId:o.legalEntityId??null,operatingUnitId:o.operatingUnitId??null,legalEntity:o.legalEntityId?identityMetadata.get(o.legalEntityId)??null:null,operatingUnit:o.operatingUnitId?identityMetadata.get(o.operatingUnitId)??null:null,costCenterId:o.costCenterId,costCenter:o.costCenterId?centerMap.get(o.costCenterId)??null:null,
        directCount:direct?.directCount??0,subtreeCount:directTotal(subtree),activeCount:direct?.activeCount??0,
        suspendedCount:direct?.suspendedCount??0,pendingExitCount:direct?.pendingExitCount??0,
        leadership:unitLeadership,capacity:{direct:summaries.find(c=>c.scope==='DIRECT')??null,subtree:summaries.find(c=>c.scope==='SUBTREE')??null}};
    });
    return {asOf:at.toISOString(),knownAt:knownAt?.toISOString()??null,knownAtScope:'ORGANIZATION_DEFINITIONS_ONLY',historyStartsAt:baseline._min.validFrom,units,positions,migrationIssues:issues,pendingRequestHc};
  }

  /** Counted holders per position at one instant, aggregated by PostgreSQL instead of loading every employee. */
  private staffing(tx: Prisma.TransactionClient, tenantId: string, at: Date): Promise<PositionStaffing[]> {
    return tx.$queryRaw<PositionStaffing[]>`
      SELECT a."positionId", COUNT(DISTINCT a."employeeId")::int AS "actualCount", SUM(a."hcUnits")::int AS "occupancyHc", SUM(a."workloadFte")::float8 AS "occupancyFte",
        (COUNT(DISTINCT a."employeeId") FILTER (WHERE a.kind = 'PRIMARY'))::int AS "primaryCount",
        (COUNT(DISTINCT a."employeeId") FILTER (WHERE a.kind = 'SECONDARY'))::int AS "secondaryCount",
        (COUNT(DISTINCT a."employeeId") FILTER (WHERE a.kind = 'PRIMARY' AND s.status = 'ACTIVE'))::int AS "activeCount",
        (COUNT(DISTINCT a."employeeId") FILTER (WHERE a.kind = 'PRIMARY' AND s.status = 'SUSPENDED'))::int AS "suspendedCount",
        (COUNT(DISTINCT a."employeeId") FILTER (WHERE a.kind = 'PRIMARY' AND s.status = 'PENDING_EXIT'))::int AS "pendingExitCount"
      FROM "EmploymentAssignment" a JOIN "EmployeeStatusPeriod" s ON s."tenantId" = a."tenantId" AND s."employeeId" = a."employeeId"
        AND s."validFrom" <= ${at}::timestamptz AND (s."validTo" IS NULL OR s."validTo" > ${at}::timestamptz)
      WHERE a."tenantId" = ${tenantId}::uuid AND a."cancelledAt" IS NULL AND a."validFrom" <= ${at}::timestamptz AND (a."validTo" IS NULL OR a."validTo" > ${at}::timestamptz)
        AND s.status IN ('ACTIVE', 'SUSPENDED', 'PENDING_EXIT')
      GROUP BY a."positionId"`;
  }

  private async leadershipHolders(tx: Prisma.TransactionClient, tenantId: string, positionIds: string[], at: Date): Promise<LeadershipHolder[]> {
    if (!positionIds.length) return [];
    const holders = await tx.employmentAssignment.findMany({ where: { tenantId, positionId: { in: positionIds }, cancelledAt: null, ...effectiveAt(at) }, select: { positionId: true, kind: true, employee: { select: { id: true, fullName: true, employeeNo: true } } } });
    const statuses = await tx.employeeStatusPeriod.findMany({ where: { tenantId, employeeId: { in: holders.map(holder => holder.employee.id) }, ...effectiveAt(at) }, select: { employeeId: true, status: true } });
    const states = new Map(statuses.map(period => [period.employeeId, period.status]));
    return holders.flatMap(holder => { const status = states.get(holder.employee.id); return status && countedEmployeeStatuses.has(status) ? [{ ...holder, status }] : []; });
  }
}
