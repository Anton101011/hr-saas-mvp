import test from 'node:test';
import assert from 'node:assert/strict';
const file=await import('../components/org-routes/department-model.ts');
test('metadata-only maintenance omits an unchanged cost center instead of requiring global configuration',()=>{
 assert.equal(typeof file.departmentCostCenterPatch,'function');
 assert.deepEqual(file.departmentCostCenterPatch('cc','cc'),{});
 assert.deepEqual(file.departmentCostCenterPatch(null,undefined),{});
 assert.deepEqual(file.departmentCostCenterPatch('cc',undefined),{costCenterId:null});
 assert.deepEqual(file.departmentCostCenterPatch(null,'new'),{costCenterId:'new'});
});
