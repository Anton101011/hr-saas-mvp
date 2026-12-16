import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'time-kiosk-tests.js'));
const K=require(path.join(build,'attendance/time-kiosk.service.js'));

test('weak kiosk PINs: repeated digits and straight runs are refused', () => {
  for (const pin of ['000000', '111111', '123456', '234567', '987654', '890123', '210987']) assert.equal(K.weakPin(pin), true, pin);
  for (const pin of ['135790', '120934', '582941', '112233', '000001']) assert.equal(K.weakPin(pin), false, pin);
});

test('PIN hashing: salted scrypt, verifies only the right PIN, never stores the PIN', async () => {
  const first = await K.hashPin('582941'), second = await K.hashPin('582941');
  assert.match(first, /^scrypt\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
  assert.notEqual(first, second, 'a fresh salt per hash');
  assert.equal(first.includes('582941'), false);
  assert.equal(await K.verifyPin('582941', first), true);
  assert.equal(await K.verifyPin('582942', first), false);
  assert.equal(await K.verifyPin('582941', null), false, 'no PIN set');
  assert.equal(await K.verifyPin('582941', 'plain$582941'), false, 'unknown scheme');
});

test('kiosk device token is stored as a SHA-256 digest', () => {
  const digest = K.hashKioskToken('kio_example');
  assert.match(digest, /^[0-9a-f]{64}$/);
  assert.equal(digest, K.hashKioskToken('kio_example'));
  assert.notEqual(digest, K.hashKioskToken('kio_example2'));
});
