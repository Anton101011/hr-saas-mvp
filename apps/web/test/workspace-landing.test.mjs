import test from 'node:test';
import assert from 'node:assert/strict';
import * as navigation from '../components/layout/navigation.ts';
test('employees with only inbox permission land in a permitted employee page', () => {
  assert.equal(navigation.defaultWorkspacePath(p => p === 'notifications.read_self'), '/notifications');
});
test('organization admins retain organization landing and accounts without grants get no arbitrary target', () => {
  assert.equal(navigation.defaultWorkspacePath(p => p === 'organization.read'), '/org/overview');
  assert.equal(navigation.defaultWorkspacePath(() => false), null);
});

test('people and recruiting menus follow their own permissions',()=>{
 assert.equal(navigation.routeMetadata('/people')?.titleKey,'nav.people');
 assert.equal(navigation.routeMetadata('/recruiting')?.titleKey,'nav.recruiting');
 assert.equal(navigation.defaultWorkspacePath(p=>p==='employees.read'),'/people');
 assert.equal(navigation.defaultWorkspacePath(p=>p==='recruiting.read'),'/recruiting');
});
test('recruiting menu uses the local create update and offer permission nodes',()=>{
 const route=navigation.workspaceRoutes.find(route=>route.path==='/recruiting');
 assert.deepEqual(route.permissions,['recruiting.read','recruiting.create','recruiting.update','recruiting.offer']);
 assert.equal(navigation.defaultWorkspacePath(p=>p==='recruiting.create'),'/recruiting');
});
