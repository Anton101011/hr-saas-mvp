import { Body, Controller, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthenticatedOnly, CurrentActor } from './auth.decorators';
import { ActorContext } from './auth.types';
import { UserPreferencesDto } from './user-preferences.dto';
import { UserPreferencesService } from './user-preferences.service';

@ApiTags('Auth')
@Controller('v1/me')
export class UserPreferencesController {
  constructor(private readonly service: UserPreferencesService) {}

  @Put('preferences')
  @AuthenticatedOnly()
  @ApiOperation({ operationId: 'updateMyPreferences' })
  update(@CurrentActor() actor: ActorContext, @Body() input: UserPreferencesDto) {
    return this.service.updateLocale(actor, input.uiLocale);
  }
}
