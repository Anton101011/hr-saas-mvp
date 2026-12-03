import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { LearningModuleService } from './learning-module.service';

@Injectable()
export class LearningCampaignScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LearningCampaignScheduler.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly learning: LearningModuleService) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.dispatch(), 30_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async dispatch() {
    try {
      const count = await this.learning.dispatchDueCampaigns();
      if (count) this.logger.log(`Dispatched ${count} learning campaign run(s)`);
    } catch (error) {
      this.logger.error('Learning campaign dispatch failed', error instanceof Error ? error.stack : String(error));
    }
    try {
      const count = await this.learning.dispatchDueLearningReminders();
      if (count) this.logger.log(`Sent ${count} learning reminder(s)`);
    } catch (error) {
      this.logger.error('Learning reminder dispatch failed', error instanceof Error ? error.stack : String(error));
    }
    try {
      const count = await this.learning.dispatchDueLearningRecertifications();
      if (count) this.logger.log(`Created ${count} certificate renewal assignment(s)`);
    } catch (error) {
      this.logger.error('Learning certificate renewal dispatch failed', error instanceof Error ? error.stack : String(error));
    }
  }
}
