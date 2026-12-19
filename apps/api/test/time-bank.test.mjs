import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire,Module} from 'node:module';
import {readFileSync} from 'node:fs';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'time-bank-tests.js'));
const compile=(name)=>{const filename=path.join(build,`attendance/${name}.js`),mod=new Module(filename);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));mod._compile(require('typescript').transpileModule(readFileSync(new URL(`../src/attendance/${name}.ts`,import.meta.url),'utf8'),{compilerOptions:{module:1,target:9}}).outputText,filename);require.cache[filename]=mod;mod.loaded=true;return mod.exports;};
compile('time-engine');
const B=compile('time-bank');
const rules={...B.DEFAULT_BANK_RULES};
const day=(workDate,over={})=>({workDate,dayType:'WORK',status:'NORMAL',overtimeMinutes:0,restDayWorkMinutes:0,lateMinutes:0,earlyLeaveMinutes:0,absenceMinutes:0,compensationMinutes:480,...over});

test('expiry follows art. 59: month end, 6 months, 12 months, clamped to month end', () => {
  assert.equal(B.bankExpiry('MONTHLY','2026-02-10'),'2026-02-28');
  assert.equal(B.bankExpiry('INDIVIDUAL_6M','2026-01-15'),'2026-07-14');
  assert.equal(B.bankExpiry('COLLECTIVE_12M','2026-03-01'),'2027-02-28');
  assert.equal(B.addMonths('2026-01-31',1),'2026-02-28');
  assert.equal(B.addMonths('2026-11-30',3),'2027-02-28');
  assert.throws(()=>B.bankExpiry('NONE','2026-01-01'));
  assert.equal(B.parseBankMode('bogus'),'NONE');
});

test('employees without a bank are paid every overtime minute', () => {
  const plan=B.planPeriodBank({mode:'NONE',rules,days:[day('2026-12-01',{overtimeMinutes:60}),day('2026-12-02',{restDayWorkMinutes:300,dayType:'DSR'}),day('2026-12-03',{lateMinutes:15})],maxBankableMinutes:120,prior:[],periodEnd:'2026-12-31'});
  assert.deepEqual([plan.payOvertimeMinutes,plan.payRestDayMinutes,plan.bankedMinutes,plan.entries.length,plan.uncoveredShortfallMinutes],[60,300,0,0,15]);
  const noDebit=B.planPeriodBank({mode:'MONTHLY',rules:{...rules,debitShortfall:false},days:[day('2026-12-01',{overtimeMinutes:60}),day('2026-12-02',{lateMinutes:20})],maxBankableMinutes:120,prior:[],periodEnd:'2026-12-15'});
  assert.deepEqual([noDebit.debitedMinutes,noDebit.uncoveredShortfallMinutes,noDebit.closingBalanceMinutes],[0,20,60]);
});

test('banked overtime offsets later lateness; uncovered shortfall stays for payroll', () => {
  const plan=B.planPeriodBank({mode:'INDIVIDUAL_6M',rules,days:[day('2026-12-01',{lateMinutes:30}),day('2026-12-02',{overtimeMinutes:90}),day('2026-12-03',{lateMinutes:20,earlyLeaveMinutes:10}),day('2026-12-04',{overtimeMinutes:30}),day('2026-12-05',{absenceMinutes:480,status:'ABSENT'})],maxBankableMinutes:120,prior:[],periodEnd:'2026-12-31'});
  assert.equal(plan.bankedMinutes,120);
  assert.equal(plan.payOvertimeMinutes,0);
  assert.equal(plan.debitedMinutes,120);
  // 12-01: 30 late with an empty bank; 12-05: 480 absent of which the remaining 90 is covered.
  assert.equal(plan.uncoveredShortfallMinutes,30+390);
  assert.equal(plan.closingBalanceMinutes,0);
  assert.deepEqual(plan.entries.map(e=>[e.kind,e.minutes]),[['CREDIT',90],['DEBIT',-30],['CREDIT',30],['DEBIT',-90]]);
});

