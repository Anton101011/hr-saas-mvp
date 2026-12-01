import { departmentTree } from './department-model';
export type TypeRule = { type: string; allowedParents: readonly string[]; rootAllowed: boolean };
type Unit = { id: string; parentId: string | null; name: string; code: string; type: string; active?: boolean };
type Selection = { type: string; parentId?: string | null };
export function organizationTypeIssue(rules: readonly TypeRule[] | undefined, previous: Unit | null | undefined, next: Selection, units: Unit[]) {
  if (!rules || (previous && previous.type === next.type && previous.parentId === (next.parentId ?? null))) return null;
  const rule = rules.find(row => row.type === next.type), parent = units.find(row => row.id === next.parentId);
  if (rule && ((!next.parentId && !rule.rootAllowed) || (parent && !rule.allowedParents.includes(parent.type)))) return { code: 'INVALID_PARENT_TYPE', type: next.type, parentType: parent?.type ?? null };
  if (previous) for (const child of units.filter(row => row.active !== false && row.parentId === previous.id)) {
    const childRule = rules.find(row => row.type === child.type);
    if (childRule && !childRule.allowedParents.includes(next.type)) return { code: 'INVALID_CHILD_TYPE', type: child.type, parentType: next.type };
  }
  return null;
}
export function organizationParentOptions(units: Unit[], previous: Unit | undefined, type: string, rules: readonly TypeRule[] | undefined) {
  return departmentTree(units, previous?.id).map(option => ({ ...option, disabled: option.disabled || !!organizationTypeIssue(rules, previous, { type, parentId: option.value }, units) }));
}
