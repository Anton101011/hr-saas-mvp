import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthenticatedOnly, CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { CertificateRequestInput, CertificateReviewInput } from './certificates.dto';
import { CertificatesService } from './certificates.service';

@ApiTags('Certificates')
@Controller('v1/certificate-requests')
export class CertificatesController {
  constructor(private readonly certificates: CertificatesService) {}

  @Get('mine') @Header('Cache-Control', 'no-store') @RequirePermissions('certificates.read_self')
  mine(@CurrentActor() actor: ActorContext) { return this.certificates.mine(actor); }

  @Post() @Header('Cache-Control', 'no-store') @RequirePermissions('certificates.request_self')
  request(@CurrentActor() actor: ActorContext, @Body() input: CertificateRequestInput) { return this.certificates.createRequest(actor, input); }

  @Get() @AuthenticatedOnly() @RequirePermissions('certificates.manage')
  queue(@CurrentActor() actor: ActorContext) { return this.certificates.queue(actor); }

  @Post(':id/issue') @HttpCode(200) @Header('Cache-Control', 'no-store') @RequirePermissions('certificates.manage')
  issue(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: CertificateReviewInput) { return this.certificates.issue(actor, id, input); }

  @Post(':id/reject') @HttpCode(200) @Header('Cache-Control', 'no-store') @RequirePermissions('certificates.manage')
  reject(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: CertificateReviewInput) { return this.certificates.reject(actor, id, input); }
}

@ApiTags('My certificates')
@Controller('v1/me/certificates')
export class MyCertificatesController {
  constructor(private readonly certificates: CertificatesService) {}

  @Get(':id/download') @Header('Cache-Control', 'no-store') @RequirePermissions('certificates.read_self')
  download(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.certificates.download(actor, id); }
}
