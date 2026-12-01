import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
import { AuthenticatedOnly, CurrentActor, RequirePermissions } from './auth.decorators';
import { ActorContext } from './auth.types';
import { CurrentAuthorizationService } from './current-authorization.service';

export class AuthorizationEventsQuery {
  @Type(() => Number) @IsInt() @Min(1) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize = 20;
}

@ApiTags('Authorization')
@Controller('v1')
export class CurrentAuthorizationController {
  constructor(private readonly service: CurrentAuthorizationService) {}

  @Get('me/authorization')
  @AuthenticatedOnly()
  @ApiOperation({ operationId: 'getMyAuthorization' })
  mine(@CurrentActor() actor: ActorContext) { return this.service.current(actor); }

  @Get('users/:userId/authorization')
  @RequirePermissions('rbac.users.read')
  @ApiOperation({ operationId: 'getUserAuthorization' })
  user(@CurrentActor() actor: ActorContext, @Param('userId', new ParseUUIDPipe({ version: '4' })) userId: string) { return this.service.current(actor, userId); }

  @Get('me/authorization-events')
  @AuthenticatedOnly()
  @ApiOperation({ operationId: 'getMyAuthorizationEvents' })
  myEvents(@CurrentActor() actor: ActorContext, @Query() query: AuthorizationEventsQuery) { return this.service.events(actor, actor.userId, query.page, query.pageSize); }

  @Get('users/:userId/authorization-events')
  @RequirePermissions('rbac.users.read')
  @ApiOperation({ operationId: 'getUserAuthorizationEvents' })
  userEvents(@CurrentActor() actor: ActorContext, @Param('userId', new ParseUUIDPipe({ version: '4' })) userId: string, @Query() query: AuthorizationEventsQuery) { return this.service.events(actor, userId, query.page, query.pageSize); }
}
