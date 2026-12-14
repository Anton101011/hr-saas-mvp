type Unit = { id: string; parentId: string | null };
export function allowedOrganizationIds(actor: { orgUnitId: string | null; roles: { permissionCodes: string[]; dataScope: string; orgUnitIds: string[] }[] }, action: string, units: Unit[]) {
  const allowed = new Set<string>();
  const byId = new Map(units.map(unit => [unit.id, unit]));
  for (const role of actor.roles.filter(role => role.permissionCodes.includes(action))) {
    for (const unit of units) {
      if (role.dataScope === 'TENANT' || (role.dataScope === 'SELF' && actor.orgUnitId === unit.id) || (role.dataScope === 'SELECTED_ORGS' && role.orgUnitIds.includes(unit.id))) { allowed.add(unit.id); continue; }
      if (role.dataScope !== 'ORG_SUBTREE') continue;
      let current: string | null = unit.id;
      const visited = new Set<string>();
      while (current && !visited.has(current)) {
        if (role.orgUnitIds.includes(current)) { allowed.add(unit.id); break; }
        visited.add(current); current = byId.get(current)?.parentId ?? null;
      }
    }
  }
  return allowed;
}
