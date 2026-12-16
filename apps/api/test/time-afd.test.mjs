import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'time-afd-tests.js'));
const S=require(path.join(build,'attendance/time-clock.service.js'));

test('CRC-16/KERMIT matches the MTE FAQ Q35 example', () => {
  assert.equal(S.crc16Kermit('123456789'), '2189');
  assert.match(S.crc16Kermit(''), /^[0-9A-F]{4}$/);
});

test('AFD signature line is the fixed 100-character marker (MTE FAQ Q28)', () => {
  assert.equal(S.AFD_SIGNATURE_LINE.length, 100);
  assert.equal(S.AFD_SIGNATURE_LINE.trimEnd(), 'ASSINATURA_DIGITAL_EM_ARQUIVO_P7S');
});
