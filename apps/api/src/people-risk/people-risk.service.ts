import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataScope, Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from '../platform/authorization-policy';
import { PrismaService } from '../prisma.service';
import { writeLocalizedNotifications } from '../notifications/notification-writer';
import { CreateConfidentialReportInput, CreateWarningInput, RespondWarningInput, ReviewWarningInput, UpdateConfidentialReportInput } from './risk.dto';

@Injectable()
export class PeopleRiskService {
  constructor(private readonly prisma: PrismaService) {}
  private require(actor: ActorContext, code: string) { if (!actor.permissionCodes.includes(code)) throw new ForbiddenException(`${code} is required`); }
  private requireTenant(actor: ActorContext, code: string) { this.require(actor, code); if (!rolesForPermission(actor.roles, code).some(role => role.dataScope === DataScope.TENANT)) throw new ForbiddenException(`Tenant-wide ${code} is required`); }
  private async audit(tx: Prisma.TransactionClient, actor: ActorContext, action: string, type: string, id: string) { await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action, resourceType: type, resourceId: id, summary: 'Restricted HR workflow action' } }); }
  private async warning(tx: Prisma.TransactionClient, actor: ActorContext, id: string) {
    const row = await tx.warningRecord.findFirst({ where: { tenantId: actor.tenantId, id } });
    if (!row) throw new NotFoundException('Warning record not found');
    if (row.employeeId !== actor.employeeId) this.requireTenant(actor, 'warning.manage'); else { this.require(actor, 'warning.read_self'); if (!await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: actor.employeeId, userId: actor.userId }, select: { id: true } })) throw new NotFoundException('Employee binding not found'); }
    return row;
  }
  async myWarnings(actor: ActorContext) {
    this.require(actor, 'warning.read_self'); if (!actor.employeeId || !await this.prisma.employee.findFirst({ where: { tenantId: actor.tenantId, id: actor.employeeId, userId: actor.userId }, select: { id: true } })) throw new NotFoundException('Employee binding not found');
    const rows = await this.prisma.warningRecord.findMany({ where: { tenantId: actor.tenantId, employeeId: actor.employeeId }, orderBy: { createdAt: 'desc' } });
    await this.prisma.$transaction(rows.map(row => this.prisma.warningEvent.create({ data: { tenantId: actor.tenantId, warningId: row.id, actorUserId: actor.userId, eventType: 'ACCESSED', details: {} } })));
    return rows;
  }
  async warningQueue(actor: ActorContext) { this.requireTenant(actor, 'warning.read'); const rows = await this.prisma.warningRecord.findMany({ where: { tenantId: actor.tenantId }, orderBy: { createdAt: 'desc' }, take: 100 }); for (const row of rows) await this.prisma.warningEvent.create({ data: { tenantId: actor.tenantId, warningId: row.id, actorUserId: actor.userId, eventType: 'ACCESSED', details: {} } }); await this.audit(this.prisma, actor, 'warning.queue.read', 'warning_record', actor.userId); return rows; }
  async createWarning(actor: ActorContext, input: CreateWarningInput) {
    this.requireTenant(actor, 'warning.manage');
    return this.prisma.$transaction(async tx => { const employee = await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: input.employeeId, status: 'ACTIVE' }, select: { id: true, userId: true } }); if (!employee) throw new NotFoundException('Active employee not found');
      const row = await tx.warningRecord.create({ data: { tenantId: actor.tenantId, employeeId: employee.id, issuedByUserId: actor.userId, subject: input.subject.trim(), details: input.details.trim() } });
      await tx.warningEvent.create({ data: { tenantId: actor.tenantId, warningId: row.id, actorUserId: actor.userId, eventType: 'ISSUED', details: {} } }); if(employee.userId) await writeLocalizedNotifications(tx, [{ tenantId: actor.tenantId, recipientUserId: employee.userId, eventType: 'PRIVATE_HR_RECORD', businessType: 'WARNING_RECORD', businessId: row.id }]); await this.audit(tx, actor, 'warning.create', 'warning_record', row.id); return row;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async respondWarning(actor: ActorContext, id: string, input: RespondWarningInput) {
    this.require(actor, 'warning.read_self'); if (!actor.employeeId) throw new NotFoundException('Employee binding not found');
    const employeeId = actor.employeeId;
    return this.prisma.$transaction(async tx => { const row = await this.warning(tx, actor, id); if (row.version !== input.expectedVersion || !['ISSUED'].includes(row.status)) throw new ConflictException('Warning changed or no longer accepts a response');
      const status = input.action === 'APPEAL' ? 'APPEALED' : 'ACKNOWLEDGED'; const changed = await tx.warningRecord.updateMany({ where: { tenantId: actor.tenantId, id, version: input.expectedVersion, status: 'ISSUED', employeeId }, data: { status, employeeResponse: input.response?.trim() || null, acknowledgedAt: new Date(), version: { increment: 1 } } }); if (!changed.count) throw new ConflictException('Warning changed concurrently');
      await tx.warningEvent.create({ data: { tenantId: actor.tenantId, warningId: id, actorUserId: actor.userId, eventType: status, details: { response: input.response?.trim() || null } } }); await this.audit(tx, actor, `warning.${status.toLowerCase()}`, 'warning_record', id); return tx.warningRecord.findFirstOrThrow({ where: { tenantId: actor.tenantId, id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async reviewWarning(actor: ActorContext, id: string, input: ReviewWarningInput) {
    this.requireTenant(actor, 'warning.manage');
    return this.prisma.$transaction(async tx => { const row = await tx.warningRecord.findFirst({ where: { tenantId: actor.tenantId, id } }); if (!row) throw new NotFoundException('Warning record not found'); if (row.version !== input.expectedVersion || !['ACKNOWLEDGED','APPEALED'].includes(row.status)) throw new ConflictException('Warning changed or is not ready for review');
      const changed = await tx.warningRecord.updateMany({ where: { tenantId: actor.tenantId, id, version: input.expectedVersion, status: row.status }, data: { status: input.status, reviewNote: input.note.trim(), reviewedAt: new Date(), reviewedByUserId: actor.userId, version: { increment: 1 } } }); if (!changed.count) throw new ConflictException('Warning changed concurrently');
      await tx.warningEvent.create({ data: { tenantId: actor.tenantId, warningId: id, actorUserId: actor.userId, eventType: input.status, details: { note: input.note.trim() } } }); await this.audit(tx, actor, 'warning.review', 'warning_record', id); return tx.warningRecord.findFirstOrThrow({ where: { tenantId: actor.tenantId, id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async warningHistory(actor: ActorContext, id: string) { await this.warning(this.prisma, actor, id); await this.prisma.warningEvent.create({ data: { tenantId: actor.tenantId, warningId: id, actorUserId: actor.userId, eventType: 'ACCESSED', details: {} } }); return this.prisma.warningEvent.findMany({ where: { tenantId: actor.tenantId, warningId: id }, orderBy: { createdAt: 'asc' } }); }
  async submitReport(actor: ActorContext, input: CreateConfidentialReportInput) {
    this.require(actor, 'report.submit');
    return this.prisma.$transaction(async tx => { if (input.subjectEmployeeId && !await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: input.subjectEmployeeId }, select: { id: true } })) throw new NotFoundException('Employee not found');
      const row = await tx.confidentialReport.create({ data: { tenantId: actor.tenantId, subjectEmployeeId: input.subjectEmployeeId ?? null, category: input.category.trim(), subject: input.subject.trim(), details: input.details.trim() } });
      if (input.named) await tx.confidentialReportIdentity.create({ data: { tenantId: actor.tenantId, reportId: row.id, submitterUserId: actor.userId, named: true } });
      await tx.confidentialReportEvent.create({ data: { tenantId: actor.tenantId, reportId: row.id, actorUserId: input.named ? actor.userId : null, eventType: 'SUBMITTED' } }); if (input.named) await this.audit(tx, actor, 'report.submit', 'confidential_report', row.id); return { id: row.id, status: row.status, named: input.named };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  private async recordReportAccess(actor: ActorContext, id: string) { await this.prisma.confidentialReportEvent.create({ data: { tenantId: actor.tenantId, reportId: id, actorUserId: actor.userId, eventType: 'ACCESSED' } }); await this.audit(this.prisma, actor, 'report.read', 'confidential_report', id); }
  async reportQueue(actor: ActorContext) { this.requireTenant(actor, 'report.handle'); const rows = await this.prisma.confidentialReport.findMany({ where: { tenantId: actor.tenantId }, select: { id: true, category: true, subject: true, details: true, status: true, version: true, createdAt: true, subjectEmployee: { select: { employeeNo: true, fullName: true } } }, orderBy: { createdAt: 'desc' }, take: 100 }); for (const row of rows) await this.recordReportAccess(actor, row.id); return rows; }
  async myReports(actor: ActorContext) { this.require(actor, 'report.submit'); const rows=await this.prisma.confidentialReport.findMany({ where: { tenantId: actor.tenantId, identity: { is: { named: true, submitterUserId: actor.userId } } }, select: { id: true, status: true, category: true, subject: true, submitterFeedback: true, version: true, createdAt: true }, orderBy: { createdAt: 'desc' } }); for(const row of rows) await this.recordReportAccess(actor,row.id); return rows; }
  async reportDetail(actor: ActorContext, id: string) { this.requireTenant(actor, 'report.handle'); const row = await this.prisma.confidentialReport.findFirst({ where: { tenantId: actor.tenantId, id }, select: { id: true, category: true, subject: true, details: true, status: true, version: true, createdAt: true, subjectEmployee: { select: { employeeNo: true, fullName: true } } } }); if (!row) throw new NotFoundException('Confidential report not found'); await this.recordReportAccess(actor, id); return row; }
  async reportIdentity(actor: ActorContext, id: string) { this.requireTenant(actor, 'report.handle'); this.requireTenant(actor, 'report.identity'); if (!await this.prisma.confidentialReport.findFirst({ where: { tenantId: actor.tenantId, id }, select: { id: true } })) throw new NotFoundException('Confidential report not found'); await this.recordReportAccess(actor, id); return this.prisma.confidentialReportIdentity.findFirst({ where: { tenantId: actor.tenantId, reportId: id }, select: { named: true, submitter: { select: { id: true, displayName: true, email: true } } } }); }
  async updateReport(actor: ActorContext, id: string, input: UpdateConfidentialReportInput) {
    this.requireTenant(actor, 'report.handle');
    return this.prisma.$transaction(async tx => { const row = await tx.confidentialReport.findFirst({ where: { tenantId: actor.tenantId, id } }); if (!row) throw new NotFoundException('Confidential report not found'); const allowed: Record<string, string[]> = { SUBMITTED: ['TRIAGED'], TRIAGED: ['INVESTIGATING'], INVESTIGATING: ['FEEDBACK_SENT'], FEEDBACK_SENT: ['CLOSED'] }; if (row.version !== input.expectedVersion || !allowed[row.status]?.includes(input.status)) throw new ConflictException('Report changed or status transition is invalid');
      const changed = await tx.confidentialReport.updateMany({ where: { tenantId: actor.tenantId, id, version: input.expectedVersion, status: row.status }, data: { status: input.status, ...(input.status === 'FEEDBACK_SENT' ? { submitterFeedback: input.note.trim() } : {}), version: { increment: 1 } } }); if (!changed.count) throw new ConflictException('Report changed concurrently'); await tx.confidentialReportEvent.create({ data: { tenantId: actor.tenantId, reportId: id, actorUserId: actor.userId, eventType: input.status, note: input.note.trim() } }); await this.audit(tx, actor, 'report.update', 'confidential_report', id); return tx.confidentialReport.findFirstOrThrow({ where: { tenantId: actor.tenantId, id }, select: { id: true, status: true, version: true } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async reportHistory(actor: ActorContext, id: string) { this.requireTenant(actor, 'report.handle'); if (!await this.prisma.confidentialReport.findFirst({ where: { tenantId: actor.tenantId, id }, select: { id: true } })) throw new NotFoundException('Confidential report not found'); await this.recordReportAccess(actor, id); return this.prisma.confidentialReportEvent.findMany({ where: { tenantId: actor.tenantId, reportId: id }, orderBy: { createdAt: 'asc' } }); }
}
