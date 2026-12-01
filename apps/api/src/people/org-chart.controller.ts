import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { OrgChartService } from './org-chart.service';
@ApiTags('Organization chart')
@Controller('v1/organization')
export class OrgChartController {
  constructor(private readonly service:OrgChartService) {}
  @Get('chart') @RequirePermissions('organization.read')
  chart(@CurrentActor() actor:ActorContext,@Query('rootId') rootId?:string,@Query('asOf') asOf?:string,@Query('capacityMode') capacityMode?:string,@Query('maxDepartmentDepth') maxDepartmentDepth?:string) {
    return this.service.chart(actor,{rootId,asOf,capacityMode,maxDepartmentDepth});
  }
}
