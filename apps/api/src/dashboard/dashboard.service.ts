import { Injectable } from '@nestjs/common';
import { EmployeeStatus, HCRequestStatus } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { EmployeeScopeService } from '../platform/employee-scope.service';
import { PrismaService } from '../prisma.service';
import { rolesForPermission } from '../platform/authorization-policy';

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService, private readonly employeeScopes: EmployeeScopeService) {}

  async summary(actor: ActorContext) {
    const employeeWhere = await this.employeeScopes.where(actor, 'employees.read');
    const canReadEmployees = actor.permissionCodes.includes('employees.read');
    const canReadHC = rolesForPermission(actor.roles, 'hc.read').some(role => role.dataScope === 'TENANT');
    const [pendingApprovals, openHCRequests, activeEmployees, unreadMessages] = await Promise.all([
      this.prisma.workflowTask.count({ where: { tenantId: actor.tenantId, assigneeUserId: actor.userId, status: 'PENDING' } }),
      canReadHC ? this.prisma.hCRequest.count({ where: { tenantId: actor.tenantId, status: HCRequestStatus.PENDING } }) : Promise.resolve(0),
      canReadEmployees ? this.prisma.employee.count({ where: { ...employeeWhere, status: EmployeeStatus.ACTIVE } }) : Promise.resolve(0),
      this.prisma.notification.count({ where: { tenantId: actor.tenantId, recipientUserId: actor.userId, readAt: null } }),
    ]);
    return { pendingApprovals, openHCRequests, activeEmployees, unreadMessages };
  }
}
