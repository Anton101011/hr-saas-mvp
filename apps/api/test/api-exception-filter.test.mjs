import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const build = process.env.HR_API_BUILD || path.resolve(import.meta.dirname, '../dist');
const require = createRequire(path.join(build, 'exception-filter.test.js'));
require('reflect-metadata');
const { ApiExceptionFilter } = require(path.join(build, 'platform/api-exception.filter.js'));
const { BadRequestException, ConflictException, ForbiddenException, InternalServerErrorException, UnauthorizedException } = require('@nestjs/common');

function responseFor(error) {
  let body;
  let status;
  const host = { switchToHttp: () => ({ getRequest: () => ({ requestId: 'request-id' }), getResponse: () => ({ status: value => { status = value; return { json: value => { body = value; } }; } }) }) };
  new ApiExceptionFilter().catch(error, host);
  return { status, body };
}

test('API errors expose stable codes independent of their message language', () => {
  assert.deepEqual(responseFor(new BadRequestException('用户输入错误')).body, { statusCode: 400, code: 'VALIDATION_ERROR', message: '用户输入错误', requestId: 'request-id' });
  assert.equal(responseFor(new UnauthorizedException('expired')).body.code, 'UNAUTHENTICATED');
  assert.equal(responseFor(new ForbiddenException()).body.code, 'FORBIDDEN');
  assert.equal(responseFor(new ConflictException()).body.code, 'CONFLICT');
});

test('unexpected server errors do not expose internal details', () => {
  for (const error of [new Error('database password and SQL details'), new InternalServerErrorException('database password and SQL details')]) {
    const result = responseFor(error);
    assert.equal(result.status, 500);
    assert.equal(result.body.code, 'INTERNAL_ERROR');
    assert.equal(result.body.message, 'Internal server error');
  }
});

test('validation field paths pass through the API error envelope', () => {
  const result = responseFor(new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Request validation failed', fieldErrors: [{ field: 'email', rules: ['isEmail'] }] }));
  assert.equal(result.body.code, 'VALIDATION_ERROR');
  assert.deepEqual(result.body.fieldErrors, [{ field: 'email', rules: ['isEmail'] }]);
});
