import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ActorContext } from '../auth/auth.types';
import { AuthenticatedOnly, CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { CompetencyService } from './competency.service';
import { CreateCompetencyAssessmentDto, CreateCompetencyDto, UpdateCompetencyDto } from './competency.dto';
@ApiTags('Competencies and assessment evidence')
@Controller('v1')
export class CompetencyController {
  constructor(private readonly competencies:CompetencyService) {}
  @Get('organization/competencies') @RequirePermissions('organization.read')
  list(@CurrentActor() actor:ActorContext) {return this.competencies.list(actor);}
  @Post('organization/competencies') @RequirePermissions('organization.update')
  create(@CurrentActor() actor:ActorContext,@Body() input:CreateCompetencyDto) {return this.competencies.create(actor,input);}
  @Patch('organization/competencies/:id') @RequirePermissions('organization.update')
  update(@CurrentActor() actor:ActorContext,@Param('id',new ParseUUIDPipe({version:'4'})) id:string,@Body() input:UpdateCompetencyDto) {return this.competencies.update(actor,id,input);}
  @Get('employees/:id/competency-assessments') @AuthenticatedOnly()
  assessments(@CurrentActor() actor:ActorContext,@Param('id',new ParseUUIDPipe({version:'4'})) id:string) {return this.competencies.assessments(actor,id);}
  @Post('employees/:id/competency-assessments') @RequirePermissions('organization.update','employees.read_private')
  assess(@CurrentActor() actor:ActorContext,@Param('id',new ParseUUIDPipe({version:'4'})) id:string,@Body() input:CreateCompetencyAssessmentDto) {return this.competencies.assess(actor,id,input);}
  @Get('me/competency-assessments') @AuthenticatedOnly()
  self(@CurrentActor() actor:ActorContext) {return this.competencies.assessments(actor,actor.employeeId??'');}
}
