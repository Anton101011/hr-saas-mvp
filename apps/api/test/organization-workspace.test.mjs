import test from 'node:test';
import assert from 'node:assert/strict';
import { organizationSummary, allowedOrganizationIds } from '../src/platform/organization-policy.ts';
const units = [{ id: 'bu', parentId: null }, { id: 'a', parentId: 'bu' }, { id: 'b', parentId: 'a' }];
test('department headcount counts active, suspended and pending-exit once, excluding prehire and separated', () => {
  const employees = ['ACTIVE','SUSPENDED','PENDING_EXIT','PRE_ONBOARDING','SEPARATED','CANCELLED'].map((status,i)=>({id:String(i),orgUnitId:'a',status}));
  employees.push(employees[0], {id:'child',orgUnitId:'b',status:'ACTIVE'});
  const counts = organizationSummary(units, employees);
  assert.deepEqual(counts.get('a'), {directCount:3,subtreeCount:4});
  assert.deepEqual(counts.get('bu'), {directCount:0,subtreeCount:4});
});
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
