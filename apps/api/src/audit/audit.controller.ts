import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { AuditQueryDto } from './audit-query.dto';
import { AuditQueryService } from './audit-query.service';
@ApiTags('Audit')
@Controller('v1/audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditQueryService) {}
  @Get() @RequirePermissions('audit.read')
  list(@CurrentActor() actor: ActorContext, @Query() query: AuditQueryDto) { return this.audit.list(actor, query); }
}
