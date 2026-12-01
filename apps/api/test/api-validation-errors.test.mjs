import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'validation-errors.test.js'));
const { fieldErrorsFromValidation } = require(path.join(build, 'platform/validation-errors.js'));

test('validation failures return stable nested field paths and rule names only', () => {
  const fields = fieldErrorsFromValidation([
    { property: 'email', constraints: { isEmail: 'email is invalid', maxLength: 'too long' } },
    { property: 'profile', children: [{ property: 'phone', constraints: { isPhoneNumber: 'invalid phone' } }] },
  ]);
  assert.deepEqual(fields, [
    { field: 'email', rules: ['isEmail', 'maxLength'] },
    { field: 'profile.phone', rules: ['isPhoneNumber'] },
  ]);
  assert.doesNotMatch(JSON.stringify(fields), /invalid|too long/i);
});
