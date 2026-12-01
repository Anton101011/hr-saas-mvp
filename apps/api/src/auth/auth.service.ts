import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma.service';
import { verifyPassword } from './password';

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService) {}

  async loginLocal(account: string, password: string, requestedTenant?: string) {
    const tenant = (process.env.AUTH_TENANT_SLUG || process.env.BOOTSTRAP_TENANT_SLUG)?.trim().toLowerCase();
    if (!tenant) throw new ServiceUnavailableException('系统尚未配置登录，请联系管理员');
    if (requestedTenant && requestedTenant.trim().toLowerCase() !== tenant) throw new UnauthorizedException('账号或密码错误');
    return this.login(tenant, account.trim(), password);
  }

  async login(tenantSlug: string, account: string, password: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { slug: tenantSlug.trim().toLowerCase() } });
    if (!tenant) throw new UnauthorizedException('账号或密码错误，或账号已停用');

    const include = {
      employee: { select: { status: true } },
      roleAssignments: { include: { role: { include: { permissions: { include: { permission: true } } } } } },
    } as const;
    const normalized = account.trim();
    const user = normalized.includes('@')
      ? await this.prisma.user.findUnique({ where: { tenantId_email: { tenantId: tenant.id, email: normalized.toLowerCase() } }, include })
      : await this.prisma.user.findFirst({ where: { tenantId: tenant.id, employee: { employeeNo: normalized } }, include });
    if (!user || user.status !== 'ACTIVE' || (user.employee && ['SEPARATED', 'CANCELLED', 'SUSPENDED'].includes(user.employee.status)) || !(await verifyPassword(password, user.passwordHash))) {
      throw new UnauthorizedException('账号或密码错误，或账号已停用');
    }

    const passwordChangeRequired = user.mustChangePassword;
    const accessToken = await this.jwt.signAsync({ sub: user.id, tenantId: user.tenantId, ver: user.sessionVersion, purpose: passwordChangeRequired ? 'PASSWORD_CHANGE' : 'ACCESS' });
    const roleCodes = user.roleAssignments.filter(({ role }) => role.active !== false).map(({ role }) => role.code);
    return {
      accessToken,
      passwordChangeRequired,
      expiresIn: 900,
      user: { id: user.id, displayName: user.displayName, email: user.email, roleCodes },
    };
  }
}
