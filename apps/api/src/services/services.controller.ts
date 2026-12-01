import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthenticatedOnly, CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { CreateServiceInput, ServiceMessageInput, ServiceStatusInput, ServiceVersionInput, ServicesListQuery, ServicesPageQuery } from './services.dto';
import { ServicesService } from './services.service';

@ApiTags('Employee services')
@Controller('v1/service-requests')
export class ServicesController {
  constructor(private readonly services: ServicesService) {}
  @Get() @AuthenticatedOnly()
  list(@CurrentActor() actor: ActorContext, @Query() query: ServicesListQuery) { return this.services.list(actor, query); }
  @Get(':id') @AuthenticatedOnly()
  detail(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.services.detail(actor, id); }
  @Get(':id/messages') @AuthenticatedOnly()
  messages(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Query() query: ServicesPageQuery) { return this.services.messages(actor, id, query); }
  @Post() @RequirePermissions('services.create_self')
  create(@CurrentActor() actor: ActorContext, @Body() input: CreateServiceInput) { return this.services.create(actor, input); }
  @Post(':id/messages') @AuthenticatedOnly()
  reply(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: ServiceMessageInput) { return this.services.reply(actor, id, input); }
  @Post(':id/claim') @HttpCode(200) @RequirePermissions('services.manage')
  claim(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: ServiceVersionInput) { return this.services.claim(actor, id, input); }
  @Post(':id/status') @HttpCode(200) @AuthenticatedOnly()
  changeStatus(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: ServiceStatusInput) { return this.services.changeStatus(actor, id, input); }
}
