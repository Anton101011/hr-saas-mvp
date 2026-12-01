import { organizationIdentityMetadata } from './organization-identity-policy';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { organizationPendingHc } from './organization-pending-hc';
import { effectiveAt } from './effective-period';
import { organizationSummary } from './organization-policy';
import { countedEmployeeStatuses, historicalOrganizationRows, staffingMetrics } from './organization-temporal-policy';

/** All joins use one business timestamp; current projections are never historical sources. */
@Injectable()
export class OrganizationSnapshotService {
  async read(tx: Prisma.TransactionClient, tenantId: string, at: Date, knownAt?: Date) {
    const recorded = knownAt ? { recordedFrom: { lte: knownAt }, OR: [{ recordedTo: null }, { recordedTo: { gt: knownAt } }] } : { recordedTo: null };
    const [orgs, versions, capacities, assignments, statuses, reservations, leadership, centers, events, jdLinks, reporting, issues] = await Promise.all([
      tx.orgUnitVersion.findMany({ where: { tenantId, AND: [effectiveAt(at), recorded] }, include: { orgUnit: { select: { code: true } } } }),
      tx.positionVersion.findMany({ where: { tenantId, ...effectiveAt(at) }, include: { position: { select: { code: true } }, grade: { select: { id: true, code: true, name: true } } } }),
      tx.positionCapacity.findMany({ where: { tenantId, ...effectiveAt(at) } }),
      tx.employmentAssignment.findMany({ where: { tenantId, cancelledAt: null, ...effectiveAt(at) }, include: { employee: { select: { id: true, fullName: true, employeeNo: true } } } }),
      tx.employeeStatusPeriod.findMany({ where: { tenantId, ...effectiveAt(at) } }),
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
    const states = new Map(statuses.map(s => [s.employeeId, s.status]));
    const staff = assignments.filter(a => countedEmployeeStatuses.has(states.get(a.employeeId) ?? ''));
    const people = historicalOrganizationRows(versions, assignments, statuses, at);
    const unitRows = orgs.map(o => ({ id: o.orgUnitId, parentId: o.parentOrgUnitId }));
    const counts = organizationSummary(unitRows, people);
    const centerMap = new Map(centers.map(c => [c.id, c]));
    const orgMap = new Map(orgs.map(o => [o.orgUnitId, o]));
    const {pending,pendingRequestHc}=organizationPendingHc(events,at);
    const positions = versions.filter(v => orgMap.has(v.orgUnitId)).map(v => {
      const cap = capacities.find(c => c.positionId === v.positionId);
      const holders = staff.filter(a => a.positionId === v.positionId);
      const reserved = reservations.filter(r => r.positionId === v.positionId);
      const org = orgMap.get(v.orgUnitId);
      const costCenterId = v.costCenterId ?? org?.costCenterId ?? null;
      return { id: v.positionId, code: v.position.code, title: v.title, orgUnitId: v.orgUnitId, jobId: v.jobId, gradeId: v.gradeId, grade: v.grade ?? null,
        costCenterId, costCenter: costCenterId ? centerMap.get(costCenterId) ?? null : null, costCenterSource: v.costCenterId ? 'POSITION' : org?.costCenterId ? 'ORGANIZATION' : null,
        active: v.active, allowMultipleHolders: v.allowMultipleHolders, validFrom: v.validFrom, validTo: v.validTo,
        ...staffingMetrics(cap?.approvedHc ?? null, cap ? Number(cap.approvedFte) : null, new Set(holders.map(a => a.employeeId)).size,
          holders.reduce((n,a)=>n+a.hcUnits,0), holders.reduce((n,a)=>n+Number(a.workloadFte),0), reserved.reduce((n,r)=>n+r.reservedHc,0), pending.get(v.positionId) ?? 0),
        reservedFte: reserved.reduce((n,r)=>n+Number(r.reservedFte),0),
        primaryCount: new Set(holders.filter(a=>a.kind==='PRIMARY').map(a=>a.employeeId)).size,
        secondaryCount: new Set(holders.filter(a=>a.kind==='SECONDARY').map(a=>a.employeeId)).size,
        reporting: reporting.filter(r=>r.sourcePositionId===v.positionId), jdAssignments: jdLinks.filter(j=>j.positionId===v.positionId),
      };
    });
    const descendants = (id: string) => {
      const result = new Set<string>([id]);
      let changed = true;
      while (changed) { changed = false; for (const u of orgs) if (u.parentOrgUnitId && result.has(u.parentOrgUnitId) && !result.has(u.orgUnitId)) { result.add(u.orgUnitId); changed=true; } }
      return result;
    };
    const units = orgs.map(o => {
      let level = 1, parent = o.parentOrgUnitId; const seen = new Set([o.orgUnitId]);
      while (parent && !seen.has(parent)) { seen.add(parent); level++; parent=orgMap.get(parent)?.parentOrgUnitId ?? null; }
      const children = descendants(o.orgUnitId);
      const summaries = orgCapacities.filter(c=>c.orgUnitId===o.orgUnitId).map(c=>{
        const ids=c.scope==='DIRECT'?new Set([o.orgUnitId]):children;
        const selected=positions.filter(p=>ids.has(p.orgUnitId));
        const actual=new Set(people.filter(p=>ids.has(p.orgUnitId)).map(p=>p.id)).size;
        return {id:c.id,scope:c.scope,...staffingMetrics(c.approvedHc,Number(c.approvedFte),actual,selected.reduce((n,p)=>n+p.occupancyHc,0),selected.reduce((n,p)=>n+p.occupancyFte,0),selected.reduce((n,p)=>n+p.reservedHc,0),selected.reduce((n,p)=>n+p.pendingHc,0)),reservedFte:selected.reduce((n,p)=>n+p.reservedFte,0)};
      });
      const leaders=leadership.filter(l=>l.orgUnitId===o.orgUnitId).map(l=>{
        const holders=staff.filter(a=>a.positionId===l.positionId && (l.selection==='ANY_ONE'||a.kind==='PRIMARY'));
        return {...l,positionTitle:positions.find(p=>p.id===l.positionId)?.title??'',holders:[...new Map(holders.map(a=>[a.employeeId,{...a.employee,status:states.get(a.employeeId),available:states.get(a.employeeId)!=='SUSPENDED'}])).values()],vacant:holders.length===0};
      });
      return {id:o.orgUnitId,code:o.orgUnit.code,name:o.name,type:o.type,parentId:o.parentOrgUnitId,active:o.active,validFrom:o.validFrom,validTo:o.validTo,versionId:o.id,revision:o.revision,level,legalEntityId:o.legalEntityId??null,operatingUnitId:o.operatingUnitId??null,legalEntity:o.legalEntityId?identityMetadata.get(o.legalEntityId)??null:null,operatingUnit:o.operatingUnitId?identityMetadata.get(o.operatingUnitId)??null:null,costCenterId:o.costCenterId,costCenter:o.costCenterId?centerMap.get(o.costCenterId)??null:null,
        ...counts.get(o.orgUnitId),activeCount:people.filter(p=>p.orgUnitId===o.orgUnitId&&p.status==='ACTIVE').length,
        suspendedCount:people.filter(p=>p.orgUnitId===o.orgUnitId&&p.status==='SUSPENDED').length,pendingExitCount:people.filter(p=>p.orgUnitId===o.orgUnitId&&p.status==='PENDING_EXIT').length,
        leadership:leaders,capacity:{direct:summaries.find(c=>c.scope==='DIRECT')??null,subtree:summaries.find(c=>c.scope==='SUBTREE')??null}};
    });
    return {asOf:at.toISOString(),knownAt:knownAt?.toISOString()??null,knownAtScope:'ORGANIZATION_DEFINITIONS_ONLY',historyStartsAt:baseline._min.validFrom,units,positions,migrationIssues:issues,pendingRequestHc};
  }
}
