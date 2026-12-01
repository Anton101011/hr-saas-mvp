import { EmployeeChangeExecutionService } from './platform/employee-change-execution.service';
import { OrganizationSnapshotService } from './platform/organization-snapshot.service';
import { OrganizationCapacityService } from './platform/organization-capacity.service';
import { HCScopeService } from './platform/hc-scope.service';
import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { AuditService } from './platform/audit.service';
import { EmployeeScopeService } from './platform/employee-scope.service';
import { PositionLedgerService } from './platform/position-ledger.service';

@Global()
@Module({ providers: [EmployeeChangeExecutionService, OrganizationSnapshotService, OrganizationCapacityService, HCScopeService, PrismaService, AuditService, EmployeeScopeService, PositionLedgerService], exports: [EmployeeChangeExecutionService, OrganizationSnapshotService, OrganizationCapacityService, HCScopeService, PrismaService, AuditService, EmployeeScopeService, PositionLedgerService] })
export class DatabaseModule {}
