import { Module } from '@nestjs/common';
import { LearningController } from './learning.controller';
import { LearningService } from './learning.service';
import { TrainingController } from './training.controller';
import { TrainingService } from './training.service';

@Module({ controllers: [LearningController, TrainingController], providers: [LearningService, TrainingService] })
export class LearningModule {}
