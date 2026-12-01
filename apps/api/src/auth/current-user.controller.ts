import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../prisma.service';
import { AuthenticatedOnly, CurrentActor } from './auth.decorators';
import { ActorContext } from './auth.types';

@ApiTags('Auth')
@Controller('v1')
export class CurrentUserController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('me')
  @AuthenticatedOnly()
  @ApiOperation({ operationId: 'getCurrentUser' })
  async getCurrentUser(@CurrentActor() actor: ActorContext) {
    const user = await this.prisma.user.findUnique({ where: { tenantId_id: { tenantId: actor.tenantId, id: actor.userId } }, select: { uiLocale: true } });
    return {
      user: {
        id: actor.userId,
        displayName: actor.displayName,
        employeeId: actor.employeeId,
        orgUnitId: actor.orgUnitId,
        roleCodes: actor.roles.map(({ code }) => code),
        uiLocale: user?.uiLocale === 'PT_BR' ? 'pt-BR' : user?.uiLocale === 'ZH_CN' ? 'zh-CN' : null,
      },
      permissionCodes: actor.permissionCodes,
      grants: actor.roles.map(({ code, dataScope, orgUnitIds, permissionCodes, source, sourceId }) => ({
        roleCode: code, dataScope, orgUnitIds, permissionCodes, source, sourceId,
      })),
      dataScopes: actor.roles.flatMap(({ dataScope, orgUnitIds }) =>
        orgUnitIds.length ? orgUnitIds.map((orgUnitId) => `${dataScope}:${orgUnitId}`) : [dataScope],
      ),
    };
  }
}
