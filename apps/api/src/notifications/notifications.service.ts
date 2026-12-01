import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { PrismaService } from '../prisma.service';

const notificationSelect = {
  id: true, eventType: true, title: true, body: true, businessType: true, businessId: true, readAt: true, createdAt: true,
} satisfies Prisma.NotificationSelect;
type NotificationRecord = Prisma.NotificationGetPayload<{ select: typeof notificationSelect }>;
type ListQuery = { page?: unknown; pageSize?: unknown; unreadOnly?: unknown };

function positiveInteger(value: unknown, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new BadRequestException(`${name} must be a positive integer`);
  return parsed;
}
function publicNotification(row: NotificationRecord) {
  return {
    id: row.id, eventType: row.eventType, title: row.title, body: row.body,
    businessType: row.businessType, businessId: row.businessId, readAt: row.readAt?.toISOString() ?? null, createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(actor: ActorContext, query: ListQuery = {}) {
    const page = positiveInteger(query.page, 1, 'page'), pageSize = positiveInteger(query.pageSize, 20, 'pageSize');
    const skip = (page - 1) * pageSize;
    if (pageSize > 100 || !Number.isSafeInteger(skip) || skip > 2147483647) throw new BadRequestException('Pagination exceeds the supported range');
    if (query.unreadOnly !== undefined && !['true', 'false', true, false].includes(query.unreadOnly as string | boolean)) throw new BadRequestException('unreadOnly must be true or false');
    const unreadOnly = query.unreadOnly === true || query.unreadOnly === 'true';
    const owned = { tenantId: actor.tenantId, recipientUserId: actor.userId };
    const where = { ...owned, ...(unreadOnly ? { readAt: null } : {}) };
    return this.prisma.$transaction(async tx => {
      const [rows, total, unreadCount] = await Promise.all([
        tx.notification.findMany({ where, select: notificationSelect, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: pageSize }),
        tx.notification.count({ where }),
        tx.notification.count({ where: { ...owned, readAt: null } }),
      ]);
      return { items: rows.map(publicNotification), page, pageSize, total, unreadCount };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async markRead(actor: ActorContext, notificationId: string) {
    const owned = { tenantId: actor.tenantId, recipientUserId: actor.userId, id: notificationId };
    await this.prisma.notification.updateMany({ where: { ...owned, readAt: null }, data: { readAt: new Date() } });
    const row = await this.prisma.notification.findFirst({ where: owned, select: notificationSelect });
    if (!row) throw new NotFoundException('Notification not found');
    return publicNotification(row);
  }
}
