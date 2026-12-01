import { randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@northstar/database';
import { ActorContext } from '../auth/auth.types';
import { authorizationAvailability } from '../auth/current-authorization.resolver';
import { hashPassword, verifyPassword } from '../auth/password';
import { rolesForPermission } from '../platform/authorization-policy';
import { EmployeeScopeService } from '../platform/employee-scope.service';
import { PrismaService } from '../prisma.service';
import { ChangePasswordInput, EligibleAccountsQuery, LinkAccountInput, ProvisionAccountInput, ResetPasswordInput } from './accounts.dto';

type Tx = Prisma.TransactionClient;
const accountSelect = { id: true, displayName: true, email: true, status: true, sessionVersion: true, mustChangePassword: true } as const;
type Account = Prisma.UserGetPayload<{ select: typeof accountSelect }>;
const publicAccount = (row: Account) => ({ id: row.id, displayName: row.displayName, email: row.email, status: row.status, sessionVersion: row.sessionVersion, mustChangePassword: row.mustChangePassword });
const availableStatuses = ['PRE_ONBOARDING', 'ACTIVE', 'PENDING_EXIT'] as const;

@Injectable()
export class AccountsService {
  constructor(private readonly prisma: PrismaService, private readonly scopes: EmployeeScopeService) {}
  private async employee(tx: Tx, actor: ActorContext, employeeId: string) {
    if (!rolesForPermission(actor.roles, 'rbac.users.assign_roles').some(role => role.dataScope === 'TENANT')) throw new ForbiddenException('Tenant-wide rbac.users.assign_roles is required');
    const scope = await this.scopes.where(actor, 'employees.update');
    const employee = await tx.employee.findFirst({ where: { AND: [scope, { tenantId: actor.tenantId, id: employeeId }] }, select: { id: true, fullName: true, status: true, userId: true } });
    if (!employee) throw new NotFoundException('Employee not found');
    return employee;
  }
  private available(employee: { status: string; userId: string | null }) {
    if (!availableStatuses.includes(employee.status as typeof availableStatuses[number])) throw new ConflictException('Employment is unavailable for account provisioning');
    if (employee.userId) throw new ConflictException('Employee already has an account');
  }
  private async bind(tx: Tx, tenantId: string, employeeId: string, userId: string) {
    const claimed = await tx.employee.updateMany({ where: { tenantId, id: employeeId, userId: null, status: { in: [...availableStatuses] } }, data: { userId } });
    if (!claimed.count) throw new ConflictException('Employee account binding changed; refresh and retry');
  }
  private audit(tx: Tx, actor: ActorContext, action: string, userId: string, summary: unknown) {
    return tx.auditLog.create({ data: { tenantId: actor.tenantId, actorUserId: actor.userId, action, resourceType: 'user', resourceId: userId, summary: JSON.stringify(summary) } });
  }
  async get(actor: ActorContext, employeeId: string) {
    return this.prisma.$transaction(async tx => {
      const employee = await this.employee(tx, actor, employeeId);
      if (!employee.userId) return { linked: false, account: null };
      const account = await tx.user.findFirst({ where: { tenantId: actor.tenantId, id: employee.userId }, select: accountSelect });
      if (!account) throw new NotFoundException('Account not found');
      return { linked: true, account: publicAccount(account) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async eligible(actor: ActorContext, query: EligibleAccountsQuery) {
    if (query.search !== undefined && (typeof query.search !== 'string' || query.search.length > 100)) throw new BadRequestException('search must be at most 100 characters');
    return this.prisma.$transaction(async tx => {
      const employee = await this.employee(tx, actor, query.employeeId);this.available(employee);
      const search = query.search?.trim();
      if (!search) return [];
      const rows = await tx.user.findMany({ where: { tenantId: actor.tenantId, status: 'ACTIVE', employee: null, OR: [{ displayName: { contains: search, mode: 'insensitive' } }, { email: { contains: search, mode: 'insensitive' } }] }, select: accountSelect, orderBy: [{ displayName: 'asc' }, { id: 'asc' }], take: 20 });
      return rows.map(publicAccount);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async provision(actor: ActorContext, employeeId: string, input: ProvisionAccountInput) {
    return this.prisma.$transaction(async tx => {
      const employee = await this.employee(tx, actor, employeeId);this.available(employee);
      const email = input.email.trim().toLowerCase();
      if (await tx.user.findFirst({ where: { tenantId: actor.tenantId, email: { equals: email, mode: 'insensitive' } }, select: { id: true } })) throw new ConflictException('An account with this email already exists; use explicit account linking');
      const temporaryPassword = randomBytes(24).toString('base64url');
      const account = await tx.user.create({ data: { tenantId: actor.tenantId, email, displayName: employee.fullName, passwordHash: await hashPassword(temporaryPassword), mustChangePassword: true }, select: accountSelect });
      await this.bind(tx, actor.tenantId, employee.id, account.id);
      await this.audit(tx, actor, 'user.account.provision', account.id, { employeeId, sessionVersion: account.sessionVersion });
      return { account: publicAccount(account), temporaryPassword };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async link(actor: ActorContext, employeeId: string, input: LinkAccountInput) {
    return this.prisma.$transaction(async tx => {
      const employee = await this.employee(tx, actor, employeeId);this.available(employee);
      const account = await tx.user.findFirst({ where: { tenantId: actor.tenantId, id: input.userId, status: 'ACTIVE', employee: null }, select: accountSelect });
      if (!account) throw new NotFoundException('Active unbound account not found');
      if (account.sessionVersion !== input.expectedSessionVersion) throw new ConflictException('Account credentials changed; refresh and retry');
      const claimed = await tx.user.updateMany({ where: { tenantId: actor.tenantId, id: account.id, status: 'ACTIVE', employee: null, sessionVersion: input.expectedSessionVersion }, data: { sessionVersion: { increment: 1 } } });
      if (!claimed.count) throw new ConflictException('Account binding or credentials changed; refresh and retry');
      await this.bind(tx, actor.tenantId, employee.id, account.id);
      await this.audit(tx, actor, 'user.account.link', account.id, { employeeId, sessionVersion: account.sessionVersion + 1 });
      return { account: publicAccount({ ...account, sessionVersion: account.sessionVersion + 1 }) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async resetPassword(actor: ActorContext, employeeId: string, input: ResetPasswordInput) {
    return this.prisma.$transaction(async tx => {
      const employee = await this.employee(tx, actor, employeeId);
      if (!employee.userId) throw new NotFoundException('Employee account not found');
      if (employee.userId === actor.userId) throw new BadRequestException('Use your current password to change your own password');
      const account = await tx.user.findFirst({ where: { tenantId: actor.tenantId, id: employee.userId }, select: accountSelect });
      if (!account) throw new NotFoundException('Account not found');
      if (account.sessionVersion !== input.expectedSessionVersion) throw new ConflictException('Account credentials changed; refresh and retry');
      const temporaryPassword = randomBytes(24).toString('base64url');
      const claimed = await tx.user.updateMany({ where: { tenantId: actor.tenantId, id: account.id, sessionVersion: input.expectedSessionVersion }, data: { passwordHash: await hashPassword(temporaryPassword), mustChangePassword: true, sessionVersion: { increment: 1 } } });
      if (!claimed.count) throw new ConflictException('Account credentials changed; refresh and retry');
      await this.audit(tx, actor, 'user.password.reset', account.id, { employeeId, sessionVersion: account.sessionVersion + 1, reason: input.reason.trim() });
      return { account: publicAccount({ ...account, sessionVersion: account.sessionVersion + 1, mustChangePassword: true }), temporaryPassword };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async changePassword(actor: ActorContext, input: ChangePasswordInput) {
    if (!Number.isSafeInteger(actor.sessionVersion) || actor.sessionVersion! < 1) throw new UnauthorizedException('A checked session generation is required');
    if (input.currentPassword === input.newPassword) throw new BadRequestException('New password must differ from current password');
    return this.prisma.$transaction(async tx => {
      const user = await tx.user.findFirst({ where: { tenantId: actor.tenantId, id: actor.userId, status: 'ACTIVE' }, select: { id: true, status: true, passwordHash: true, sessionVersion: true, employee: { select: { status: true } } } });
      if (!user || !authorizationAvailability(user).available || user.sessionVersion !== actor.sessionVersion) throw new UnauthorizedException('Session is no longer valid; sign in again');
      if (!await verifyPassword(input.currentPassword, user.passwordHash)) throw new BadRequestException('Current password is incorrect');
      const claimed = await tx.user.updateMany({ where: { tenantId: actor.tenantId, id: actor.userId, status: 'ACTIVE', sessionVersion: actor.sessionVersion, passwordHash: user.passwordHash }, data: { passwordHash: await hashPassword(input.newPassword), mustChangePassword: false, sessionVersion: { increment: 1 } } });
      if (!claimed.count) throw new ConflictException('Password changed concurrently; sign in again');
      await this.audit(tx, actor, 'user.password.change', user.id, { sessionVersion: user.sessionVersion + 1 });
      return { changed: true, reauthenticate: true };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}
