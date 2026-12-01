import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { ActorContext } from './auth.types';

export const IS_PUBLIC = 'northstar:is-public';
export const REQUIRED_PERMISSIONS = 'northstar:required-permissions';
export const AUTHENTICATED_ONLY = 'northstar:authenticated-only';

export const Public = () => SetMetadata(IS_PUBLIC, true);
export const AuthenticatedOnly = () => SetMetadata(AUTHENTICATED_ONLY, true);
export const RequirePermissions = (...permissions: string[]) => SetMetadata(REQUIRED_PERMISSIONS, permissions);

export const CurrentActor = createParamDecorator((_data: unknown, context: ExecutionContext): ActorContext => {
  const request = context.switchToHttp().getRequest<{ actor: ActorContext }>();
  return request.actor;
});
