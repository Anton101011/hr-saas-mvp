import { Prisma } from '@northstar/database';

export function employeeWorkProfile(employee: Prisma.EmployeeGetPayload<{}>) {
  return {
    id: employee.id,
    tenantId: employee.tenantId,
    userId: employee.userId,
    employeeNo: employee.employeeNo,
    fullName: employee.fullName,
    orgUnitId: employee.orgUnitId,
    positionId: employee.positionId,
    supervisorUserId: employee.supervisorUserId,
    hireDate: employee.hireDate,
    status: employee.status,
  };
}

export function employeeMutationAudit(employee: ReturnType<typeof employeeWorkProfile>) {
  return {
    id: employee.id,
    employeeNo: employee.employeeNo,
    orgUnitId: employee.orgUnitId,
    positionId: employee.positionId,
    supervisorUserId: employee.supervisorUserId,
    status: employee.status,
  };
}
