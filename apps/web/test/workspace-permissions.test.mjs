import test from 'node:test';import assert from 'node:assert/strict';import{hasWorkspacePermission}from'../components/workspace-permissions.ts';
const context={permissionCodes:['organization.read','rbac.roles.update','hc.create'],grants:[{dataScope:'SELF',permissionCodes:['organization.read','rbac.roles.update','hc.create']},{dataScope:'TENANT',permissionCodes:['payroll.import']}]};
test('tenant-only organization/security UI cannot borrow another action tenant scope',()=>{assert.equal(hasWorkspacePermission(context,'organization.read'),false);assert.equal(hasWorkspacePermission(context,'rbac.roles.update'),false);});
test('scoped HC create stays available while revoked actions remain unavailable',()=>{assert.equal(hasWorkspacePermission(context,'hc.create'),true);assert.equal(hasWorkspacePermission({...context,permissionCodes:[]},'hc.create'),false);});
test('an exact tenant grant enables its organization menu and absent context denies',()=>{assert.equal(hasWorkspacePermission({...context,grants:[{dataScope:'TENANT',permissionCodes:['organization.read']}]},'organization.read'),true);assert.equal(hasWorkspacePermission(null,'hc.create'),false);});
test('organization change approval needs an exact tenant approval grant',()=>{
 const base={permissionCodes:['organization.changes.approve'],grants:[{dataScope:'SELF',permissionCodes:['organization.changes.approve']},{dataScope:'TENANT',permissionCodes:['organization.update']}]};
 assert.equal(hasWorkspacePermission(base,'organization.changes.approve'),false);
 assert.equal(hasWorkspacePermission({...base,grants:[{dataScope:'TENANT',permissionCodes:['organization.changes.approve']}]},'organization.changes.approve'),true);
 assert.equal(hasWorkspacePermission({...base,permissionCodes:[]},'organization.changes.approve'),false);
});
test('explicit organization scope enables organization menus and actions without enabling security or workflow configuration',()=>{
 const scoped={permissionCodes:['organization.read','organization.update','organization.changes.approve','workflows.templates.manage','rbac.roles.update'],grants:[{dataScope:'ORG_SUBTREE',orgUnitIds:['owned'],permissionCodes:['organization.read','organization.update','organization.changes.approve','workflows.templates.manage','rbac.roles.update']}]};
 for(const action of ['organization.read','organization.update','organization.changes.approve'])assert.equal(hasWorkspacePermission(scoped,action),true);
 for(const action of ['workflows.templates.manage','rbac.roles.update'])assert.equal(hasWorkspacePermission(scoped,action),false);
 assert.equal(hasWorkspacePermission({...scoped,grants:[{...scoped.grants[0],orgUnitIds:[]}]},'organization.read'),false);
});
