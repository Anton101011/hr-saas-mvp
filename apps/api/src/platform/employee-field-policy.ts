import { ActorRole } from '../auth/auth.types';

export const employeePrivateFields = ['email', 'phone'] as const;
export type EmployeePrivateField = typeof employeePrivateFields[number];
export type EmployeeFieldPolicy = { resource: string; field: string; readMode: string; editable: boolean };
type FieldRole = ActorRole & { fieldPolicies?: EmployeeFieldPolicy[] };
type Source = 'FIELD_POLICY' | 'LEGACY_PERMISSION' | 'SELF' | 'NONE';
type ReadMode = 'HIDDEN' | 'MASKED' | 'FULL';
export type EmployeeFieldAccess = { readMode: ReadMode; editable: boolean; source: Source; writeSource: Source };

export function initialEmployeeFieldPolicies(permissionCodes: string[]) {
  return employeePrivateFields.map(field => ({ resource: 'employee' as const, field,
    readMode: permissionCodes.includes('employees.read_private') ? 'FULL' as const : 'HIDDEN' as const,
    editable: permissionCodes.some(code => ['employees.create', 'employees.update'].includes(code)),
  }));
}

export function employeeFieldAccess(field: EmployeePrivateField, readRoles: FieldRole[], writeRoles: FieldRole[], self = false): EmployeeFieldAccess {
  let readMode: ReadMode = self ? 'FULL' : 'HIDDEN';
  let source: Source = self ? 'SELF' : 'NONE';
  const rank = { HIDDEN: 0, MASKED: 1, FULL: 2 };
  if (!self) for (const role of readRoles) {
    const policy = role.fieldPolicies?.find(item => item.resource === 'employee' && item.field === field);
    const mode = policy ? policy.readMode : 'FULL';
    if (['HIDDEN', 'MASKED', 'FULL'].includes(mode) && (rank[mode as ReadMode] > rank[readMode] || (rank[mode as ReadMode] === rank[readMode] && policy && source !== 'FIELD_POLICY'))) {
      readMode = mode as ReadMode;
      source = policy ? 'FIELD_POLICY' : 'LEGACY_PERMISSION';
    }
  }
  let editable = false;
  let writeSource: Source = 'NONE';
  for (const role of writeRoles) {
    const policy = role.fieldPolicies?.find(item => item.resource === 'employee' && item.field === field);
    if (policy && !editable && writeSource === 'NONE') writeSource = 'FIELD_POLICY';
    if (!policy || policy.editable) {
      editable = true;
      writeSource = policy ? 'FIELD_POLICY' : 'LEGACY_PERMISSION';
      if (policy) break;
    }
  }
  return { readMode, editable, source, writeSource };
}

export function employeeFieldValue(field: EmployeePrivateField, value: string | null | undefined, mode: ReadMode) {
  if (mode === 'HIDDEN') return undefined;
  if (mode === 'FULL' || value == null) return value;
  return field === 'email' ? '***@***' : '***';
}
