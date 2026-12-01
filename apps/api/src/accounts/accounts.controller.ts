import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query, SetMetadata } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthenticatedOnly, CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext, PASSWORD_CHANGE_ALLOWED } from '../auth/auth.types';
import { ChangePasswordInput, EligibleAccountsQuery, LinkAccountInput, ProvisionAccountInput, ResetPasswordInput } from './accounts.dto';
import { AccountsService } from './accounts.service';

@ApiTags('Employee accounts')
@Controller('v1/employees')
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}
  @Get(':id/account') @RequirePermissions('rbac.users.assign_roles', 'employees.update')
  get(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string) { return this.accounts.get(actor, id); }
  @Post(':id/account') @Header('Cache-Control', 'no-store') @RequirePermissions('rbac.users.assign_roles', 'employees.update')
  provision(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: ProvisionAccountInput) { return this.accounts.provision(actor, id, input); }
  @Post(':id/account/link') @HttpCode(200) @RequirePermissions('rbac.users.assign_roles', 'employees.update')
  link(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: LinkAccountInput) { return this.accounts.link(actor, id, input); }
  @Post(':id/account/reset-password') @HttpCode(200) @Header('Cache-Control', 'no-store') @RequirePermissions('rbac.users.assign_roles', 'employees.update')
  resetPassword(@CurrentActor() actor: ActorContext, @Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Body() input: ResetPasswordInput) { return this.accounts.resetPassword(actor, id, input); }
}
@ApiTags('Auth')
@Controller('v1/auth')
export class PasswordController {
  constructor(private readonly accounts: AccountsService) {}
  @Post('password') @HttpCode(200) @AuthenticatedOnly() @SetMetadata(PASSWORD_CHANGE_ALLOWED, true)
  change(@CurrentActor() actor: ActorContext, @Body() input: ChangePasswordInput) { return this.accounts.changePassword(actor, input); }
}

@ApiTags('Employee accounts')
@Controller('v1/employee-accounts')
export class EligibleAccountsController {
  constructor(private readonly accounts: AccountsService) {}
  @Get('eligible') @RequirePermissions('rbac.users.assign_roles', 'employees.update')
  eligible(@CurrentActor() actor: ActorContext, @Query() query: EligibleAccountsQuery) { return this.accounts.eligible(actor, query); }
}
