import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { ActorContext } from './auth.types';

export type UserLocale = 'pt-BR' | 'zh-CN';

@Injectable()
export class UserPreferencesService {
  constructor(private readonly prisma: PrismaService) {}

  async updateLocale(actor: ActorContext, locale: UserLocale) {
    const uiLocale = locale === 'pt-BR' ? 'PT_BR' : 'ZH_CN';
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { tenantId_id: { tenantId: actor.tenantId, id: actor.userId } }, data: { uiLocale } });
      await tx.auditLog.create({ data: {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        action: 'USER_PREFERENCE_UPDATED',
        resourceType: 'USER_PREFERENCE',
        resourceId: actor.userId,
        summary: `uiLocale=${locale}`,
      } });
    });
    return { uiLocale: locale };
  }
}
