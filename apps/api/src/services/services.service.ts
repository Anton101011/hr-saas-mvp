import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { rolesForPermission } from '../platform/authorization-policy';
import { PrismaService } from '../prisma.service';
import { writeLocalizedNotifications } from '../notifications/notification-writer';
import { CreateServiceInput, ServiceMessageInput, ServiceStatusInput, ServiceVersionInput, ServicesListQuery, ServicesPageQuery } from './services.dto';

type Tx = Prisma.TransactionClient;
const userSelect = { id: true, displayName: true } as const;
const requestSelect = { id: true, requestNo: true, category: true, subject: true, status: true, version: true, createdAt: true, updatedAt: true, requester: { select: userSelect }, assignee: { select: userSelect } } as const;
const messageSelect = { id: true, body: true, createdAt: true, sender: { select: userSelect } } as const;
type RequestRow = Prisma.ServiceRequestGetPayload<{ select: typeof requestSelect }>;
type MessageRow = Prisma.ServiceRequestMessageGetPayload<{ select: typeof messageSelect }>;
const publicUser = (user: { id: string; displayName: string }) => ({ id: user.id, displayName: user.displayName });
const publicRequest = (row: RequestRow) => ({ id: row.id, requestNo: row.requestNo, category: row.category, subject: row.subject, status: row.status, version: row.version, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(), requester: publicUser(row.requester), assignee: row.assignee ? publicUser(row.assignee) : null });
const publicMessage = (row: MessageRow) => ({ id: row.id, body: row.body, createdAt: row.createdAt.toISOString(), sender: publicUser(row.sender) });
function pagination(query: ServicesPageQuery) {
  const integer = (value: unknown, fallback: number) => value === undefined ? fallback : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  const page = integer(query.page, 1), pageSize = integer(query.pageSize, 20), skip = (page - 1) * pageSize;
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100 || !Number.isSafeInteger(skip) || skip > 2147483647) throw new BadRequestException('Invalid pagination');
  return { page, pageSize, skip };
}

