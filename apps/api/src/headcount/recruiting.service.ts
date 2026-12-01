import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from '../platform/authorization-policy';
import { assertNotBlacklisted, normalizeEmail, normalizePhone } from '../platform/blacklist-policy';
import { PrismaService } from '../prisma.service';
import { CandidateInput, OfferInput, RecruitingCandidateQuery, RecruitingCandidateUpdate, RecruitingOfferQuery, RecruitingOfferStatusInput, RecruitingPageQuery } from './headcount.dto';
import { HeadcountService } from './headcount.service';
import { recruitingCandidate, recruitingCandidateSelect, recruitingOffer, recruitingOfferSelect } from './recruiting-projection';
function pagination(query: RecruitingPageQuery) {
  const number = (value: string | undefined, fallback: number) => value === undefined ? fallback : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  const page = number(query.page, 1), pageSize = number(query.pageSize, 20), skip = (page - 1) * pageSize;
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100 || !Number.isSafeInteger(skip) || skip > 2147483647) throw new BadRequestException('Invalid pagination');
  return { page, pageSize, skip };
}
@Injectable()
export class RecruitingService {
  constructor(private readonly prisma: PrismaService, private readonly headcount: HeadcountService) {}
  private authorize(actor: ActorContext, permission: string) {
    if (!rolesForPermission(actor.roles, permission).some(role => role.dataScope === 'TENANT')) throw new ForbiddenException(`Tenant-wide ${permission} is required`);
  }
  async hcOptions(actor: ActorContext, query: RecruitingPageQuery = {}) {
    this.authorize(actor, 'recruiting.read');const { page, pageSize, skip } = pagination(query), search = query.search?.trim();
    const where: Prisma.HCRequestWhereInput = { tenantId: actor.tenantId, status: 'APPROVED', neededBy: { gte: new Date(Date.UTC(new Date().getUTCFullYear(), 0, 1)) }, ...(search ? { OR: [{ requestNo: { contains: search, mode: 'insensitive' } }, { orgUnit: { name: { contains: search, mode: 'insensitive' } } }, { position: { title: { contains: search, mode: 'insensitive' } } }] } : {}) };
    return this.prisma.$transaction(async tx => {
      const [rows, total] = await Promise.all([tx.hCRequest.findMany({ where, select: { id: true, requestNo: true, requestedCount: true, neededBy: true, orgUnit: { select: { id: true, name: true } }, position: { select: { id: true, title: true } } }, orderBy: [{ neededBy: 'asc' }, { id: 'asc' }], skip, take: pageSize }), tx.hCRequest.count({ where })]);
      return { items: rows.map(row => ({ id: row.id, requestNo: row.requestNo, requestedCount: row.requestedCount, neededBy: row.neededBy.toISOString().slice(0, 10), orgUnit: { id: row.orgUnit.id, name: row.orgUnit.name }, position: { id: row.position.id, title: row.position.title } })), page, pageSize, total };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async candidates(actor: ActorContext, query: RecruitingCandidateQuery = {}) {
    this.authorize(actor, 'recruiting.read');const { page, pageSize, skip } = pagination(query), search = query.search?.trim();
    const where: Prisma.CandidateWhereInput = { tenantId: actor.tenantId, ...(query.hcRequestId ? { hcRequestId: query.hcRequestId } : {}), ...(query.status ? { status: query.status } : {}), ...(search ? { OR: [{ fullName: { contains: search, mode: 'insensitive' } }, { email: { contains: search, mode: 'insensitive' } }, { phone: { contains: search } }] } : {}) };
    return this.prisma.$transaction(async tx => { const [rows, total] = await Promise.all([tx.candidate.findMany({ where, select: recruitingCandidateSelect, orderBy: [{ fullName: 'asc' }, { id: 'asc' }], skip, take: pageSize }), tx.candidate.count({ where })]);return { items: rows.map(recruitingCandidate), page, pageSize, total }; }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async offers(actor: ActorContext, query: RecruitingOfferQuery = {}) {
    this.authorize(actor, 'recruiting.read');const { page, pageSize, skip } = pagination(query);
    const where: Prisma.OfferWhereInput = { tenantId: actor.tenantId, ...(query.hcRequestId ? { hcRequestId: query.hcRequestId } : {}), ...(query.candidateId ? { candidateId: query.candidateId } : {}), ...(query.status ? { status: query.status } : {}) };
    return this.prisma.$transaction(async tx => { const [rows, total] = await Promise.all([tx.offer.findMany({ where, select: recruitingOfferSelect, orderBy: [{ sentAt: 'desc' }, { id: 'desc' }], skip, take: pageSize }), tx.offer.count({ where })]);return { items: rows.map(recruitingOffer), page, pageSize, total }; }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  createCandidate(actor: ActorContext, input: CandidateInput) { this.authorize(actor, 'recruiting.create');return this.headcount.createCandidate(actor, input); }
  createOffer(actor: ActorContext, input: OfferInput) { this.authorize(actor, 'recruiting.offer');return this.headcount.createOffer(actor, input); }
  updateOfferStatus(actor: ActorContext, id: string, input: RecruitingOfferStatusInput) { this.authorize(actor, 'recruiting.offer');if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) throw new BadRequestException('Expected Offer version is required');return this.headcount.updateOfferStatus(actor, id, input); }
  async updateCandidate(actor: ActorContext, id: string, input: RecruitingCandidateUpdate) {
    this.authorize(actor, 'recruiting.update');
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) throw new BadRequestException('Expected candidate version is required');
    if (input.fullName === undefined && input.email === undefined && input.phone === undefined && input.status === undefined) throw new BadRequestException('Provide a candidate change');
    const email = input.email === undefined ? undefined : normalizeEmail(input.email), phone = input.phone === undefined ? undefined : normalizePhone(input.phone), fullName = input.fullName?.trim();
    if (fullName !== undefined && !fullName) throw new BadRequestException('Candidate name is required');
    return this.prisma.$transaction(async tx => {
      const current = await tx.candidate.findFirst({ where: { id, tenantId: actor.tenantId }, select: recruitingCandidateSelect });
      if (!current) throw new NotFoundException('Candidate not found');if (current.version !== input.expectedVersion) throw new ConflictException('Candidate changed; refresh and retry');
      const identityChanged = (fullName !== undefined && fullName !== current.fullName) || (email !== undefined && email !== current.email) || (phone !== undefined && phone !== current.phone);
      if (identityChanged && await tx.offer.count({ where: { tenantId: actor.tenantId, candidateId: id, OR: [{ status: { in: ['SENT', 'ACCEPTED'] } }, { sentAt: { not: null } }, { acceptedAt: { not: null } }] } })) throw new ConflictException('Sent or accepted Offer identity cannot be rewritten');
      if (input.status !== undefined && input.status !== current.status) {
        const allowed: Record<string, string[]> = { NEW: ['SCREENING', 'REJECTED'], SCREENING: ['REJECTED'] };
        if (!allowed[current.status]?.includes(input.status) || await tx.offer.count({ where: { tenantId: actor.tenantId, candidateId: id, status: { in: ['DRAFT', 'SENT', 'ACCEPTED'] } } })) throw new ConflictException('Candidate status must follow the Offer lifecycle');
      }
      if (identityChanged) await assertNotBlacklisted(tx, actor.tenantId, email === undefined ? current.email : email, phone === undefined ? current.phone : phone);
      const claimed = await tx.candidate.updateMany({ where: { id, tenantId: actor.tenantId, version: input.expectedVersion }, data: { ...(fullName !== undefined ? { fullName } : {}), ...(email !== undefined ? { email } : {}), ...(phone !== undefined ? { phone } : {}), ...(input.status !== undefined ? { status: input.status } : {}), version: { increment: 1 } } });
      if (!claimed.count) throw new ConflictException('Candidate changed concurrently');
      await tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action: 'recruiting.candidate.update', resourceType: 'candidate', resourceId: id, summary: 'Updated candidate with version check' } });
      return recruitingCandidate(await tx.candidate.findFirstOrThrow({ where: { id, tenantId: actor.tenantId }, select: recruitingCandidateSelect }));
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}
