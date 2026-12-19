import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'time-afd-tests.js'));
const A=require(path.join(build,'attendance/afd.js'));

const cpf='52998224725', zone='America/Sao_Paulo';
const type3=(nsr,stamp,document=cpf)=>{const body=`${String(nsr).padStart(9,'0')}3${stamp}${document.padStart(12,'0')}`;return body+A.crc16Kermit(body);};
const header671=(serial)=>['000000000','1','1','12345678000195','',''].join('').padEnd(39,' ')+'Empresa'.padEnd(150,' ')+serial.padEnd(17,' ')+''.padEnd(96,' ');

test('CRC-16/KERMIT matches the MTE FAQ Q35 example', () => {
  assert.equal(A.crc16Kermit('123456789'), '2189');
  assert.match(A.crc16Kermit(''), /^[0-9A-F]{4}$/);
});

test('AFD signature line is the fixed 100-character marker (MTE FAQ Q28)', () => {
  assert.equal(A.AFD_SIGNATURE_LINE.length, 100);
  assert.equal(A.AFD_SIGNATURE_LINE.trimEnd(), 'ASSINATURA_DIGITAL_EM_ARQUIVO_P7S');
});

test('Portaria 671 dates carry their own offset; malformed calendars are rejected', () => {
  assert.equal(A.parseAfdDateTime('2026-12-01T08:00:00-0300').toISOString(), '2026-12-01T11:00:00.000Z');
  assert.equal(A.parseAfdDateTime('2026-02-30T08:00:00-0300'), null);
  assert.equal(A.parseAfdDateTime('2026-12-01T24:00:00-0300'), null);
  assert.equal(A.parseAfdDateTime('2026-12-01 08:00'), null);
});

test('our REP-P AFD reads back mark for mark (type 7, header and trailer skipped)', () => {
  const marks=[1,2,3].map(n=>({nsr:n,markedAt:new Date(Date.UTC(2026,11,1,10+n)),recordedAt:new Date(Date.UTC(2026,11,1,10+n,0,5)),cpf,source:'MOBILE',online:true}));
  const text=A.buildRepPAfd({employerDocument:'12345678000195',employerName:'Empresa',inpiRegistration:'BR 51 2026 000123-4',zone,from:'2026-12-01',to:'2026-12-31',generatedAt:new Date(Date.UTC(2026,11,2)),marks});
  const read=A.parseAfd(text,zone);
  assert.deepEqual(read.errors,[]);
  assert.deepEqual(read.marks.map(m=>[m.nsr,m.markedAt.toISOString(),m.document,m.format]),marks.map(m=>[m.nsr,m.markedAt.toISOString(),cpf,'671']));
  assert.deepEqual([read.firstNsr,read.lastNsr,read.records],[1,3,3]);
  assert.equal(read.header.format,'671');
  assert.equal(read.header.serialNumber,'5120260001234');
  assert.equal(read.header.employerDocument,'12345678000195');
});

test('REP-C type 3 (671): marks, header serial and CNPJ; CRC mismatch only warns', () => {
  const good=type3(10,'2026-12-01T08:00:00-0300'), bad=type3(11,'2026-12-01T17:00:00-0300').slice(0,46)+'0000';
  const read=A.parseAfd([header671('SN-ABC-1'),good,bad,'999999999'.padEnd(64,'0'),A.AFD_SIGNATURE_LINE].join('\r\n'),zone);
  assert.deepEqual(read.header,{format:'671',employerDocument:'12345678000195',serialNumber:'SN-ABC-1'});
  assert.deepEqual(read.marks.map(m=>[m.nsr,m.markedAt.toISOString()]),[[10,'2026-12-01T11:00:00.000Z'],[11,'2026-12-01T20:00:00.000Z']]);
  assert.deepEqual(read.errors,[]);
  assert.deepEqual(read.warnings,[{line:3,code:'CRC_MISMATCH'}]);
  assert.notEqual(read.marks[0].hash,read.marks[1].hash);
});

test('Portaria 1510 type 3 uses local device time and PIS', () => {
  const pis='12345678919';
  const read=A.parseAfd('000000102'+'3'+'01122026'+'0800'+pis.padStart(12,'0'),zone);
  assert.deepEqual(read.errors,[]);
  assert.equal(read.marks[0].format,'1510');
  assert.equal(read.marks[0].document,pis);
  assert.equal(read.marks[0].markedAt.toISOString(),'2026-12-01T11:00:00.000Z');
});

test('NSR is one sequence over every record type: gaps, disorder, bad lines are reported', () => {
  const employer='000000002'+'2'+'x'.repeat(20);
  const lines=[type3(1,'2026-12-01T08:00:00-0300'),employer,type3(5,'2026-12-01T09:00:00-0300'),type3(4,'2026-12-01T10:00:00-0300'),'00000000X3abc','0000000068abc',type3(6,'2026-12-01T25:00:00-0300'),'0000000073short'];
  const read=A.parseAfd(lines.join('\n'),zone);
  assert.deepEqual(read.errors.map(e=>[e.line,e.code]),[[3,'NSR_GAP'],[4,'NSR_ORDER'],[5,'BAD_NSR'],[6,'UNKNOWN_TYPE'],[7,'BAD_DATE'],[8,'BAD_LENGTH']]);
  assert.deepEqual(read.marks.map(m=>m.nsr),[1,5,4]);
  assert.deepEqual([read.firstNsr,read.lastNsr],[1,7]);
});
