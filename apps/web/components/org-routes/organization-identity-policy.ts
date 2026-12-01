export type OrganizationIdentityFields = { legalEntityId?: string | null; operatingUnitId?: string | null };
export function organizationIdentityPatch(current: OrganizationIdentityFields, values: OrganizationIdentityFields, canManage: boolean): OrganizationIdentityFields {
  if (!canManage) return {};
  const patch: OrganizationIdentityFields = {};
  for (const key of ['legalEntityId', 'operatingUnitId'] as const) if (Object.hasOwn(values, key) && (current[key] ?? null) !== (values[key] ?? null)) patch[key] = values[key] || null;
  return patch;
}
