import type { RoleFieldPolicy } from '@northstar/contracts';
export type EmployeeFieldPolicy = RoleFieldPolicy;
export function employeeFieldPolicies(permissionCodes: string[], policies: EmployeeFieldPolicy[]) {
  return (['email', 'phone'] as const).map(field => policies.find(policy => policy.resource === 'employee' && policy.field === field) ?? { resource: 'employee' as const, field, readMode: permissionCodes.includes('employees.read_private') ? 'FULL' as const : 'HIDDEN' as const, editable: permissionCodes.some(code => code === 'employees.create' || code === 'employees.update') });
}
