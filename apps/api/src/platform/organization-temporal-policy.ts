type Period = { validFrom: Date; validTo: Date | null; cancelledAt?: Date | null };
type OrgVersion = Period & { orgUnitId: string; parentOrgUnitId: string | null; active: boolean };
export const countedEmployeeStatuses = new Set(['ACTIVE', 'SUSPENDED', 'PENDING_EXIT']);
export function atTime(period: Period, at: Date) {
  return !period.cancelledAt && period.validFrom <= at && (!period.validTo || period.validTo > at);
}
export function assertOrganizationTimeline(versions: OrgVersion[]) {
  const points = [...new Set(versions.flatMap(v => [v.validFrom.getTime(), ...(v.validTo ? [v.validTo.getTime()] : [])]))];
  for (const point of points) {
    const at = new Date(point);
    const active = new Map(versions.filter(v => atTime(v, at)).map(v => [v.orgUnitId, v]));
    for (const node of active.values()) {
      if (!node.active) continue;
      const seen = new Set<string>([node.orgUnitId]);
      let parent = node.parentOrgUnitId;
      while (parent) {
        if (seen.has(parent)) throw new Error('Organization cycle in effective timeline');
        seen.add(parent);
        const ancestor = active.get(parent);
        if (!ancestor?.active) throw new Error('Active organization parent does not cover effective period');
        parent = ancestor.parentOrgUnitId;
      }
    }
  }
}
export function historicalOrganizationRows(
  positions: (Period & {positionId:string;orgUnitId:string})[],
  assignments: (Period & {employeeId:string;positionId:string;kind:string})[],
  statuses: (Period & {employeeId:string;status:string})[], at: Date,
) {
  const positionMap = new Map(positions.filter(p => atTime(p, at)).map(p => [p.positionId, p]));
  const statusMap = new Map(statuses.filter(s => atTime(s, at)).map(s => [s.employeeId, s.status]));
  const rows = new Map<string, {id:string;orgUnitId:string;status:string}>();
  for (const assignment of assignments) {
    const status = statusMap.get(assignment.employeeId), position = positionMap.get(assignment.positionId);
    if (assignment.kind === 'PRIMARY' && atTime(assignment, at) && status && countedEmployeeStatuses.has(status) && position) {
      rows.set(assignment.employeeId, { id: assignment.employeeId, orgUnitId: position.orgUnitId, status });
    }
  }
  return [...rows.values()];
}
export function staffingMetrics(approvedHc:number|null, approvedFte:number|null, actualCount:number, occupancyHc:number, occupancyFte:number, reservedHc:number, pendingHc:number) {
  return { approvedHc, approvedFte, actualCount, occupancyHc, occupancyFte, reservedHc, pendingHc,
    availableHc: approvedHc === null ? null : Math.max(0, approvedHc - occupancyHc - reservedHc - pendingHc),
    vacancyHc: approvedHc === null ? null : Math.max(0, approvedHc - occupancyHc),
    overHc: approvedHc === null ? null : Math.max(0, occupancyHc - approvedHc),
    overPeople: approvedHc === null ? null : Math.max(0, actualCount - approvedHc),
    budgetOverHc: approvedHc === null ? null : Math.max(0, occupancyHc + reservedHc + pendingHc - approvedHc),
    staffingStatus: approvedHc === null ? 'UNKNOWN' : occupancyHc > approvedHc ? 'OVER' : occupancyHc < approvedHc ? 'UNDER' : 'FULL',
  };
}
