import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { OrganizationSnapshotService } from './organization-snapshot.service';
import { atTime } from './organization-temporal-policy';
import { PositionLoad } from './position-ledger-policy';

@Injectable()
export class OrganizationCapacityService {
  constructor(private readonly snapshots:OrganizationSnapshotService) {}
  async assertTimeline(tx:Prisma.TransactionClient,tenantId:string,from:Date,to:Date|null,demand?:PositionLoad & {positionId:string},options:{excludeReservationIds?:string[];excludeAssignmentIds?:string[];consumedRequestId?:string}={}) {
    const caps=await tx.orgCapacity.findMany({where:{tenantId,OR:[{validTo:null},{validTo:{gt:from}}],...(to?{validFrom:{lt:to}}:{})}});
    if(!caps.length) return;
    const [orgs,positions,assignments,reservations,statuses,events]=await Promise.all([
      tx.orgUnitVersion.findMany({where:{tenantId,recordedTo:null}}),tx.positionVersion.findMany({where:{tenantId}}),
      tx.employmentAssignment.findMany({where:{tenantId,cancelledAt:null}}),tx.positionReservation.findMany({where:{tenantId}}),tx.employeeStatusPeriod.findMany({where:{tenantId}}),
      tx.organizationEvent.findMany({where:{tenantId,type:{in:['HC_REQUEST_STATE','OFFER_STATE']},...(to?{effectiveAt:{lt:to}}:{})},select:{effectiveAt:true,payload:true}}),
    ]);
    const points=new Set<number>([from.getTime()]);
    for(const item of [...caps,...orgs,...positions,...assignments,...reservations,...statuses]) {
      for(const date of [item.validFrom,item.validTo]) if(date&&date>=from&&(!to||date<to)) points.add(date.getTime());
      if('endedAt' in item&&item.endedAt&&item.endedAt>=from&&(!to||item.endedAt<to)) points.add(item.endedAt.getTime());
    }
    for(const event of events) {
      const payload=event.payload as Record<string,unknown>;
      const neededBy=typeof payload?.neededBy==='string'?new Date(payload.neededBy):null;
      const expires=neededBy&&Number.isFinite(neededBy.getTime())?new Date(Date.UTC(neededBy.getUTCFullYear()+1,0,1)):null;
      for(const date of [event.effectiveAt,neededBy,expires]) if(date&&Number.isFinite(date.getTime())&&date>=from&&(!to||date<to)) points.add(date.getTime());
    }
    for(const point of [...points].sort((a,b)=>a-b)) {
      const at=new Date(point),snapshot=await this.snapshots.read(tx,tenantId,at);
      for(const unit of snapshot.units) for(const summary of [unit.capacity.direct,unit.capacity.subtree]) {
        if(!summary) continue;
        if(summary.approvedHc===null||summary.approvedFte===null) throw new ConflictException('Organization capacity is unknown; reconcile the capacity version before allocating');
        const ids=new Set<string>([unit.id]);
        if(summary.scope==='SUBTREE') {let changed=true;while(changed){changed=false;for(const u of snapshot.units)if(u.parentId&&ids.has(u.parentId)&&!ids.has(u.id)){ids.add(u.id);changed=true;}}}
        const matching=snapshot.positions.filter(p=>ids.has(p.orgUnitId));
        const positionIds=new Set(matching.map(p=>p.id));
        const extra=demand&&atTime(demand,at)&&positionIds.has(demand.positionId)?demand:null;
        const excluded=reservations.filter(r=>options.excludeReservationIds?.includes(r.id)&&positionIds.has(r.positionId)&&atTime(r,at)&&(!r.endedAt||r.endedAt>at));
        const excludedAssignments=assignments.filter(a=>options.excludeAssignmentIds?.includes(a.id)&&positionIds.has(a.positionId)&&atTime(a,at)&&statuses.some(s=>s.employeeId===a.employeeId&&atTime(s,at)&&['ACTIVE','SUSPENDED','PENDING_EXIT'].includes(s.status)));
        let consumed=0;
        if(extra&&options.consumedRequestId) {
          consumed=Math.min(extra.hc,snapshot.pendingRequestHc[options.consumedRequestId]??0);
        }
        const hc=summary.occupancyHc-excludedAssignments.reduce((n,a)=>n+a.hcUnits,0)+summary.reservedHc+summary.pendingHc+(extra?.hc??0)-excluded.reduce((n,r)=>n+r.reservedHc,0)-consumed;
        // Each unfilled submitted HC reserves one FTE until replaced by an accepted offer.
        const fte=summary.occupancyFte-excludedAssignments.reduce((n,a)=>n+Number(a.workloadFte),0)+summary.reservedFte+summary.pendingHc+(extra?.fteUnits??0)/1000-excluded.reduce((n,r)=>n+Number(r.reservedFte),0)-consumed;
        if(hc>summary.approvedHc||Math.round(fte*1000)>Math.round(summary.approvedFte*1000)) throw new ConflictException(`Organization ${unit.code} ${summary.scope} headcount/FTE exceeds capacity at ${at.toISOString()}`);
      }
    }
  }
}
