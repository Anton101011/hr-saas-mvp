export type WorkflowRolePermission = { permissionCodes: string[] };

const approverPermissionByBusinessType: Record<string, string> = {
  HC_REQUEST: 'hc.approve',
  LEAVE_REQUEST: 'leave.approve',
  ATTENDANCE_CORRECTION: 'attendance.approve_correction',
  EMPLOYEE_TRANSFER: 'employees.transfer',
  EMPLOYEE_SEPARATION: 'employees.separate',
  SALARY_CHANGE: 'payroll.salary_change',
  LEARNING_NOMINATION: 'learning.assign',
};

export function workflowApproverPermission(businessType: string) {
  return approverPermissionByBusinessType[businessType] ?? '';
}

export function workflowApproverRoles<T extends WorkflowRolePermission>(roles: T[], businessType: string) {
  const permission = workflowApproverPermission(businessType);
  return roles.filter(role => role.permissionCodes.includes(permission));
}
