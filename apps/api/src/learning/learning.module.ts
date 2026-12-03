import { Module } from '@nestjs/common';
import { LearningController } from './learning.controller';
import { LearningService } from './learning.service';
import { TrainingController } from './training.controller';
import { TrainingService } from './training.service';
import { LearningModuleController } from './learning-module.controller';
import { LearningModuleService } from './learning-module.service';
import { LearningStorageService } from './learning-storage.service';
import { LearningCampaignScheduler } from './learning-campaign-scheduler';
import { WorkflowsModule } from '../workflows/workflows.module';

@Module({ imports: [WorkflowsModule], controllers: [LearningController, TrainingController, LearningModuleController], providers: [LearningService, TrainingService, LearningModuleService, LearningStorageService, LearningCampaignScheduler] })
export class LearningModule {}
