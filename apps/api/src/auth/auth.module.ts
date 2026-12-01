import { CurrentAuthorizationController } from './current-authorization.controller';
import { CurrentAuthorizationService } from './current-authorization.service';
import { CurrentAuthorizationResolver } from './current-authorization.resolver';
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { CurrentUserController } from './current-user.controller';
import { UserPreferencesController } from './user-preferences.controller';
import { UserPreferencesService } from './user-preferences.service';

@Module({
  imports: [JwtModule.register({ secret: process.env.JWT_ACCESS_SECRET, signOptions: { expiresIn: '15m' } })],
  controllers: [AuthController, CurrentUserController, CurrentAuthorizationController, UserPreferencesController],
  providers: [AuthService, CurrentAuthorizationService, CurrentAuthorizationResolver, UserPreferencesService],
  exports: [JwtModule, CurrentAuthorizationResolver],
})
export class AuthModule {}