test('the agreement alone decides: members bank up to the legal daily limit, the excess is always paid', () => {
  const plan=B.planPeriodBank({mode:'MONTHLY',rules,days:[day('2026-12-01',{overtimeMinutes:150}),day('2026-12-02',{overtimeMinutes:45})],maxBankableMinutes:120,prior:[],periodEnd:'2026-12-15',tier2AfterMinutes:120});
  assert.deepEqual([plan.bankedMinutes,plan.payOvertimeMinutes,plan.payOvertimeTier2Minutes],[165,30,30]);
  assert.deepEqual(plan.entries.map(e=>[e.workDate,e.kind,e.minutes]),[['2026-12-01','CREDIT',120],['2026-12-02','CREDIT',45]]);
  // A CCT credit ratio applies to the banked part only.
  const ratio=B.planPeriodBank({mode:'MONTHLY',rules:{...rules,creditPercent:150},days:[day('2026-12-01',{overtimeMinutes:150})],maxBankableMinutes:120,prior:[],periodEnd:'2026-12-15'});
  assert.deepEqual([ratio.bankedMinutes,ratio.payOvertimeMinutes],[180,30]);
});

test('credit ratio and negative allowance come from the agreement', () => {
  const plan=B.planPeriodBank({mode:'COLLECTIVE_12M',rules:{...rules,creditPercent:150,maxNegativeMinutes:120},days:[day('2026-12-01',{absenceMinutes:180,status:'ABSENT'}),day('2026-12-02',{overtimeMinutes:60})],maxBankableMinutes:120,prior:[],periodEnd:'2026-12-31'});
  assert.equal(plan.debitedMinutes,120);
  assert.equal(plan.uncoveredShortfallMinutes,60);
  assert.equal(plan.bankedMinutes,90);
  assert.equal(plan.closingBalanceMinutes,-30);
});

test('rest-day work is paid unless the agreement allows banking it', () => {
  const days=[day('2026-12-06',{dayType:'DSR',status:'IRREGULAR',restDayWorkMinutes:240})];
  const paid=B.planPeriodBank({mode:'MONTHLY',rules,days,maxBankableMinutes:120,prior:[],periodEnd:'2026-12-31'});
  assert.deepEqual([paid.payRestDayMinutes,paid.bankedMinutes],[240,0]);
  const banked=B.planPeriodBank({mode:'MONTHLY',rules:{...rules,includeRestDayWork:true},days,maxBankableMinutes:120,prior:[],periodEnd:'2026-12-31'});
  assert.deepEqual([banked.payRestDayMinutes,banked.bankedMinutes],[0,240]);
});

test('expired credits are paid out as overtime and cannot cover later debits', () => {
  const prior=[{workDate:'2026-06-10',kind:'CREDIT',minutes:120,expiresOn:'2026-12-09'},{workDate:'2026-11-20',kind:'CREDIT',minutes:30,expiresOn:'2027-05-19'}];
  const plan=B.planPeriodBank({mode:'INDIVIDUAL_6M',rules,days:[day('2026-12-05',{lateMinutes:20}),day('2026-12-15',{lateMinutes:60})],maxBankableMinutes:120,prior,periodEnd:'2026-12-31'});
  // 12-05 uses the oldest lot (100 left); it expires on 12-09 and is paid; 12-15 can use only the 30-minute lot.
  assert.equal(plan.expiredPayoutMinutes,100);
  assert.equal(plan.payOvertimeMinutes,100);
  assert.equal(plan.debitedMinutes,50);
  assert.equal(plan.uncoveredShortfallMinutes,30);
  assert.deepEqual(plan.entries.find(e=>e.kind==='PAYOUT'),{workDate:'2026-12-10',kind:'PAYOUT',minutes:-100,expiresOn:null});
  // Replaying prior + planned entries gives the same closing balance.
  assert.equal(B.balanceOf(B.replayLedger([...prior,...plan.entries])),plan.closingBalanceMinutes);
});

test('a lot expiring on the period end is paid in that period; compensation days off are debited', () => {
  const prior=[{workDate:'2026-12-01',kind:'CREDIT',minutes:600,expiresOn:'2026-12-31'}];
  const plan=B.planPeriodBank({mode:'MONTHLY',rules,days:[day('2026-12-20',{dayType:'COMPENSATION',status:'REST'})],maxBankableMinutes:120,prior,periodEnd:'2026-12-31'});
  assert.equal(plan.debitedMinutes,480);
  assert.equal(plan.expiredPayoutMinutes,120);
  assert.equal(plan.closingBalanceMinutes,0);
});

test('a negative balance is repaid by the next credit', () => {
  const state=B.replayLedger([{workDate:'2026-12-01',kind:'DEBIT',minutes:-60,expiresOn:null},{workDate:'2026-12-02',kind:'CREDIT',minutes:90,expiresOn:'2027-06-01'}]);
  assert.equal(state.deficit,0);
  assert.deepEqual(state.lots,[{earnedOn:'2026-12-02',expiresOn:'2027-06-01',remaining:30}]);
});
