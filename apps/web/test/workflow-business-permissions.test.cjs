const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Module, createRequire } = require('node:module');
const ts = createRequire(path.resolve(__dirname, '../package.json'))('typescript');

function load(relative) {
  const filename = path.resolve(__dirname, relative), mod = new Module(filename);
  mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: 1, target: 9 } }).outputText, filename);
  return mod.exports;
}

test('workflow role choices follow the selected business permission', () => {
  const { workflowApproverPermission, workflowApproverRoles } = load('../components/workflow-business-permissions.ts');
  const roles = [
    { name: 'HR', permissionCodes: ['leave.approve', 'employees.transfer'] },
    { name: 'Finance', permissionCodes: ['payroll.salary_change'] },
    { name: 'Attendance', permissionCodes: ['attendance.approve_correction'] },
  ];
  assert.equal(workflowApproverPermission('LEAVE_REQUEST'), 'leave.approve');
  assert.deepEqual(workflowApproverRoles(roles, 'LEAVE_REQUEST').map(role => role.name), ['HR']);
  assert.deepEqual(workflowApproverRoles(roles, 'SALARY_CHANGE').map(role => role.name), ['Finance']);
  assert.deepEqual(workflowApproverRoles(roles, 'EMPLOYEE_TRANSFER').map(role => role.name), ['HR']);
});
