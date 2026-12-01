import { RecruitingController } from './recruiting.controller';
import { RecruitingService } from './recruiting.service';
import { Module } from '@nestjs/common';
import { WorkflowsModule } from '../workflows/workflows.module';
import { HeadcountController } from './headcount.controller';
import { HeadcountService } from './headcount.service';

@Module({ imports: [WorkflowsModule], controllers: [HeadcountController, RecruitingController], providers: [HeadcountService, RecruitingService] })
export class HeadcountModule {}
