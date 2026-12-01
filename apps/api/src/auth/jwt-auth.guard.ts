import { CanActivate, ExecutionContext, Injectable, Optional, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma.service';
import { IS_PUBLIC } from './auth.decorators';
import { AccessTokenClaims, ActorContext, PASSWORD_CHANGE_ALLOWED } from './auth.types';
import { authorizationAvailability, CurrentAuthorizationResolver } from './current-authorization.resolver';

type AuthenticatedRequest = {
  headers: { authorization?: string };
  actor?: ActorContext;
};

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    @Optional() private readonly resolver?: CurrentAuthorizationResolver,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = request.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) throw new UnauthorizedException('Bearer token is required');

    let claims: AccessTokenClaims;
    try {
      claims = await this.jwt.verifyAsync<AccessTokenClaims>(token);
    } catch {
      throw new UnauthorizedException('Bearer token is invalid or expired');
    }
    if (!claims || typeof claims !== 'object' || typeof claims.sub !== 'string' || !claims.sub || typeof claims.tenantId !== 'string' || !claims.tenantId) throw new UnauthorizedException('Bearer token is invalid');
    const version = Object.prototype.hasOwnProperty.call(claims, 'ver') ? claims.ver : 1;
    const purpose = claims.purpose === undefined ? 'ACCESS' : claims.purpose;
    if (!Number.isSafeInteger(version) || version! < 1 || !['ACCESS', 'PASSWORD_CHANGE'].includes(purpose)) throw new UnauthorizedException('Bearer token is invalid');
    const user = await this.prisma.user.findFirst({
      where: { tenantId: claims.tenantId, id: claims.sub, status: 'ACTIVE' },
      select: { id: true, tenantId: true, displayName: true, status: true, sessionVersion: true, mustChangePassword: true, employee: { select: { id: true, orgUnitId: true, status: true } } },
    });
    if (!user || !authorizationAvailability(user).available || user.sessionVersion !== version) throw new UnauthorizedException('Session is no longer valid; sign in again');
    const restricted = purpose === 'PASSWORD_CHANGE' || user.mustChangePassword;
    if (restricted && !this.reflector.getAllAndOverride<boolean>(PASSWORD_CHANGE_ALLOWED, [context.getHandler(), context.getClass()])) throw new UnauthorizedException('Password change is required');
    request.actor = restricted
      ? { userId: user.id, tenantId: user.tenantId, displayName: user.displayName, employeeId: user.employee?.id ?? null, orgUnitId: user.employee?.orgUnitId ?? null, roles: [], permissionCodes: [], sessionVersion: user.sessionVersion }
      : { ...await (this.resolver ?? new CurrentAuthorizationResolver(this.prisma)).resolve(claims.tenantId, claims.sub), sessionVersion: user.sessionVersion };
    return true;
  }
}
