/** An action and its scope must come from the same grant. */
export function rolesForPermission<T extends { permissionCodes: string[] }>(roles: T[], permission: string): T[] {
  return roles.filter(role => role.permissionCodes.includes(permission));
}

export function isEffectiveAt(start: Date, end: Date | null, at: Date): boolean {
  return start <= at && (end === null || at < end);
}

export function eligibleApprovers(userIds: string[], requesterUserId: string, otherExcludedIds: string[] = []): string[] {
  const excluded = new Set([requesterUserId, ...otherExcludedIds]);
  return [...new Set(userIds)].filter(id => !excluded.has(id));
}

export function peakOccupants(assignments: { validFrom: Date; validTo: Date | null }[], windowStart: Date, windowEnd: Date | null): number {
  const end = windowEnd?.getTime() ?? Infinity;
  const events: [number, number][] = [];
  for (const assignment of assignments) {
    const start = Math.max(windowStart.getTime(), assignment.validFrom.getTime());
    const stop = Math.min(end, assignment.validTo?.getTime() ?? Infinity);
    if (start < stop) events.push([start, 1], [stop, -1]);
  }
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let occupied = 0;
  let peak = 0;
  for (const [, delta] of events) { occupied += delta; peak = Math.max(peak, occupied); }
  return peak;
}

export function organizationScopeAllows(scope: string, roots: string[], targetId: string, ancestors: string[]): boolean {
  if (scope === 'TENANT') return true;
  if (scope === 'SELECTED_ORGS') return roots.includes(targetId);
  if (scope === 'ORG_SUBTREE') return roots.some(id => ancestors.includes(id));
  return false;
}

export function mappingAllowsAssignment(allowedKinds: string[], kind: string): boolean {
  return allowedKinds.includes(kind);
}
