import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { NotificationsService } from './notifications.service';

@ApiTags('Notifications')
@Controller('v1/notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get() @RequirePermissions('notifications.read_self') @ApiOperation({ operationId: 'listNotifications' })
  list(@CurrentActor() actor: ActorContext, @Query('page') page?: string, @Query('pageSize') pageSize?: string, @Query('unreadOnly') unreadOnly?: string) {
    return this.notifications.list(actor, { page, pageSize, unreadOnly });
  }

  @Post(':notificationId/read') @HttpCode(200) @RequirePermissions('notifications.read_self') @ApiOperation({ operationId: 'markNotificationRead' })
  markRead(@CurrentActor() actor: ActorContext, @Param('notificationId', new ParseUUIDPipe({ version: '4' })) notificationId: string) {
    return this.notifications.markRead(actor, notificationId);
  }
}
