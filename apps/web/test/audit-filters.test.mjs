import test from 'node:test';
import assert from 'node:assert/strict';
import {auditFilters} from '../components/audit-filters.ts';
test('audit filters forward only declared metadata and escape query values',()=>{
 const q=new URLSearchParams(auditFilters({action:' workflow.task.approved ',resourceType:'employee',resourceId:'r',actorUserId:'u',summary:'SECRET',tenantId:'other'}));
 assert.deepEqual(Object.fromEntries(q),{actorUserId:'u',resourceType:'employee',resourceId:'r',action:'workflow.task.approved'});
});
test('date inputs convert device local time to explicit offset-independent instants',()=>{
 const previous=process.env.TZ;try{process.env.TZ='America/Sao_Paulo';const q=new URLSearchParams(auditFilters({from:'2026-11-18T09:30',to:'2026-11-18T10:30'}));assert.equal(q.get('from'),'2026-11-18T12:30:00.000Z');assert.equal(q.get('to'),'2026-11-18T13:30:00.000Z');}finally{if(previous===undefined)delete process.env.TZ;else process.env.TZ=previous;}
});
test('invalid or reversed dates never reach the API',()=>{
 for(const data of[{from:'invalid'},{from:'2026-02-30T09:00'},{from:'2026-11-18T10:00',to:'2026-11-18T09:00'}])assert.throws(()=>auditFilters(data));
});
test('empty filters do not introduce undefined or identity overrides',()=>{assert.equal(auditFilters({from:'',to:'',action:'  '}),'');});
test('audit filter errors follow the Portuguese UI',()=>{
 assert.throws(()=>auditFilters({from:'2026-11-01'},'pt-BR'),/data e hora locais completas/);
 assert.throws(()=>auditFilters({from:'2026-11-02T10:00',to:'2026-11-01T10:00'},'pt-BR'),/O fim deve ser posterior ao início/);
});
