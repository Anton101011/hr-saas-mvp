import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { CandidateInput, OfferInput, RecruitingCandidateQuery, RecruitingCandidateUpdate, RecruitingOfferQuery, RecruitingOfferStatusInput, RecruitingPageQuery } from './headcount.dto';
import { RecruitingService } from './recruiting.service';
@ApiTags('Recruiting')
@Controller('v1/recruiting')
export class RecruitingController {
  constructor(private readonly recruiting: RecruitingService) {}
  @Get('hc-options') @RequirePermissions('recruiting.read')
  hcOptions(@CurrentActor() actor: ActorContext, @Query() query: RecruitingPageQuery) { return this.recruiting.hcOptions(actor, query); }
  @Get('candidates') @RequirePermissions('recruiting.read')
  candidates(@CurrentActor() actor: ActorContext, @Query() query: RecruitingCandidateQuery) { return this.recruiting.candidates(actor, query); }
  @Post('candidates') @RequirePermissions('recruiting.create')
  createCandidate(@CurrentActor() actor: ActorContext, @Body() input: CandidateInput) { return this.recruiting.createCandidate(actor, input); }
  @Patch('candidates/:id') @RequirePermissions('recruiting.update')
  updateCandidate(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: RecruitingCandidateUpdate) { return this.recruiting.updateCandidate(actor, id, input); }
  @Get('offers') @RequirePermissions('recruiting.read')
  offers(@CurrentActor() actor: ActorContext, @Query() query: RecruitingOfferQuery) { return this.recruiting.offers(actor, query); }
  @Post('offers') @RequirePermissions('recruiting.offer')
  createOffer(@CurrentActor() actor: ActorContext, @Body() input: OfferInput) { return this.recruiting.createOffer(actor, input); }
  @Post('offers/:id/status') @HttpCode(200) @RequirePermissions('recruiting.offer')
  updateOfferStatus(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: RecruitingOfferStatusInput) { return this.recruiting.updateOfferStatus(actor, id, input); }
}