@Injectable()
export class ServicesService {
  constructor(private readonly prisma: PrismaService) {}
  private headquarters(actor: ActorContext) { return rolesForPermission(actor.roles, 'services.manage').some(role => role.dataScope === 'TENANT'); }
  private requireHQ(actor: ActorContext) { if (!this.headquarters(actor)) throw new ForbiddenException('Tenant-wide services.manage is required'); }
  private readScope(actor: ActorContext) {
    if (this.headquarters(actor)) return { tenantId: actor.tenantId };
    if (!actor.permissionCodes.includes('services.read_self')) throw new ForbiddenException('Service request read permission is required');
    return { tenantId: actor.tenantId, requesterUserId: actor.userId };
  }
  private async readable(tx: Tx, actor: ActorContext, id: string): Promise<RequestRow> {
    const row = await tx.serviceRequest.findFirst({ where: { ...this.readScope(actor), id }, select: requestSelect });
    if (!row) throw new NotFoundException('Service request not found');
    return row;
  }
  private expected(row: RequestRow, version: number) { if (row.version !== version) throw new ConflictException('Service request changed; refresh and retry'); }
  private async claimParent(tx: Tx, actor: ActorContext, row: RequestRow, data: Prisma.ServiceRequestUncheckedUpdateManyInput, extra: Prisma.ServiceRequestWhereInput = {}) {
    const updatedAt = new Date();
    const claimed = await tx.serviceRequest.updateMany({ where: { tenantId: actor.tenantId, id: row.id, version: row.version, status: row.status, ...extra }, data: { ...data, version: { increment: 1 }, updatedAt } });
    if (!claimed.count) throw new ConflictException('Service request changed concurrently');
    return updatedAt;
  }
  private audit(tx: Tx, actor: ActorContext, action: string, id: string, summary: unknown) {
    return tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action, resourceType: 'service_request', resourceId: id, summary: JSON.stringify(summary) } });
  }
  private async notify(tx: Tx, tenantId: string, recipientUserId: string | null, id: string, eventType: string, variant?: string) {
    if (!recipientUserId) return;
    const user = await tx.user.findFirst({ where: { tenantId, id: recipientUserId, status: 'ACTIVE', OR: [{ employee: null }, { employee: { status: { notIn: ['SUSPENDED', 'SEPARATED', 'CANCELLED'] } } }] }, select: { id: true } });
    if (user) await writeLocalizedNotifications(tx, [{ tenantId, recipientUserId: user.id, eventType, businessType: 'SERVICE_REQUEST', businessId: id, variant }]);
  }
  async list(actor: ActorContext, query: ServicesListQuery = {}) {
    const { page, pageSize, skip } = pagination(query), scope = query.scope ?? 'mine';
    if (!['mine', 'queue'].includes(scope) || query.status !== undefined && !['OPEN', 'IN_PROGRESS', 'WAITING_EMPLOYEE', 'RESOLVED', 'CLOSED'].includes(query.status)) throw new BadRequestException('Unknown service scope or status');
    if (scope === 'queue') this.requireHQ(actor);
    else if (!actor.permissionCodes.includes('services.read_self')) throw new ForbiddenException('services.read_self is required');
    return this.prisma.$transaction(async tx => {
      const where: Prisma.ServiceRequestWhereInput = { tenantId: actor.tenantId, ...(scope === 'mine' ? { requesterUserId: actor.userId } : {}), ...(query.status ? { status: query.status as RequestRow['status'] } : {}) };
      const [items, total] = await Promise.all([tx.serviceRequest.findMany({ where, select: requestSelect, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], skip, take: pageSize }), tx.serviceRequest.count({ where })]);
      return { items: items.map(publicRequest), page, pageSize, total };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async detail(actor: ActorContext, id: string) {
    return this.prisma.$transaction(async tx => publicRequest(await this.readable(tx, actor, id)), { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async messages(actor: ActorContext, id: string, query: ServicesPageQuery = {}) {
    const { page, pageSize, skip } = pagination(query);
    return this.prisma.$transaction(async tx => {
      await this.readable(tx, actor, id);
      const where = { tenantId: actor.tenantId, requestId: id };
      const [items, total] = await Promise.all([tx.serviceRequestMessage.findMany({ where, select: messageSelect, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: pageSize }), tx.serviceRequestMessage.count({ where })]);
      return { items: items.map(publicMessage), page, pageSize, total };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async create(actor: ActorContext, input: CreateServiceInput) {
    return this.prisma.$transaction(async tx => {
      const row = await tx.serviceRequest.create({ data: { tenantId: actor.tenantId, requestNo: `SR-${randomUUID().toUpperCase()}`, requesterUserId: actor.userId, category: input.category, subject: input.subject.trim() }, select: requestSelect });
      const message = await tx.serviceRequestMessage.create({ data: { tenantId: actor.tenantId, requestId: row.id, senderId: actor.userId, body: input.body }, select: messageSelect });
      await this.audit(tx, actor, 'service.create', row.id, { messageId: message.id, version: row.version });
      await this.notify(tx, actor.tenantId, actor.userId, row.id, 'SERVICE_REQUEST_CREATED');
      return publicRequest(row);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async reply(actor: ActorContext, id: string, input: ServiceMessageInput) {
    return this.prisma.$transaction(async tx => {
      const row = await this.readable(tx, actor, id);this.expected(row, input.expectedVersion);
      if (row.status === 'CLOSED') throw new ConflictException('Closed service requests cannot receive replies');
      const requester = row.requester.id === actor.userId;
      const status = requester && ['WAITING_EMPLOYEE', 'RESOLVED'].includes(row.status) ? 'IN_PROGRESS' : row.status;
      const updatedAt = await this.claimParent(tx, actor, row, { status });
      const message = await tx.serviceRequestMessage.create({ data: { tenantId: actor.tenantId, requestId: id, senderId: actor.userId, body: input.body }, select: messageSelect });
      await this.audit(tx, actor, 'service.reply', id, { messageId: message.id, from: row.status, to: status, version: row.version + 1 });
      const recipient = requester ? row.assignee?.id ?? null : row.requester.id;
      await this.notify(tx, actor.tenantId, recipient === actor.userId ? null : recipient, id, 'SERVICE_REQUEST_REPLIED');
      return { request: publicRequest({ ...row, status, updatedAt, version: row.version + 1 }), message: publicMessage(message) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async claim(actor: ActorContext, id: string, input: ServiceVersionInput) {
    this.requireHQ(actor);
    return this.prisma.$transaction(async tx => {
      const row = await this.readable(tx, actor, id);this.expected(row, input.expectedVersion);
      if (row.status !== 'OPEN' || row.assignee) throw new ConflictException('Only open unassigned requests may be claimed');
      const updatedAt = await this.claimParent(tx, actor, row, { status: 'IN_PROGRESS', assigneeUserId: actor.userId }, { assigneeUserId: null });
      await this.audit(tx, actor, 'service.claim', id, { version: row.version + 1 });
      await this.notify(tx, actor.tenantId, row.requester.id === actor.userId ? null : row.requester.id, id, 'SERVICE_REQUEST_CLAIMED');
      return publicRequest({ ...row, status: 'IN_PROGRESS', updatedAt, version: row.version + 1, assignee: { id: actor.userId, displayName: actor.displayName } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async changeStatus(actor: ActorContext, id: string, input: ServiceStatusInput) {
    return this.prisma.$transaction(async tx => {
      const row = await this.readable(tx, actor, id);this.expected(row, input.expectedVersion);
      const allowed: Record<RequestRow['status'], string[]> = { OPEN: [], IN_PROGRESS: ['WAITING_EMPLOYEE', 'RESOLVED'], WAITING_EMPLOYEE: ['IN_PROGRESS', 'RESOLVED'], RESOLVED: ['IN_PROGRESS', 'CLOSED'], CLOSED: [] };
      const requesterClosing = row.requester.id === actor.userId && row.status === 'RESOLVED' && input.status === 'CLOSED';
      if (!(requesterClosing || this.headquarters(actor) && allowed[row.status].includes(input.status))) throw new ConflictException('Service status transition is not allowed');
      const updatedAt = await this.claimParent(tx, actor, row, { status: input.status });
      await this.audit(tx, actor, 'service.status', id, { from: row.status, to: input.status, version: row.version + 1 });
      const recipient = requesterClosing ? row.assignee?.id ?? null : row.requester.id;
      await this.notify(tx, actor.tenantId, recipient === actor.userId ? null : recipient, id, 'SERVICE_REQUEST_STATUS_CHANGED', requesterClosing ? 'CLOSED' : 'UPDATED');
      return publicRequest({ ...row, status: input.status, updatedAt, version: row.version + 1 });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}
