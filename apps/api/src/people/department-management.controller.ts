import { Body, Controller, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { DepartmentCreateDto, DepartmentImportDto } from './department-management.dto';
import { DepartmentManagementService } from './department-management.service';
@ApiTags('Department management')
@Controller('v1/organization/departments')
export class DepartmentManagementController {
  constructor(private readonly service: DepartmentManagementService) {}
  @Post() @RequirePermissions('organization.create')
  create(@CurrentActor() actor: ActorContext, @Body() body: DepartmentCreateDto) { return this.service.create(actor,body); }
  @Post('import') @RequirePermissions('organization.create')
  import(@CurrentActor() actor: ActorContext, @Body() body: DepartmentImportDto) { return this.service.import(actor,body); }
}
