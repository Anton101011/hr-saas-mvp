import { recruitingCandidate, recruitingCandidateSelect, recruitingOffer, recruitingOfferSelect } from './recruiting-projection';
import { assertNotBlacklisted, normalizeEmail, normalizePhone } from '../platform/blacklist-policy';
import { endEmployeeAffiliations } from '../platform/employee-affiliations';
import { OrganizationCapacityService } from '../platform/organization-capacity.service';
import { capacityViolation } from '../platform/position-ledger-policy';
import { HCScopeService } from '../platform/hc-scope.service';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CandidateStatus, HCRequestStatus, OfferStatus, Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { PrismaService } from '../prisma.service';
import { WorkflowService } from '../workflows/workflow.service';
import { CandidateInput, HCBudgetInput, HCRequestInput, OfferInput, OfferStatusInput } from './headcount.dto';
import { fteUnits, PositionLedgerService } from '../platform/position-ledger.service';

const activeOfferStatuses = [OfferStatus.DRAFT, OfferStatus.SENT, OfferStatus.ACCEPTED];

@Injectable()
export class HeadcountService {
  constructor(private readonly prisma: PrismaService, private readonly workflows: WorkflowService, private readonly ledger: PositionLedgerService, private readonly scopes: HCScopeService, private readonly organizationCapacity: OrganizationCapacityService) {}

  async listBudgets(actor: ActorContext, fiscalYear?: number) {
    const tenantId = actor.tenantId;
    const ids = await this.scopes.ids(this.prisma, actor, 'hc.read');
    const budgets = await this.prisma.hCBudget.findMany({
      where: { tenantId, orgUnitId: { in: ids }, ...(fiscalYear ? { fiscalYear } : {}) },
      orderBy: [{ fiscalYear: 'desc' }, { orgUnitId: 'asc' }, { positionId: 'asc' }],
    });
    const now = new Date(), isOpen = (budget: { fiscalYear: number }): boolean => budget.fiscalYear >= now.getUTCFullYear();
    const [positions, usage] = await Promise.all([
      this.ledger.snapshotMany(this.prisma, tenantId, budgets.map(budget => budget.positionId), now),
      this.ledger.budgetUsageMany(this.prisma, tenantId, budgets.filter(isOpen), now),
    ]);
    return Promise.all(budgets.map(async budget => {
      const available = isOpen(budget);
      const occupiedCount = available ? usage.get(budget.id) ?? 0 : null;
      const position = positions.get(budget.positionId) ?? await this.ledger.snapshot(this.prisma, tenantId, budget.positionId, now);
      return { ...budget, orgUnit: position.orgUnit, position, occupiedCount, remainingCount: occupiedCount === null ? null : Math.max(0, Math.min(budget.plannedCount, position.active ? position.approvedHc : 0) - occupiedCount), usageBasis: available ? 'CURRENT_AND_SCHEDULED_IN_YEAR' : 'HISTORICAL_USAGE_UNAVAILABLE' };
    }));
  }

