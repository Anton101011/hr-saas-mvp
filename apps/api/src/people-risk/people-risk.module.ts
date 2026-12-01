import { Module } from '@nestjs/common';
import { PeopleRiskController } from './people-risk.controller';
import { PeopleRiskService } from './people-risk.service';
@Module({ controllers: [PeopleRiskController], providers: [PeopleRiskService] }) export class PeopleRiskModule {}
