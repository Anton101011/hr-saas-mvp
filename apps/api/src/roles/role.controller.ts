import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequirePermissions } from '../auth/auth.decorators';
import { ActorContext } from '../auth/auth.types';
import { AccountLookupQuery, AssignRolesDto, CreateRoleDto, DeleteRoleDto, UpdateRoleDto, RoleStateDto } from './role.dto';
import { RoleService } from './role.service';

@ApiTags('Roles and permissions')
@Controller('v1')
export class RoleController {
  constructor(private readonly roles: RoleService) {}

  @Get('roles')
  @RequirePermissions('rbac.roles.read')
  @ApiOperation({ operationId: 'listRoles' })
  list(@CurrentActor() actor: ActorContext) {
    return this.roles.list(actor.tenantId);
  }

  @Post('roles')
  @RequirePermissions('rbac.roles.create')
  @ApiOperation({ operationId: 'createRole' })
  create(@CurrentActor() actor: ActorContext, @Body() input: CreateRoleDto) {
    return this.roles.create(actor, input);
  }

  @Get('roles/:roleId') @RequirePermissions('rbac.roles.read') @ApiOperation({ operationId: 'getRole' })
  get(@CurrentActor() actor: ActorContext, @Param('roleId') id: string) { return this.roles.get(actor.tenantId, id); }

  @Put('roles/:roleId') @RequirePermissions('rbac.roles.update') @ApiOperation({ operationId: 'updateRole' })
  update(@CurrentActor() actor: ActorContext, @Param('roleId') id: string, @Body() input: UpdateRoleDto) { return this.roles.update(actor, id, input); }

  @Delete('roles/:roleId') @RequirePermissions('rbac.roles.delete') @ApiOperation({ operationId: 'deleteRole' })
  remove(@CurrentActor() actor: ActorContext, @Param('roleId') id: string, @Body() input: DeleteRoleDto) { return this.roles.remove(actor, id, input); }

  @Get('roles/:roleId/impact') @RequirePermissions('rbac.roles.update') @ApiOperation({ operationId: 'getRoleImpact' })
  impact(@CurrentActor() actor: ActorContext, @Param('roleId') id: string) { return this.roles.impact(actor.tenantId, id); }

  @Post('roles/:roleId/state') @RequirePermissions('rbac.roles.update') @ApiOperation({ operationId: 'setRoleState' })
  setState(@CurrentActor() actor: ActorContext, @Param('roleId') id: string, @Body() input: RoleStateDto) { return this.roles.setState(actor, id, input); }

  @Get('users/:userId/roles') @RequirePermissions('rbac.users.read') @ApiOperation({ operationId: 'getUserDirectRoles' })
  directRoles(@CurrentActor() actor: ActorContext, @Param('userId') id: string) { return this.roles.directRoles(actor.tenantId, id); }

  @Get('users')
  @RequirePermissions('rbac.users.read')
  @ApiOperation({ operationId: 'listWorkAccounts' })
  accounts(@CurrentActor() actor: ActorContext, @Query() query: AccountLookupQuery) { return this.roles.listAccounts(actor.tenantId, query); }

  @Get('permissions')
  @RequirePermissions('rbac.permissions.read')
  @ApiOperation({ operationId: 'listPermissionCatalog' })
  permissionCatalog() {
    return this.roles.permissionCatalog();
  }

  @Put('users/:userId/roles')
  @RequirePermissions('rbac.users.assign_roles')
  @ApiOperation({ operationId: 'assignUserRoles' })
  assign(@CurrentActor() actor: ActorContext, @Param('userId') userId: string, @Body() input: AssignRolesDto) {
    return this.roles.assign(actor, userId, input);
  }
}