  async upsertBudget(actor: ActorContext, input: HCBudgetInput) {
    if (!actor.roles.some(role => role.dataScope === 'TENANT' && role.permissionCodes.includes('hc.create'))) throw new ForbiddenException('Only tenant-wide HC administrators can amend approved budgets');
    if (input.fiscalYear < new Date().getUTCFullYear()) throw new BadRequestException('Historical headcount budget amendments are not supported');
    return this.prisma.$transaction(async (tx) => {
      const start = new Date(Date.UTC(input.fiscalYear, 0, 1));
      const snapshot = await this.ledger.snapshot(tx, actor.tenantId, input.positionId, start > new Date() ? start : new Date());
      if (snapshot.orgUnitId !== input.orgUnitId || !snapshot.orgUnit.active) throw new BadRequestException('Budget organization and effective position must match');
      const unit = { id: input.orgUnitId }, position = { id: input.positionId };
      if (!snapshot.active || input.plannedCount > snapshot.approvedHc) throw new BadRequestException('Budget exceeds the effective position headcount capacity');
      const budget = await tx.hCBudget.upsert({
        where: { tenantId_orgUnitId_positionId_fiscalYear: { tenantId: actor.tenantId, orgUnitId: unit.id, positionId: position.id, fiscalYear: input.fiscalYear } },
        create: { tenantId: actor.tenantId, orgUnitId: unit.id, positionId: position.id, fiscalYear: input.fiscalYear, plannedCount: input.plannedCount },
        update: { plannedCount: input.plannedCount },
      });
      if (input.plannedCount < await this.getBudgetUsage(tx, budget)) throw new ConflictException('Planned headcount cannot be lower than occupied and reserved positions');
      await tx.auditLog.create({ data: {
        tenantId: actor.tenantId, actorUserId: actor.userId, action: 'hc.budget.upsert', resourceType: 'hc_budget', resourceId: budget.id,
        summary: `Set ${input.fiscalYear} headcount budget to ${input.plannedCount}`,
      } });
      return budget;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async listRequests(actor: ActorContext, status?: string, page = 1) {
    const ids = await this.scopes.ids(this.prisma, actor, 'hc.read');
    const selfOnly = !actor.roles.some(role => role.permissionCodes.includes('hc.read') && role.dataScope !== 'SELF');
    const where = { tenantId: actor.tenantId, orgUnitId: { in: ids }, ...(selfOnly ? { requesterUserId: actor.userId } : {}), ...(status ? { status: status as HCRequestStatus } : {}) };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.hCRequest.findMany({ where, include: { orgUnit: true, position: true, requester: { select: { displayName: true } } }, orderBy: { createdAt: 'desc' }, skip: (page - 1) * 20, take: 20 }),
      this.prisma.hCRequest.count({ where }),
    ]);
    const at = new Date();
    const positions = await this.ledger.snapshotMany(this.prisma, actor.tenantId, items.map(request => request.positionId), at);
    const rows = await Promise.all(items.map(async request => { const position = positions.get(request.positionId) ?? await this.ledger.snapshot(this.prisma, actor.tenantId, request.positionId, at); return { ...request, position, orgUnit: position.orgUnit }; }));
    return { items: rows, page, total };
  }

  async createRequest(actor: ActorContext, input: HCRequestInput) {
    await this.scopes.assert(this.prisma, actor, 'hc.create', input.orgUnitId);
    const budget = await this.prisma.hCBudget.findFirst({
      where: { id: input.budgetId, tenantId: actor.tenantId, orgUnitId: input.orgUnitId, positionId: input.positionId },
    });
    if (!budget) throw new BadRequestException('Headcount budget does not match the selected organization and position');
    if (new Date(`${input.neededBy}T00:00:00.000Z`).getUTCFullYear() !== budget.fiscalYear) {
      throw new BadRequestException('Needed-by date must fall within the selected budget year');
    }
    return this.prisma.$transaction(async (tx) => {
      await this.scopes.assert(tx, actor, 'hc.create', input.orgUnitId);
      await this.assertRequestFits(tx, budget, input.requestedCount, new Date(`${input.neededBy}T00:00:00.000Z`));
      const request = await tx.hCRequest.create({
        data: {
          tenantId: actor.tenantId,
          requestNo: `HC-${randomUUID().slice(0, 12).toUpperCase()}`,
          budgetId: budget.id,
          orgUnitId: input.orgUnitId,
          positionId: input.positionId,
          requesterUserId: actor.userId,
          requestedCount: input.requestedCount,
          reason: input.reason.trim(),
          neededBy: new Date(`${input.neededBy}T00:00:00.000Z`),
        },
      });
      await tx.auditLog.create({ data: {
        tenantId: actor.tenantId, actorUserId: actor.userId, action: 'hc.request.create', resourceType: 'hc_request', resourceId: request.id,
        summary: `Created HC request ${request.requestNo}`,
      } });
      return request;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async submitRequest(actor: ActorContext, requestId: string) {
    return this.prisma.$transaction(async (tx) => {
      const request = await tx.hCRequest.findFirst({ where: { id: requestId, tenantId: actor.tenantId, status: HCRequestStatus.DRAFT } });
      if (!request) throw new NotFoundException('Draft HC request not found');
      await this.scopes.assert(tx, actor, 'hc.submit', request.orgUnitId);
      if (request.requesterUserId !== actor.userId && !actor.roles.some(role => role.permissionCodes.includes('hc.submit') && role.dataScope === 'TENANT')) throw new ForbiddenException('Only the requester may submit this draft');
      const budget = await tx.hCBudget.findFirst({ where: { id: request.budgetId, tenantId: actor.tenantId } });
      if (!budget) throw new NotFoundException('Headcount budget not found');
      if (budget.fiscalYear < new Date().getUTCFullYear()) throw new ConflictException('Cannot submit an HC request against an expired budget year');
      await this.assertRequestFits(tx, budget, request.requestedCount, request.neededBy);
      const workflow = await this.workflows.startInTransaction(tx, actor, 'HC_REQUEST', request.id);
      const updated = await tx.hCRequest.update({ where: { id: request.id }, data: { status: HCRequestStatus.PENDING, workflowId: workflow.id } });
      await tx.auditLog.create({ data: {
        tenantId: actor.tenantId, actorUserId: actor.userId, action: 'hc.request.submit', resourceType: 'hc_request', resourceId: request.id,
        summary: `Submitted HC request ${request.requestNo}`,
      } });
      return { ...updated, workflowId: workflow.id };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async listCandidates(tenantId: string, hcRequestId?: string) {
    const rows = await this.prisma.candidate.findMany({
      where: { tenantId, ...(hcRequestId ? { hcRequestId } : {}) },
      select: recruitingCandidateSelect, take: 100, orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
    });
    return rows.map(recruitingCandidate);
  }

  async createCandidate(actor: ActorContext, input: CandidateInput) {
    return this.prisma.$transaction(async (tx) => {
      const request = await tx.hCRequest.findFirst({ where: { id: input.hcRequestId, tenantId: actor.tenantId, status: HCRequestStatus.APPROVED } });
      if (!request) throw new BadRequestException('Candidate must be linked to an approved HC request');
      await assertNotBlacklisted(tx, actor.tenantId, input.email, input.phone);
      const candidate = await tx.candidate.create({
        data: {
          tenantId: actor.tenantId, hcRequestId: request.id, recruiterUserId: actor.userId,
          fullName: input.fullName.trim(), email: normalizeEmail(input.email), phone: normalizePhone(input.phone),
        }, select: recruitingCandidateSelect,
      });
      await tx.auditLog.create({ data: {
        tenantId: actor.tenantId, actorUserId: actor.userId, action: 'recruiting.candidate.create', resourceType: 'candidate', resourceId: candidate.id,
        summary: `Created candidate ${candidate.fullName}`,
      } });
      return recruitingCandidate(candidate);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async listOffers(tenantId: string, hcRequestId?: string) {
    const rows = await this.prisma.offer.findMany({
      where: { tenantId, ...(hcRequestId ? { hcRequestId } : {}) },
      select: recruitingOfferSelect, take: 100, orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map(recruitingOffer);
  }

  async createOffer(actor: ActorContext, input: OfferInput) {
    return this.prisma.$transaction(async (tx) => {
      const [request, candidate] = await Promise.all([
        tx.hCRequest.findFirst({ where: { id: input.hcRequestId, tenantId: actor.tenantId, status: HCRequestStatus.APPROVED } }),
        tx.candidate.findFirst({ where: { id: input.candidateId, tenantId: actor.tenantId, hcRequestId: input.hcRequestId } }),
      ]);
      if (!request || !candidate) throw new BadRequestException('Offer must reference a candidate in an approved HC request');
      if (new Date(`${input.plannedHireDate}T00:00:00.000Z`).getUTCFullYear() !== request.neededBy.getUTCFullYear()) throw new BadRequestException('Offer planned hire year must match the approved HC request year');
      if (candidate.status !== CandidateStatus.NEW && candidate.status !== CandidateStatus.SCREENING) {
        throw new ConflictException('Candidate is not available for a new offer');
      }
      await assertNotBlacklisted(tx, actor.tenantId, candidate.email, candidate.phone);
      const existing = await tx.offer.count({ where: { tenantId: actor.tenantId, hcRequestId: request.id, status: { in: activeOfferStatuses } } });
      if (existing >= request.requestedCount) throw new ConflictException('HC request has no unassigned offer slots');
      const offer = await tx.offer.create({
        data: {
          tenantId: actor.tenantId, candidateId: candidate.id, hcRequestId: request.id,
          plannedHireDate: new Date(`${input.plannedHireDate}T00:00:00.000Z`),
          workloadFte: input.workloadFte ?? 1,
          employmentType: input.employmentType.trim(), workLocation: input.workLocation.trim(),
        }, select: recruitingOfferSelect,
      });
      await tx.candidate.update({ where: { id: candidate.id }, data: { status: CandidateStatus.OFFERED, version: { increment: 1 } } });
      await tx.auditLog.create({ data: {
        tenantId: actor.tenantId, actorUserId: actor.userId, action: 'recruiting.offer.create', resourceType: 'offer', resourceId: offer.id,
        summary: `Created offer for ${candidate.fullName}`,
      } });
      return recruitingOffer(offer);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async updateOfferStatus(actor: ActorContext, offerId: string, input: OfferStatusInput) {
    return this.prisma.$transaction(async (tx) => {
      const offer = await tx.offer.findFirst({ where: { id: offerId, tenantId: actor.tenantId }, include: { candidate: true, hcRequest: true } });
      if (!offer) throw new NotFoundException('Offer not found');
      if (input.expectedVersion !== undefined && offer.version !== input.expectedVersion) throw new ConflictException('Offer changed; refresh and retry');
      const transitions: Record<string, string[]> = { DRAFT: ['SENT', 'CANCELLED'], SENT: ['ACCEPTED', 'DECLINED', 'CANCELLED'], ACCEPTED: ['CANCELLED'] };
      if (!transitions[offer.status]?.includes(input.status)) throw new ConflictException(`Cannot change offer from ${offer.status} to ${input.status}`);

      if (input.status === 'SENT') await assertNotBlacklisted(tx, actor.tenantId, offer.candidate.email, offer.candidate.phone);
      let employeeId: string | undefined;
      if (input.status === 'ACCEPTED') {
        const position = await tx.position.findFirst({ where: { tenantId: actor.tenantId, id: offer.hcRequest.positionId, orgUnitId: offer.hcRequest.orgUnitId, orgUnit: { active: true } } });
        if (!position || offer.hcRequest.status !== HCRequestStatus.APPROVED) throw new ConflictException('Offer organization, position or approved HC is no longer available');
        const now = new Date();
        if (offer.plannedHireDate.getUTCFullYear() < now.getUTCFullYear() || offer.plannedHireDate.getUTCFullYear() !== offer.hcRequest.neededBy.getUTCFullYear()) throw new ConflictException('Offer requires a current HC budget year before acceptance');
        const start = offer.plannedHireDate > now ? offer.plannedHireDate : now;
        await this.ledger.assertAvailable(tx, actor.tenantId, position.id, { validFrom: start, validTo: null, hc: 1, fteUnits: fteUnits(offer.workloadFte), holders: 1 }, start, null, { consumedRequestId: offer.hcRequestId });
        if (offer.candidate.status === CandidateStatus.HIRED) throw new ConflictException('Candidate already has an accepted offer');
        await assertNotBlacklisted(tx, actor.tenantId, offer.candidate.email, offer.candidate.phone);
        const acceptedCount = await tx.offer.count({ where: { tenantId: actor.tenantId, hcRequestId: offer.hcRequestId, status: OfferStatus.ACCEPTED } });
        if (acceptedCount >= offer.hcRequest.requestedCount) throw new ConflictException('HC request has no remaining headcount');
        const employee = await tx.employee.create({
          data: {
            tenantId: actor.tenantId,
            employeeNo: `P-${randomUUID().slice(0, 10).toUpperCase()}`,
            fullName: offer.candidate.fullName,
            email: offer.candidate.email,
            phone: offer.candidate.phone,
            orgUnitId: offer.hcRequest.orgUnitId,
            positionId: offer.hcRequest.positionId,
            hireDate: offer.plannedHireDate,
            status: 'PRE_ONBOARDING',
          },
        });
        employeeId = employee.id;
        const assignment = await tx.employmentAssignment.create({ data: { tenantId: actor.tenantId, employeeId: employee.id, positionId: position.id, kind: 'PRIMARY', workloadFte: offer.workloadFte, validFrom: start, reason: `Accepted offer ${offer.id}` } });
        await tx.positionReservation.create({ data: { tenantId: actor.tenantId, positionId: position.id, employeeId: employee.id, offerId: offer.id, plannedAssignmentId: assignment.id, reservedFte: offer.workloadFte, validFrom: start, reason: `Accepted offer ${offer.id}` } });
        await tx.candidate.update({ where: { id: offer.candidateId }, data: { status: CandidateStatus.HIRED, version: { increment: 1 } } });
      } else if (input.status === 'DECLINED') {
        await tx.candidate.update({ where: { id: offer.candidateId }, data: { status: CandidateStatus.REJECTED, version: { increment: 1 } } });
      } else if (input.status === 'CANCELLED') {
        if (offer.status === 'ACCEPTED') {
          if (!input.reason?.trim()) throw new BadRequestException('A reason is required to cancel accepted onboarding');
          const employee = await tx.employee.findFirst({ where: { tenantId: actor.tenantId, id: offer.employeeId ?? '', status: 'PRE_ONBOARDING' } });
          if (!employee) throw new ConflictException('Only pre-onboarding can be cancelled; active employment requires separation');
          const now = new Date();
          const assignments = await tx.employmentAssignment.findMany({ where: { tenantId: actor.tenantId, employeeId: employee.id, cancelledAt: null }, select: { id: true } });
          await tx.assignmentReportingOverride.updateMany({ where: { tenantId: actor.tenantId, sourceAssignmentId: { in: assignments.map(item => item.id) }, cancelledAt: null }, data: { cancelledAt: now } });
          await tx.employmentAssignment.updateMany({ where: { tenantId: actor.tenantId, employeeId: employee.id, cancelledAt: null }, data: { cancelledAt: now } });
          await tx.positionReservation.updateMany({ where: { tenantId: actor.tenantId, employeeId: employee.id, status: 'RESERVED' }, data: { status: 'RELEASED', endedAt: now } });
          await endEmployeeAffiliations(tx, actor.tenantId, employee.id, now);
          await tx.employee.update({ where: { id: employee.id }, data: { status: 'CANCELLED' } });
          if (employee.userId) await tx.user.updateMany({ where: { tenantId: actor.tenantId, id: employee.userId }, data: { status: 'DISABLED' } });
        }
        await tx.candidate.update({ where: { id: offer.candidateId }, data: { status: CandidateStatus.NEW, version: { increment: 1 } } });
      }

      const claimed = await tx.offer.updateMany({ where: { id: offer.id, tenantId: actor.tenantId, status: offer.status, version: offer.version }, data: { version: { increment: 1 } } });
      if (!claimed.count) throw new ConflictException('Offer changed concurrently');
      const updated = await tx.offer.update({
        where: { id: offer.id },
        data: {
          status: input.status as OfferStatus,
          sentAt: input.status === 'SENT' ? new Date() : undefined,
          acceptedAt: input.status === 'ACCEPTED' ? new Date() : undefined,
          employeeId,
        }, select: recruitingOfferSelect,
      });
      await tx.auditLog.create({ data: {
        tenantId: actor.tenantId, actorUserId: actor.userId, action: `recruiting.offer.${input.status.toLowerCase()}`,
        resourceType: 'offer', resourceId: offer.id, summary: JSON.stringify({ from: offer.status, to: input.status, employeeId: offer.employeeId ?? employeeId, reason: input.reason?.trim() }),
      } });
      return recruitingOffer(updated);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  private async assertRequestFits(tx: Prisma.TransactionClient, budget: { id: string; tenantId: string; orgUnitId: string; positionId: string; fiscalYear: number; plannedCount: number }, count: number, neededBy: Date) {
    const now = new Date();
    if (budget.fiscalYear < now.getUTCFullYear()) throw new ConflictException('Budget year has expired');
    const start = now;
    const end = new Date(Date.UTC(budget.fiscalYear + 1, 0, 1));
    const snapshot = await this.ledger.snapshot(tx, budget.tenantId, budget.positionId, start);
    if (snapshot.orgUnitId !== budget.orgUnitId) throw new ConflictException('Budget organization no longer matches effective position organization');
    if (!snapshot.active || !snapshot.orgUnit.active) throw new ConflictException('Position or organization is inactive');
    const capacities = await tx.positionCapacity.findMany({ where: { tenantId: budget.tenantId, positionId: budget.positionId, validFrom: { lt: end }, OR: [{ validTo: null }, { validTo: { gt: start } }] } });
    const versions = await tx.positionVersion.findMany({ where: { tenantId: budget.tenantId, positionId: budget.positionId, validFrom: { lt: end }, OR: [{ validTo: null }, { validTo: { gt: start } }] } });
    if (versions.some(v => v.orgUnitId !== budget.orgUnitId)) throw new ConflictException('HC request period crosses a position organization move');
    const violation = capacityViolation([{ validFrom: start, validTo: end, hc: 0, fteUnits: 0, holders: 0 }], capacities.map(item => ({ ...item, approvedFteUnits: fteUnits(item.approvedFte) })), versions, start, end);
    if (violation) throw new ConflictException(`Position is not continuously available: ${violation}`);
    const limit = Math.min(budget.plannedCount, snapshot.approvedHc, ...capacities.map(item => item.approvedHc));
    const used = await this.ledger.budgetUsage(tx, budget, start, end);
    if (limit - used < count) throw new ConflictException('Insufficient approved HC budget or position capacity');
    const fteLimit = Math.min(...capacities.map(item => fteUnits(item.approvedFte)));
    const usedFte = await this.ledger.budgetFteUsage(tx, budget, start, end);
    if (fteLimit - Math.round(usedFte * 1000) < count * 1000) throw new ConflictException('Insufficient approved position FTE for HC reservation');
    await this.ledger.assertPositionAvailable(tx, budget.tenantId, budget.positionId, { validFrom: start, validTo: end, hc: count, fteUnits: count * 1000, holders: count }, start, end);
    await this.organizationCapacity.assertTimeline(tx, budget.tenantId, start, end, { positionId: budget.positionId, validFrom: start, validTo: end, hc: count, fteUnits: count * 1000, holders: count });
  }

  private async getBudgetUsage(client: Prisma.TransactionClient, budget: { id: string; tenantId: string; orgUnitId: string; positionId: string; fiscalYear: number }) {
    const now = new Date(), yearStart = new Date(Date.UTC(budget.fiscalYear, 0, 1)), yearEnd = new Date(Date.UTC(budget.fiscalYear + 1, 0, 1));
    const start = yearStart > now ? yearStart : now;
    return this.ledger.budgetUsage(client, budget, start, yearEnd);
  }

}
