import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../../auth/auth.decorators';
import { ActorContext } from '../../auth/auth.types';
import { EsocialConfigInput, EsocialDownloadQuery, EsocialExportListQuery, EsocialPaymentExportInput, EsocialRemunExportInput, EsocialRubricExportInput } from './esocial.dto';
import { EsocialService } from './esocial.service';

const uuid = new ParseUUIDPipe({ version: '4' });

@ApiTags('Payroll Brazil (CLT)')
@Controller('v1/payroll/br/esocial')
export class EsocialController {
  constructor(private readonly esocial: EsocialService) {}

  @Get('config') @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.publish')
  config(@CurrentActor() actor: ActorContext) { return this.esocial.config(actor); }
  @Put('config') @RequirePermissions('payroll.publish')
  saveConfig(@CurrentActor() actor: ActorContext, @Body() input: EsocialConfigInput) { return this.esocial.saveConfig(actor, input); }
  @Get('certificate') @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.publish')
  certificate(@CurrentActor() actor: ActorContext) { return this.esocial.certificate(actor); }
  @Get('rubrics') @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.publish')
  rubrics(@CurrentActor() actor: ActorContext) { return this.esocial.rubrics(actor); }

  @Post('exports/rubrics') @HttpCode(200) @RequirePermissions('payroll.publish')
  exportRubrics(@CurrentActor() actor: ActorContext, @Body() input: EsocialRubricExportInput) { return this.esocial.exportRubrics(actor, input); }
  @Post('exports/remuneration') @HttpCode(200) @RequirePermissions('payroll.publish')
  exportRemuneration(@CurrentActor() actor: ActorContext, @Body() input: EsocialRemunExportInput) { return this.esocial.exportRemuneration(actor, input); }
  @Post('exports/payments') @HttpCode(200) @RequirePermissions('payroll.publish')
  exportPayments(@CurrentActor() actor: ActorContext, @Body() input: EsocialPaymentExportInput) { return this.esocial.exportPayments(actor, input); }

  @Get('exports') @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.publish')
  exports(@CurrentActor() actor: ActorContext, @Query() query: EsocialExportListQuery) { return this.esocial.exports(actor, query); }
  @Get('exports/:id') @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.publish')
  exportDetail(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string) { return this.esocial.exportDetail(actor, id); }
  @Get('exports/:id/download') @Header('Cache-Control', 'no-store') @RequirePermissions('payroll.publish')
  download(@CurrentActor() actor: ActorContext, @Param('id', uuid) id: string, @Query() query: EsocialDownloadQuery) { return this.esocial.download(actor, id, query.signed === 'true'); }
}
