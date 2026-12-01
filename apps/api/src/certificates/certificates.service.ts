import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CertificateRequestStatus, CertificateType, DataScope, Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from '../platform/authorization-policy';
import { effectiveAt } from '../platform/effective-period';
import { PrismaService } from '../prisma.service';
import { CertificateRequestInput, CertificateReviewInput } from './certificates.dto';

type Tx = Prisma.TransactionClient;
const requestSelect = { id: true, employeeId: true, requesterUserId: true, type: true, status: true, sourcePayslipId: true, version: true, createdAt: true, reviewedAt: true, reviewNote: true } as const;

@Injectable()
export class CertificatesService {
  constructor(private readonly prisma: PrismaService) {}

  private requireSelf(actor: ActorContext, permission: 'certificates.read_self' | 'certificates.request_self') {
    if (!actor.permissionCodes.includes(permission)) throw new ForbiddenException(`${permission} is required`);
  }

  private requireManager(actor: ActorContext) {
    if (!rolesForPermission(actor.roles, 'certificates.manage').some(role => role.dataScope === DataScope.TENANT)) throw new ForbiddenException('Tenant-wide certificates.manage is required');
  }

  private async linkedEmployee(tx: Tx, actor: ActorContext) {
    if (!actor.employeeId) throw new NotFoundException('Employee binding not found');
    const employee = await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: actor.employeeId, userId: actor.userId }, select: { id: true } });
    if (!employee) throw new NotFoundException('Employee binding not found');
    return employee;
  }

  private async audit(tx: Tx, actor: ActorContext, action: string, id: string) {
    await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action, resourceType: 'certificate', resourceId: id, summary: 'Certificate workflow action' } });
  }

  async createRequest(actor: ActorContext, input: CertificateRequestInput) {
    this.requireSelf(actor, 'certificates.request_self');
    if (input.type === 'PAYROLL' && !input.sourcePayslipId) throw new BadRequestException('Select a published payslip for a payroll certificate');
    if (input.type === 'EMPLOYMENT' && input.sourcePayslipId) throw new BadRequestException('Employment certificates do not accept a payslip source');
    return this.prisma.$transaction(async tx => {
      const employee = await this.linkedEmployee(tx, actor);
      if (input.type === 'PAYROLL') {
        const payslip = await tx.payslip.findFirst({ where: { tenantId: actor.tenantId, id: input.sourcePayslipId, employeeId: employee.id, status: 'PUBLISHED', batch: { status: 'PUBLISHED' } }, select: { id: true } });
        if (!payslip) throw new NotFoundException('Published payslip not found');
      }
      const request = await tx.certificateRequest.create({ data: { tenantId: actor.tenantId, employeeId: employee.id, requesterUserId: actor.userId, type: input.type as CertificateType, sourcePayslipId: input.sourcePayslipId ?? null }, select: requestSelect });
      await this.audit(tx, actor, 'certificate.request.create', request.id);
      return request;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(error => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') throw new ConflictException('Certificate request changed concurrently');
      throw error;
    });
  }

  async mine(actor: ActorContext) {
    this.requireSelf(actor, 'certificates.read_self');
    return this.prisma.$transaction(async tx => {
      const employee = await this.linkedEmployee(tx, actor);
      const items = await tx.certificateRequest.findMany({ where: { tenantId: actor.tenantId, employeeId: employee.id, requesterUserId: actor.userId }, select: { ...requestSelect, issue: { select: { id: true, type: true, issuedAt: true, templateVersion: true, snapshot: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 50 });
      return { linked: true, items };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async queue(actor: ActorContext) {
    this.requireManager(actor);
    return this.prisma.certificateRequest.findMany({
      where: { tenantId: actor.tenantId },
      select: { ...requestSelect, employee: { select: { employeeNo: true, fullName: true, status: true } }, issue: { select: { id: true, type: true, issuedAt: true, templateVersion: true, snapshot: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100,
    });
  }

  private async issuerFacts(tx: Tx, tenantId: string, employeeId: string, at: Date) {
    const assignment = await tx.employmentAssignment.findFirst({
      where: { tenantId, employeeId, kind: 'PRIMARY', cancelledAt: null, ...effectiveAt(at) },
      orderBy: [{ validFrom: 'desc' }, { id: 'desc' }],
      select: { position: { select: { versions: { where: { active: true, ...effectiveAt(at) }, orderBy: [{ validFrom: 'desc' }, { id: 'desc' }], take: 1, select: { title: true, orgUnitId: true } } } } },
    });
    const position = assignment?.position.versions[0];
    if (!position) throw new ConflictException('No effective primary position is available for this certificate');
    const org = await tx.orgUnitVersion.findFirst({ where: { tenantId, orgUnitId: position.orgUnitId, active: true, recordedTo: null, ...effectiveAt(at) }, select: { name: true, legalEntityId: true } });
    if (!org?.legalEntityId) throw new ConflictException('The effective organization has no configured legal issuing identity');
    const identity = await tx.organizationIdentity.findFirst({ where: { tenantId, id: org.legalEntityId, kind: 'LEGAL_ENTITY' }, select: { id: true, code: true } });
    const version = await tx.organizationIdentityVersion.findFirst({ where: { tenantId, identityId: org.legalEntityId, active: true, recordedTo: null, ...effectiveAt(at) }, orderBy: [{ versionNo: 'desc' }, { id: 'desc' }], select: { id: true, name: true, versionNo: true } });
    if (!identity || !version) throw new ConflictException('The legal issuing identity has no effective version');
    return { identity, version, organizationName: org.name, positionTitle: position.title };
  }

  async issue(actor: ActorContext, id: string, input: CertificateReviewInput) {
    this.requireManager(actor);
    return this.prisma.$transaction(async tx => {
      const request = await tx.certificateRequest.findFirst({ where: { tenantId: actor.tenantId, id }, select: { ...requestSelect, employee: { select: { employeeNo: true, fullName: true, status: true, hireDate: true } } } });
      if (!request) throw new NotFoundException('Certificate request not found');
      if (request.status !== CertificateRequestStatus.PENDING || request.version !== input.expectedVersion) throw new ConflictException('Certificate request is no longer pending at this version');
      const issuedAt = new Date();
      let sourcePayslipId: string | null = null;
      let employeeNo = request.employee.employeeNo, fullName = request.employee.fullName;
      let facts: Record<string, string | number>;
      let issuerAt = issuedAt;
      if (request.type === CertificateType.EMPLOYMENT) {
        if (request.employee.status !== 'ACTIVE' || !request.employee.hireDate) throw new ConflictException('An active employee with a recorded hire date is required');
        const issuer = await this.issuerFacts(tx, actor.tenantId, request.employeeId, issuedAt);
        facts = { kind: request.type, employeeNo, fullName, hireDate: request.employee.hireDate.toISOString().slice(0, 10), positionTitle: issuer.positionTitle, organizationName: issuer.organizationName, issuerName: issuer.version.name, issuerCode: issuer.identity.code, issuerIdentityVersion: issuer.version.versionNo, issuedAt: issuedAt.toISOString(), text: `Declaramos que ${fullName}, identificado(a) pelo registro ${employeeNo}, mantém vínculo empregatício ativo desde ${request.employee.hireDate.toISOString().slice(0, 10)}, no cargo de ${issuer.positionTitle}, na unidade ${issuer.organizationName}. Documento emitido por ${issuer.version.name} (código ${issuer.identity.code}) em ${issuedAt.toISOString().slice(0, 10)}.` };
        const claimed = await tx.certificateRequest.updateMany({ where: { tenantId: actor.tenantId, id, status: 'PENDING', version: input.expectedVersion }, data: { status: 'ISSUED', version: { increment: 1 }, reviewedByUserId: actor.userId, reviewedAt: issuedAt, reviewNote: input.note?.trim() || null } });
        if (!claimed.count) throw new ConflictException('Certificate request changed concurrently');
        const issue = await tx.certificateIssue.create({ data: { tenantId: actor.tenantId, requestId: id, employeeId: request.employeeId, issuedByUserId: actor.userId, issuerIdentityId: issuer.identity.id, issuerIdentityVersionId: issuer.version.id, type: request.type, templateVersion: 1, issuedAt, snapshot: facts } });
        await this.audit(tx, actor, 'certificate.issue', issue.id);
        return issue;
      }
      if (!request.sourcePayslipId) throw new ConflictException('A published payslip source is required');
      const slip = await tx.payslip.findFirst({ where: { tenantId: actor.tenantId, id: request.sourcePayslipId, employeeId: request.employeeId, status: 'PUBLISHED', batch: { status: 'PUBLISHED' } }, select: { id: true, netAmount: true, currency: true, snapshotTakenAt: true, employeeNoSnapshot: true, fullNameSnapshot: true, batch: { select: { period: true } } } });
      if (!slip?.snapshotTakenAt || !slip.employeeNoSnapshot || !slip.fullNameSnapshot) throw new ConflictException('The published payslip is missing required historical snapshots');
      employeeNo = slip.employeeNoSnapshot; fullName = slip.fullNameSnapshot; sourcePayslipId = slip.id; issuerAt = slip.snapshotTakenAt;
      const issuer = await this.issuerFacts(tx, actor.tenantId, request.employeeId, issuerAt);
      facts = { kind: request.type, employeeNo, fullName, period: slip.batch.period, netAmount: slip.netAmount.toFixed(2), currency: slip.currency, payslipId: slip.id, issuerName: issuer.version.name, issuerCode: issuer.identity.code, issuerIdentityVersion: issuer.version.versionNo, issuedAt: issuedAt.toISOString(), text: `Declaramos, com base no demonstrativo salarial publicado, que ${fullName}, registro ${employeeNo}, recebeu o valor líquido informado de ${slip.netAmount.toFixed(2)} ${slip.currency} referente ao período ${slip.batch.period}. Este documento não representa salário-base nem substitui o demonstrativo de pagamento. Emitido por ${issuer.version.name} (código ${issuer.identity.code}) em ${issuedAt.toISOString().slice(0, 10)}.` };
      const claimed = await tx.certificateRequest.updateMany({ where: { tenantId: actor.tenantId, id, status: 'PENDING', version: input.expectedVersion }, data: { status: 'ISSUED', version: { increment: 1 }, reviewedByUserId: actor.userId, reviewedAt: issuedAt, reviewNote: input.note?.trim() || null } });
      if (!claimed.count) throw new ConflictException('Certificate request changed concurrently');
      const issue = await tx.certificateIssue.create({ data: { tenantId: actor.tenantId, requestId: id, employeeId: request.employeeId, issuedByUserId: actor.userId, issuerIdentityId: issuer.identity.id, issuerIdentityVersionId: issuer.version.id, sourcePayslipId, type: request.type, templateVersion: 1, issuedAt, snapshot: facts } });
      await this.audit(tx, actor, 'certificate.issue', issue.id);
      return issue;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(error => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') throw new ConflictException('Certificate request changed concurrently');
      throw error;
    });
  }

  async reject(actor: ActorContext, id: string, input: CertificateReviewInput) {
    this.requireManager(actor);
    return this.prisma.$transaction(async tx => {
      const request = await tx.certificateRequest.findFirst({ where: { tenantId: actor.tenantId, id }, select: { status: true, version: true } });
      if (!request) throw new NotFoundException('Certificate request not found');
      if (request.status !== CertificateRequestStatus.PENDING || request.version !== input.expectedVersion) throw new ConflictException('Certificate request is no longer pending at this version');
      const claimed = await tx.certificateRequest.updateMany({ where: { tenantId: actor.tenantId, id, status: 'PENDING', version: input.expectedVersion }, data: { status: 'REJECTED', version: { increment: 1 }, reviewedByUserId: actor.userId, reviewedAt: new Date(), reviewNote: input.note?.trim() || null } });
      if (!claimed.count) throw new ConflictException('Certificate request changed concurrently');
      await this.audit(tx, actor, 'certificate.reject', id);
      return tx.certificateRequest.findFirstOrThrow({ where: { tenantId: actor.tenantId, id }, select: requestSelect });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async download(actor: ActorContext, id: string) {
    this.requireSelf(actor, 'certificates.read_self');
    return this.prisma.$transaction(async tx => {
      const employee = await this.linkedEmployee(tx, actor);
      const issue = await tx.certificateIssue.findFirst({ where: { tenantId: actor.tenantId, id, employeeId: employee.id }, select: { id: true, type: true, issuedAt: true, templateVersion: true, snapshot: true } });
      if (!issue) throw new NotFoundException('Certificate issue not found');
      await this.audit(tx, actor, 'certificate.download', id);
      return issue;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
}
