import test from 'node:test';
import assert from 'node:assert/strict';
import {organizationRoutes,workspaceRoutes,sidebarSelection,routeMetadata} from '../components/layout/navigation.ts';
import {catalogs} from '../../../packages/i18n/src/catalogs.ts';
test('organization submenus have seven stable distinct deep links',()=>{
 assert.deepEqual(organizationRoutes.map(r=>r.path),['/org/overview','/org/panorama','/org/departments','/org/positions','/org/settings','/org/standards','/org/planning']);
 for(const route of organizationRoutes){assert.deepEqual(sidebarSelection(route.path),{selectedKeys:[route.path],openKeys:['organization']});assert.equal(routeMetadata(route.path).titleKey,route.titleKey);assert.match(route.titleKey,/^nav\.org_/);}
});
test('nonorganization routes do not open organization and unknown paths do not select a menu',()=>{
 assert.deepEqual(sidebarSelection('/hc'),{selectedKeys:['/hc'],openKeys:[]});
 assert.deepEqual(sidebarSelection('/unknown'),{selectedKeys:[],openKeys:[]});
});
test('every menu title is a translation key present in both UI languages',()=>{
 for(const route of [...organizationRoutes,...workspaceRoutes])for(const locale of ['pt-BR','zh-CN'])assert.ok(catalogs[locale][route.titleKey],` misses `);
});
