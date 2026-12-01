export const organizationTypes = ['GROUP', 'COMPANY', 'BUSINESS_UNIT', 'BUSINESS_DIVISION', 'DEPARTMENT', 'TEAM', 'OTHER'] as const;
const businessParents = ['GROUP', 'COMPANY', 'BUSINESS_UNIT', 'BUSINESS_DIVISION', 'OTHER'];
const parents: Record<string, readonly string[]> = {
  GROUP: ['GROUP'], COMPANY: businessParents, BUSINESS_UNIT: businessParents, BUSINESS_DIVISION: businessParents,
  DEPARTMENT: [...businessParents, 'DEPARTMENT'], TEAM: organizationTypes, OTHER: organizationTypes,
};
export function organizationTypeRules() {
  return { version: 1, dimension: 'ADMINISTRATIVE', allowsForest: true, otherIsExplicitExtension: true,
    rules: organizationTypes.map(type => ({ type, allowedParents: [...parents[type]], rootAllowed: true })),
  };
}
export function organizationTypeAllowsParent(type: string, parentType: string | null): boolean {
  return !!parents[type] && (parentType === null || parents[type].includes(parentType));
}
export type OrganizationTypeVersion = {
  orgUnitId: string; parentOrgUnitId: string | null; type: string; active: boolean;
  validFrom: Date; validTo: Date | null; cancelledAt?: Date | null;
};
export type OrganizationTypeChange = { orgUnitId: string; validFrom: Date; validTo: Date | null };
export function organizationTypeIssues(versions: OrganizationTypeVersion[], at: Date) {
  const active = new Map(versions.filter(row => row.active && !row.cancelledAt && row.validFrom <= at && (!row.validTo || at < row.validTo)).map(row => [row.orgUnitId, row]));
  return [...active.values()].flatMap(row => {
    const parent = row.parentOrgUnitId ? active.get(row.parentOrgUnitId) : null;
    // Parent coverage and cycles remain the responsibility of the structural timeline validator.
    if (!parent || organizationTypeAllowsParent(row.type, parent.type)) return [];
    return [{ code: 'INVALID_PARENT_TYPE' as const, orgUnitId: row.orgUnitId, parentOrgUnitId: parent.orgUnitId, type: row.type, parentType: parent.type, allowedParents: [...(parents[row.type] ?? [])] }];
  });
}
export function assertOrganizationTypeTimeline(versions: OrganizationTypeVersion[], changes: OrganizationTypeChange[]) {
  for (const change of changes) {
    const points = new Set([change.validFrom.getTime(), ...versions.flatMap(row => [row.validFrom.getTime(), ...(row.validTo ? [row.validTo.getTime()] : [])])]);
    for (const point of points) {
      if (point < change.validFrom.getTime() || (change.validTo && point >= change.validTo.getTime())) continue;
      const issues = organizationTypeIssues(versions, new Date(point));
      const issue = issues.find(row => row.orgUnitId === change.orgUnitId || row.parentOrgUnitId === change.orgUnitId);
      if (issue) throw new Error(`Organization type ${issue.type} cannot have parent type ${issue.parentType} (${issue.orgUnitId}) at ${new Date(point).toISOString()}`);
    }
  }
}
