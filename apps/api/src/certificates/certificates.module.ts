import { Module } from '@nestjs/common';
import { CertificatesController, MyCertificatesController } from './certificates.controller';
import { CertificatesService } from './certificates.service';

@Module({ controllers: [CertificatesController, MyCertificatesController], providers: [CertificatesService] })
export class CertificatesModule {}
