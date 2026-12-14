import test from 'node:test';
import assert from 'node:assert/strict';
import { allowedOrganizationIds } from '../src/platform/organization-policy.ts';
const units = [{ id: 'bu', parentId: null }, { id: 'a', parentId: 'bu' }, { id: 'b', parentId: 'a' }];
test('HC action scope cannot borrow unrelated tenant-wide role; subtree includes descendants',()=>{
  const actor = {orgUnitId:'a',roles:[{permissionCodes:['hc.create'],dataScope:'ORG_SUBTREE',orgUnitIds:['a']},{permissionCodes:['payroll.read'],dataScope:'TENANT',orgUnitIds:[]}]};
  assert.deepEqual([...allowedOrganizationIds(actor,'hc.create',units)].sort(),['a','b']);
  assert.equal(allowedOrganizationIds(actor,'hc.submit',units).size,0);
});
test('SELF may request only own organization; selected organizations do not expand to descendants',()=>{
  const actor={orgUnitId:'a',roles:[{permissionCodes:['hc.create'],dataScope:'SELF',orgUnitIds:[]},{permissionCodes:['hc.read'],dataScope:'SELECTED_ORGS',orgUnitIds:['bu']}]};
  assert.deepEqual([...allowedOrganizationIds(actor,'hc.create',units)],['a']);
  assert.deepEqual([...allowedOrganizationIds(actor,'hc.read',units)],['bu']);
});
