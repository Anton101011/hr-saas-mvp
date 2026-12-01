import { Controller, Get, Module, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { APP_GUARD } from '@nestjs/core';
import { AuthModule } from './auth/auth.module';
import { DatabaseModule } from './database.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { PermissionGuard } from './auth/permission.guard';
import { Public } from './auth/auth.decorators';
import { RolesModule } from './roles/roles.module';
import { PeopleModule } from './people/people.module';
import { WorkflowsModule } from './workflows/workflows.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { AccountsModule } from './accounts/accounts.module';
import { ServicesModule } from './services/services.module';
import { AuditModule } from './audit/audit.module';
import { LearningModule } from './learning/learning.module';
import { BlacklistModule } from './blacklist/blacklist.module';
import { AttendanceModule } from './attendance/attendance.module';
import { NotificationsModule } from './notifications/notifications.module';
import { HeadcountModule } from './headcount/headcount.module';
import { PayrollModule } from './payroll/payroll.module';
import { CertificatesModule } from './certificates/certificates.module';
import { PerformanceModule } from './performance/performance.module';
import { TalentModule } from './talent/talent.module';
import { PeopleRiskModule } from './people-risk/people-risk.module';

@Controller('v1/health')
class HealthController {
  constructor(private readonly prisma: PrismaService) {}
  @Get()
  @Public()
  getHealth() {
    return { status: 'ok', service: 'northstar-api' };
  }

  @Get('ready')
  @Public()
  async getReadiness() {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.prisma.$queryRaw`SELECT 1 AS ready`,
        new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Readiness timeout')), 2000); }),
      ]);
      return { status: 'ready', service: 'northstar-api' };
    } catch {
      throw new ServiceUnavailableException('Service dependencies unavailable');
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  }
}

@Module({
  imports: [DatabaseModule, AuthModule, RolesModule, PeopleModule, WorkflowsModule, DashboardModule, HeadcountModule, NotificationsModule, AttendanceModule, LearningModule, BlacklistModule, ServicesModule, AuditModule, AccountsModule, PayrollModule, CertificatesModule, PerformanceModule, TalentModule, PeopleRiskModule],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionGuard },
  ],
})
export class AppModule {}
