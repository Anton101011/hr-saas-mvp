import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { BlacklistQuery, CreateBlacklistInput, RevokeBlacklistInput } from './blacklist.dto';
import { BlacklistService } from './blacklist.service';
@ApiTags('Blacklist')
@Controller('v1/blacklist')
export class BlacklistController {
  constructor(private readonly blacklist: BlacklistService) {}
  @Get() @RequirePermissions('blacklist.read')
  list(@CurrentActor() actor: ActorContext, @Query() query: BlacklistQuery) { return this.blacklist.list(actor, query); }
  @Post() @RequirePermissions('blacklist.manage')
  create(@CurrentActor() actor: ActorContext, @Body() input: CreateBlacklistInput) { return this.blacklist.create(actor, input); }
  @Post(':id/revoke') @HttpCode(200) @RequirePermissions('blacklist.manage')
  revoke(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: RevokeBlacklistInput) { return this.blacklist.revoke(actor, id, input); }
}
