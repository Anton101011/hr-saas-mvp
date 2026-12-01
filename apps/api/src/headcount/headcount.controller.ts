import { BadRequestException, Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { HCRequestStatus } from '@northstar/database';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { CandidateInput, HCBudgetInput, HCRequestInput, OfferInput, OfferStatusInput } from './headcount.dto';
import { HeadcountService } from './headcount.service';

@ApiTags('Headcount and recruiting')
@Controller('v1')
export class HeadcountController {
  constructor(private readonly headcount: HeadcountService) {}

  @Get('hc-budgets')
  @RequirePermissions('hc.read')
  @ApiOperation({ operationId: 'listHCBudgets' })
  listBudgets(@CurrentActor() actor: ActorContext, @Query('fiscalYear') fiscalYear?: string) {
    if (fiscalYear && (!Number.isInteger(Number(fiscalYear)) || Number(fiscalYear) < 2000)) throw new BadRequestException('Invalid fiscal year');
    return this.headcount.listBudgets(actor, fiscalYear ? Number(fiscalYear) : undefined);
  }

  @Put('hc-budgets')
  @RequirePermissions('hc.create')
  @ApiOperation({ operationId: 'upsertHCBudget' })
  upsertBudget(@CurrentActor() actor: ActorContext, @Body() input: HCBudgetInput) {
    return this.headcount.upsertBudget(actor, input);
  }

  @Get('hc-requests')
  @RequirePermissions('hc.read')
  @ApiOperation({ operationId: 'listHCRequests' })
  listRequests(@CurrentActor() actor: ActorContext, @Query('status') status?: string, @Query('page') page = '1') {
    if (status && !Object.values(HCRequestStatus).includes(status as HCRequestStatus)) throw new BadRequestException('Unknown HC request status');
    return this.headcount.listRequests(actor, status, Math.max(1, Math.floor(Number(page) || 1)));
  }

  @Post('hc-requests')
  @RequirePermissions('hc.create')
  @ApiOperation({ operationId: 'createHCRequest' })
  createRequest(@CurrentActor() actor: ActorContext, @Body() input: HCRequestInput) {
    return this.headcount.createRequest(actor, input);
  }

  @Post('hc-requests/:requestId/submit')
  @HttpCode(200)
  @RequirePermissions('hc.submit')
  @ApiOperation({ operationId: 'submitHCRequest' })
  submitRequest(@CurrentActor() actor: ActorContext, @Param('requestId') requestId: string) {
    return this.headcount.submitRequest(actor, requestId);
  }

  @Get('candidates')
  @RequirePermissions('recruiting.read')
  @ApiOperation({ operationId: 'listCandidates', deprecated: true })
  listCandidates(@CurrentActor() actor: ActorContext, @Query('hcRequestId') hcRequestId?: string) {
    return this.headcount.listCandidates(actor.tenantId, hcRequestId);
  }

  @Post('candidates')
  @RequirePermissions('recruiting.create')
  @ApiOperation({ operationId: 'createCandidate', deprecated: true })
  createCandidate(@CurrentActor() actor: ActorContext, @Body() input: CandidateInput) {
    return this.headcount.createCandidate(actor, input);
  }

  @Get('offers')
  @RequirePermissions('recruiting.read')
  @ApiOperation({ operationId: 'listOffers', deprecated: true })
  listOffers(@CurrentActor() actor: ActorContext, @Query('hcRequestId') hcRequestId?: string) {
    return this.headcount.listOffers(actor.tenantId, hcRequestId);
  }

  @Post('offers')
  @RequirePermissions('recruiting.offer')
  @ApiOperation({ operationId: 'createOffer', deprecated: true })
  createOffer(@CurrentActor() actor: ActorContext, @Body() input: OfferInput) {
    return this.headcount.createOffer(actor, input);
  }

  @Patch('offers/:offerId/status')
  @RequirePermissions('recruiting.offer')
  @ApiOperation({ operationId: 'updateOfferStatus', deprecated: true })
  updateOfferStatus(@CurrentActor() actor: ActorContext, @Param('offerId') offerId: string, @Body() input: OfferStatusInput) {
    return this.headcount.updateOfferStatus(actor, offerId, input);
  }
}
