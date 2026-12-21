import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { BusinessType, TaskStatus, WorkflowStatus } from '@northstar/database';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { WorkflowDecisionInput, WorkflowTemplateInput } from './workflow.dto';
import { WorkflowService } from './workflow.service';

@ApiTags('Workflows and approvals')
@Controller('v1')
export class WorkflowController {
  constructor(private readonly workflows: WorkflowService) {}

  @Get('workflow-instances')
  @RequirePermissions('workflows.instances.read')
  @ApiOperation({ operationId: 'listWorkflowInstances' })
  listInstances(
    @CurrentActor() actor: ActorContext,
    @Query('status') status?: string,
    @Query('businessType') businessType?: string,
  ) {
    if (status && !Object.values(WorkflowStatus).includes(status as WorkflowStatus)) throw new BadRequestException('Unknown workflow status');
    if (businessType && !Object.values(BusinessType).includes(businessType as BusinessType)) throw new BadRequestException('Unknown workflow business type');
    return this.workflows.listInstances(actor, { status: status as WorkflowStatus | undefined, businessType: businessType as BusinessType | undefined });
  }

  @Get('workflow-instances/mine')
  @RequirePermissions('workflows.tasks.read_self')
  @ApiOperation({ operationId: 'listMyWorkflowInstances' })
  listMine(@CurrentActor() actor: ActorContext) {
    return this.workflows.listMine(actor);
  }

  @Get('workflow-templates')
  @RequirePermissions('workflows.templates.read')
  @ApiOperation({ operationId: 'listWorkflowTemplates' })
  listTemplates(@CurrentActor() actor: ActorContext, @Query('businessType') businessType?: string) {
    if (businessType && !Object.values(BusinessType).includes(businessType as BusinessType)) throw new BadRequestException('Unknown workflow business type');
    return this.workflows.listTemplates(actor.tenantId, businessType as BusinessType | undefined);
  }

  @Put('workflow-templates')
  @RequirePermissions('workflows.templates.manage')
  @ApiOperation({ operationId: 'upsertWorkflowTemplate' })
  upsertTemplate(@CurrentActor() actor: ActorContext, @Body() input: WorkflowTemplateInput) {
    return this.workflows.upsertTemplate(actor, input);
  }

  @Get('workflow-instances/:instanceId')
  @RequirePermissions('workflows.instances.read')
  @ApiOperation({ operationId: 'getWorkflowInstance' })
  getInstance(@CurrentActor() actor: ActorContext, @Param('instanceId') instanceId: string) {
    return this.workflows.getInstance(actor, instanceId);
  }

  @Get('workflow-tasks')
  @RequirePermissions('workflows.tasks.read_self')
  @ApiOperation({ operationId: 'listMyWorkflowTasks' })
  listTasks(@CurrentActor() actor: ActorContext, @Query('status') status = TaskStatus.PENDING) {
    if (!Object.values(TaskStatus).includes(status as TaskStatus)) throw new BadRequestException('Unknown task status');
    return this.workflows.listMyTasks(actor, status as TaskStatus);
  }

  @Post('workflow-tasks/:taskId/decision')
  @HttpCode(200)
  @RequirePermissions('workflows.tasks.decide')
  @ApiOperation({ operationId: 'decideWorkflowTask' })
  decide(@CurrentActor() actor: ActorContext, @Param('taskId') taskId: string, @Body() input: WorkflowDecisionInput) {
    return this.workflows.decide(actor, taskId, input);
  }

  @Get('workflow-cc')
  @RequirePermissions('workflows.tasks.read_self')
  @ApiOperation({ operationId: 'listMyWorkflowCc' })
  listCc(@CurrentActor() actor: ActorContext) {
    return this.workflows.listMyCc(actor);
  }

  @Post('workflow-cc/:id/read')
  @HttpCode(200)
  @RequirePermissions('workflows.tasks.read_self')
  @ApiOperation({ operationId: 'readWorkflowCc' })
  readCc(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.workflows.markCcRead(actor, id);
  }

  @Get('workflow-tasks/:taskId')
  @RequirePermissions('workflows.tasks.read_self')
  @ApiOperation({ operationId: 'getMyWorkflowTask' })
  getTask(@CurrentActor() actor: ActorContext, @Param('taskId') taskId: string) {
    return this.workflows.getMyTask(actor, taskId);
  }
}
