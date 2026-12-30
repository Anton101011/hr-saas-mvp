import test from 'node:test';
import assert from 'node:assert/strict';
import {blacklistFormInput} from '../components/blacklist-form.ts';
test('blacklist form preserves explicit evidence and sends only local business fields',()=>{
 assert.deepEqual(blacklistFormInput({fullName:' Example ',phone:' +1 (555) 123-4567 ',email:' HR@example.com ',reason:' Documented ',subjectType:'CANDIDATE',expiresOn:'2026-12-31',tenantId:'forged'}),{fullName:'Example',phone:'+1 (555) 123-4567',email:'HR@example.com',reason:'Documented',subjectType:'CANDIDATE',expiresOn:'2026-12-31'});
});
test('missing contact is rejected instead of silently relying on a name match',()=>{
 assert.throws(()=>blacklistFormInput({fullName:'Example',reason:'Documented',subjectType:'OTHER',phone:' ',email:''}),/联系/);
});
test('required reason and subject are validated before any submission',()=>{
 for(const change of [{reason:' '},{subjectType:'INFERRED'},{fullName:''}])assert.throws(()=>blacklistFormInput({fullName:'Example',reason:'Documented',subjectType:'OTHER',email:'a@example.com',...change}));
});
test('absent optional fields become null and calendar dates remain date-only',()=>{
 assert.deepEqual(blacklistFormInput({fullName:'Example',reason:'Documented',subjectType:'FORMER_EMPLOYEE',email:'a@example.com'}),{fullName:'Example',reason:'Documented',subjectType:'FORMER_EMPLOYEE',email:'a@example.com',phone:null,expiresOn:null});
 assert.throws(()=>blacklistFormInput({fullName:'Example',reason:'Documented',subjectType:'OTHER',email:'a@example.com',expiresOn:'2026-02-30'}),/日期/);
});
test('blacklist form errors follow the Portuguese UI',()=>{
 assert.throws(()=>blacklistFormInput({fullName:'',reason:'x',subjectType:'CANDIDATE',phone:'1'},'pt-BR'),/O nome deve ter de 1 a 120 caracteres/);
 assert.throws(()=>blacklistFormInput({fullName:'A',reason:'x',subjectType:'CANDIDATE'},'pt-BR'),/ao menos um contato/);
});
