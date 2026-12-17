import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'payroll-br-tests.js'));
const P=require(path.join(build,'payroll/br/payroll-br.js'));
const T=P.BR_DEFAULT_TABLES[0].tables;
const base=(over={})=>({period:{start:'2026-03-01',end:'2026-03-31'},salary:{type:'MONTHLY',amount:300000,monthlyHours:220},hireDate:'2020-01-10',calendar:{businessDays:25,restDays:6},attendance:null,premiums:{overtime:50,overtimeTier2:100,restDay:100,night:20},profile:{irrfDependents:0,salarioFamiliaChildren:0,transportVoucher:false,transportVoucherCost:null,alimonyPercent:0},tables:T,...over});
const zero={workedMinutes:0,overtimeMinutes:0,restDayWorkMinutes:0,nightReducedMinutes:0,payOvertimeMinutes:0,payOvertimeTier2Minutes:0,payRestDayMinutes:0,unpaidShortfallMinutes:0,dsrLossWeeks:0};
const line=(r,code)=>r.lines.find(l=>l.code===code)?.amount;

test('INSS 2026 is progressive by slice and stops at the R$ 8.475,55 ceiling', () => {
  assert.equal(P.inssContribution(162100,T.inss),12158);
  assert.equal(P.inssContribution(300000,T.inss),24860);
  assert.equal(P.inssContribution(600000,T.inss),64151);
  assert.equal(P.inssContribution(847555,T.inss),98809,'published maximum R$ 988,09');
  assert.equal(P.inssContribution(2000000,T.inss),98809);
});

test('IRRF 2026: simplified vs legal deduction, table tax, Lei 15.270 reduction on gross taxable income', () => {
  const low=P.irrfTax({grossTaxable:300000,inss:24860,dependents:0},T);
  assert.equal(low.deduction,'SIMPLIFIED'); assert.equal(low.tax,0);
  const five=P.irrfTax({grossTaxable:500000,inss:51830,dependents:0},T);
  assert.ok(five.tableTax>0); assert.equal(five.tax,0,'fully exempt up to R$ 5.000');
  const six=P.irrfTax({grossTaxable:600000,inss:64151,dependents:0},T);
  assert.equal(six.deduction,'LEGAL'); assert.equal(six.base,535849); assert.equal(six.tableTax,56485); assert.equal(six.reduction,17975); assert.equal(six.tax,38510);
  const deps=P.irrfTax({grossTaxable:600000,inss:64151,dependents:2},T);
  assert.equal(deps.base,497931); assert.equal(deps.tax,46058-17975);
  const high=P.irrfTax({grossTaxable:1000000,inss:98809,dependents:0},T);
  assert.equal(high.reduction,0,'no reduction above R$ 7.350');
});

test('monthly salary without variable pay: INSS, no IRRF, FGTS informative', () => {
  const r=P.calculateBrPayslip(base({attendance:zero}));
  assert.equal(line(r,'SALARIO'),300000); assert.equal(r.inss,24860); assert.equal(r.irrf,0); assert.equal(r.fgts,24000);
  assert.equal(r.gross,300000); assert.equal(r.net,275140);
  assert.equal(r.lines.find(l=>l.code==='FGTS').kind,'INFO','FGTS is not deducted from the employee');
});

test('overtime at the CCT premium plus its DSR reflection, all in the INSS/IRRF/FGTS base', () => {
  const r=P.calculateBrPayslip(base({salary:{type:'MONTHLY',amount:400000,monthlyHours:220},calendar:{businessDays:25,restDays:5},attendance:{...zero,payOvertimeMinutes:600,overtimeMinutes:600}}));
  assert.equal(line(r,'HORA_EXTRA'),27273); assert.equal(line(r,'DSR_VARIAVEIS'),5455);
  assert.equal(r.gross,432728); assert.equal(r.inss,40787); assert.equal(r.irrf,0); assert.equal(r.fgts,34618); assert.equal(r.net,391941);
});

test('tier-2 overtime, rest-day work and night premium each use their own premium', () => {
  const r=P.calculateBrPayslip(base({salary:{type:'MONTHLY',amount:220000,monthlyHours:220},attendance:{...zero,payOvertimeMinutes:180,payOvertimeTier2Minutes:60,payRestDayMinutes:120,nightReducedMinutes:300}}));
  assert.equal(line(r,'HORA_EXTRA'),3000,'2h x R$10 x 1.5');
  assert.equal(line(r,'HORA_EXTRA_FAIXA2'),2000,'1h x R$10 x 2');
  assert.equal(line(r,'HORA_EXTRA_DSR_FERIADO'),4000,'2h x R$10 x 2');
  assert.equal(line(r,'ADICIONAL_NOTURNO'),1000,'5h x R$10 x 20%');
  assert.equal(line(r,'DSR_VARIAVEIS'),Math.round(10000*6/25));
});

test('absences and lost DSR reduce pay and the contribution base', () => {
  const r=P.calculateBrPayslip(base({attendance:{...zero,unpaidShortfallMinutes:480,dsrLossWeeks:1}}));
  assert.equal(line(r,'FALTAS_ATRASOS'),10909); assert.equal(line(r,'DSR_PERDIDO'),10000);
  assert.equal(r.inssBase,279091); assert.equal(r.inss,22687);
});

test('admission in the month prorates by commercial days; missing attendance is flagged', () => {
  const r=P.calculateBrPayslip(base({hireDate:'2026-03-16'}));
  assert.equal(line(r,'SALARIO'),150000); assert.equal(r.lines[0].reference,'15d');
  assert.deepEqual(r.warnings.sort(),['NO_ATTENDANCE','PRORATED_ADMISSION']);
  const feb=P.calculateBrPayslip(base({period:{start:'2026-02-01',end:'2026-02-28'},hireDate:'2026-02-15'}));
  assert.equal(feb.lines[0].reference,'16d');
});

test('transport voucher share is 6% of base salary capped at its cost; salário-família below the income limit', () => {
  assert.equal(line(P.calculateBrPayslip(base({profile:{...base().profile,transportVoucher:true}})),'VALE_TRANSPORTE'),18000);
  assert.equal(line(P.calculateBrPayslip(base({profile:{...base().profile,transportVoucher:true,transportVoucherCost:12000}})),'VALE_TRANSPORTE'),12000);
  const fam=P.calculateBrPayslip(base({salary:{type:'MONTHLY',amount:180000,monthlyHours:220},profile:{...base().profile,salarioFamiliaChildren:2}}));
  assert.equal(line(fam,'SALARIO_FAMILIA'),13508);
  assert.equal(fam.inssBase,180000,'salário-família is not remuneration');
  assert.equal(line(P.calculateBrPayslip(base({profile:{...base().profile,salarioFamiliaChildren:2}})),'SALARIO_FAMILIA'),undefined);
});

test('hourly workers are paid ordinary hours plus DSR; minimum wage is checked for monthly salaries', () => {
  const r=P.calculateBrPayslip(base({salary:{type:'HOURLY',amount:1000,monthlyHours:220},attendance:{...zero,workedMinutes:10200,overtimeMinutes:600}}));
  assert.equal(line(r,'SALARIO'),160000); assert.equal(line(r,'DSR_HORISTA'),Math.round(160000*6/25));
  assert.ok(P.calculateBrPayslip(base({salary:{type:'MONTHLY',amount:150000,monthlyHours:220}})).warnings.includes('BELOW_MINIMUM_WAGE'));
});

test('tables: validation rejects broken overrides; tenant override wins from its date', () => {
  assert.throws(()=>P.normalizeTables({...T,inss:[{upTo:300000,rate:9},{upTo:200000,rate:12}]}),/inss\[1\]/);
  assert.throws(()=>P.normalizeTables({...T,irrf:[{upTo:242880,rate:0,deduct:0},{upTo:300000,rate:7.5,deduct:1}]}),/irrf\[1\]/,'last IRRF bracket must be open-ended');
  assert.throws(()=>P.normalizeTables({...T,transportVoucherPercent:8}),/transportVoucherPercent/);
  assert.equal(P.tablesFor('2025-12-31',[]),null);
  assert.equal(P.tablesFor('2026-06-30',[]).source,'DEFAULT');
  const custom={...T,fgtsPercent:2};
  assert.equal(P.tablesFor('2026-06-30',[{effectiveFrom:'2026-06-01',tables:custom}]).tables.fgtsPercent,2);
  assert.equal(P.tablesFor('2026-05-31',[{effectiveFrom:'2026-06-01',tables:custom}]).source,'DEFAULT');
  assert.deepEqual(P.monthCalendar('2026-03-01','2026-03-31',new Set()),{businessDays:26,restDays:5});
  assert.deepEqual(P.monthCalendar('2026-04-01','2026-04-30',new Set(['2026-04-03','2026-04-21'])),{businessDays:24,restDays:6});
});

test('an approved salary change becomes the salary from its effective date, keeping the pay type', async () => {
  const S=require(path.join(build,'payroll/br/salary-apply.js'));
  const writes=[];
  const effectiveOn=new Date('2026-12-01T00:00:00Z');
  const tx={
    salaryChange:{findFirst:async q=>{assert.deepEqual(q.where,{tenantId:'t',id:'sc'});return{id:'sc',employeeId:'e',newAmount:'4200.00',currency:'BRL',effectiveOn};}},
    employeeCompensation:{findFirst:async()=>({salaryType:'HOURLY',monthlyHours:180}),upsert:async q=>{writes.push(q);return q.create;}},
  };
  await S.applyApprovedSalaryChange(tx,'t','approver','sc');
  assert.equal(writes.length,1);
  const w=writes[0];
  assert.deepEqual(w.where,{tenantId_employeeId_effectiveFrom:{tenantId:'t',employeeId:'e',effectiveFrom:effectiveOn}});
  assert.equal(w.create.amount,'4200.00'); assert.equal(w.create.salaryType,'HOURLY'); assert.equal(w.create.monthlyHours,180);
  assert.equal(w.create.salaryChangeId,'sc'); assert.equal(w.create.createdByUserId,'approver');
  assert.equal(w.update.amount,'4200.00');
  const none=[];
  await S.applyApprovedSalaryChange({salaryChange:{findFirst:async()=>null},employeeCompensation:{upsert:async q=>none.push(q)}},'t','a','x');
  assert.equal(none.length,0,'unknown change is ignored');
});
const t13=(over={})=>({installment:'SECOND',year:2026,hireDate:'2020-01-10',salary:{type:'MONTHLY',amount:600000,monthlyHours:220},variableAverage:0,firstInstallmentPaid:0,profile:{irrfDependents:0,alimonyPercent:0},tables:T,...over});

test('13th salary avos: a month counts with at least 15 days employed', () => {
  assert.equal(P.thirteenthAvos(2026,12,null),12);
  assert.equal(P.thirteenthAvos(2026,12,'2025-03-01'),12);
  assert.equal(P.thirteenthAvos(2026,12,'2026-07-17'),6,'17-31 July is 15 days');
  assert.equal(P.thirteenthAvos(2026,12,'2026-07-18'),5,'14 days does not count');
  assert.equal(P.thirteenthAvos(2026,11,'2026-07-01'),5);
  assert.equal(P.thirteenthAvos(2026,12,'2027-01-01'),0);
});

test('13th 1st installment: half of the year amount, no INSS/IRRF, FGTS due', () => {
  const r=P.calculateBrThirteenth(t13({installment:'FIRST'}));
  assert.equal(r.avos,12); assert.equal(r.full,600000);
  assert.equal(line(r,'DECIMO_TERCEIRO_ADIANTAMENTO'),300000);
  assert.equal(r.inss,0); assert.equal(r.irrf,0); assert.equal(r.net,300000); assert.equal(r.fgts,24000);
});

test('13th 2nd installment: INSS on the whole 13th, exclusive IRRF with Lei 15.270 reduction, advance deducted', () => {
  const r=P.calculateBrThirteenth(t13({firstInstallmentPaid:300000}));
  assert.equal(line(r,'DECIMO_TERCEIRO'),600000);
  assert.equal(line(r,'DECIMO_TERCEIRO_ADIANTAMENTO_DESCONTO'),300000);
  assert.equal(line(r,'INSS_13'),64151);
  assert.equal(r.irrfBase,535849); assert.equal(line(r,'IRRF_13'),38510,'public example: R$ 6.000 13th -> IRRF R$ 385,10');
  assert.equal(line(r,'IRRF_REDUCAO_LEI_15270'),17975);
  assert.equal(r.net,600000-300000-64151-38510); assert.equal(r.fgts,24000,'FGTS on the balance only');
  assert.deepEqual(r.warnings,[]);
});

test('13th for a mid-year hire with variable-pay average; IRRF on the 13th ignores the simplified discount', () => {
  const first=P.calculateBrThirteenth(t13({installment:'FIRST',hireDate:'2026-07-17',salary:{type:'MONTHLY',amount:300000,monthlyHours:220},variableAverage:30000}));
  assert.equal(first.avos,6); assert.equal(first.net,75000+7500);
  const second=P.calculateBrThirteenth(t13({hireDate:'2026-07-17',salary:{type:'MONTHLY',amount:300000,monthlyHours:220},variableAverage:30000,firstInstallmentPaid:first.net}));
  assert.equal(second.full,165000); assert.equal(line(second,'DECIMO_TERCEIRO_MEDIAS'),15000);
  assert.equal(second.inss,12419); assert.equal(second.irrf,0); assert.equal(second.net,165000-82500-12419);
  const ir=P.irrfTax({grossTaxable:300000,inss:24860,dependents:0,allowSimplified:false},T);
  assert.equal(ir.deduction,'LEGAL'); assert.equal(ir.base,275140); assert.equal(ir.tableTax,2420); assert.equal(ir.tax,0);
  const none=P.calculateBrThirteenth(t13());
  assert.ok(none.warnings.includes('NO_FIRST_INSTALLMENT')); assert.equal(none.net,600000-64151-38510);
});
const vac=(over={})=>({startDate:'2026-03-02',days:30,abonoDays:0,doubleDays:0,salary:{type:'MONTHLY',amount:300000,monthlyHours:220},variableAverage:0,profile:{irrfDependents:0,alimonyPercent:0},tables:T,...over});

test('vacation entitlement by unjustified absences (CLT art. 130) and acquisition periods with leap-day admission', () => {
  assert.deepEqual([0,5,6,14,15,23,24,32,33].map(P.vacationEntitlement),[30,30,24,24,18,18,12,12,0]);
  const periods=P.acquisitionPeriods('2024-02-29','2026-12-17');
  assert.deepEqual(periods.map(p=>[p.start,p.end,p.concessionEnd,p.complete]),[['2024-02-29','2025-02-27','2026-02-27',true],['2025-02-28','2026-02-27','2027-02-27',true],['2026-02-28','2027-02-27','2028-02-28',false]]);
  assert.deepEqual(P.vacationMonths('2026-06-15',20),[{period:'2026-06',days:16,coversMonth:false},{period:'2026-07',days:4,coversMonth:false}]);
  assert.equal(P.vacationMonths('2026-02-01',28)[0].coversMonth,true);
});

test('vacation receipt: 30 days + 1/3, INSS on the competence, IRRF exempt up to R$ 5.000, paid two days before', () => {
  const r=P.calculateBrVacation(vac());
  assert.equal(line(r,'FERIAS'),300000); assert.equal(line(r,'FERIAS_TERCO'),100000);
  assert.equal(r.inss,36860); assert.equal(r.irrf,0); assert.equal(r.net,363140); assert.equal(r.fgts,32000);
  assert.equal(r.paymentDate,'2026-02-28'); assert.equal(r.endDate,'2026-03-31'); assert.equal(r.returnDate,'2026-04-01');
});

test('vacation across two months with abono pecuniário: INSS split by competence, abono free of INSS/IRRF/FGTS', () => {
  const r=P.calculateBrVacation(vac({startDate:'2026-06-15',days:20,abonoDays:10,salary:{type:'MONTHLY',amount:600000,monthlyHours:220}}));
  assert.equal(line(r,'FERIAS'),400000); assert.equal(line(r,'FERIAS_TERCO'),133333); assert.equal(line(r,'ABONO_PECUNIARIO'),200000); assert.equal(line(r,'ABONO_PECUNIARIO_TERCO'),66667);
  assert.deepEqual(r.competences,[{period:'2026-06',days:16,remuneration:426666,inss:40060},{period:'2026-07',days:4,remuneration:106667,inss:8000}]);
  assert.equal(r.inss,48060); assert.equal(r.irrfBase,472613); assert.equal(r.irrf,39096-26851);
  assert.equal(r.gross,800000); assert.equal(r.net,800000-48060-12245); assert.equal(r.fgts,42667,'FGTS on vacation pay and third only');
  assert.ok(r.warnings.includes('VACATION_SPANS_MONTHS'));
  const late=P.calculateBrVacation(vac({doubleDays:10}));
  assert.equal(line(late,'FERIAS_DOBRO'),133333); assert.equal(late.inss,36860,'the double carries no INSS');
});

test('monthly payroll in a vacation month pays only the worked days and combines INSS with the vacation share', () => {
  const r=P.calculateBrPayslip(base({salary:{type:'MONTHLY',amount:600000,monthlyHours:220},attendance:zero,period:{start:'2026-06-01',end:'2026-06-30'},vacation:{days:16,coversMonth:false,remuneration:426666,inss:40060}}));
  assert.equal(line(r,'SALARIO'),280000); assert.equal(r.inss,79085-40060);
  assert.equal(line(r,'FERIAS_NO_MES'),426666); assert.ok(r.warnings.includes('ON_VACATION'));
  const whole=P.calculateBrPayslip(base({attendance:zero,period:{start:'2026-02-01',end:'2026-02-28'},vacation:{days:28,coversMonth:true,remuneration:400000,inss:36860}}));
  assert.equal(line(whole,'SALARIO'),undefined,'a month entirely on vacation pays no salary'); assert.equal(whole.inss,0);
});
const term=(over={})=>({type:'SEM_JUSTA_CAUSA',notice:'INDEMNIFIED',hireDate:'2022-03-01',lastDay:'2026-06-15',salary:{type:'MONTHLY',amount:300000,monthlyHours:220},variableAverage:0,vestedVacations:[{start:'2025-03-01',days:30,double:false}],currentPeriod:{start:'2026-03-01',absences:0},thirteenth:[{year:2026,settled:false,advancePaid:0}],fgtsBalance:1000000,profile:{irrfDependents:0,alimonyPercent:0},tables:T,...over});

test('termination: notice of 30 + 3 days per complete year (Lei 12.506), capped at 90; worked notice indemnifies only the extra days', () => {
  assert.equal(P.noticeDays('2022-03-01','2026-06-15'),42);
  assert.equal(P.noticeDays('2025-03-10','2026-03-08'),30,'one day short of a year');
  assert.equal(P.noticeDays('2025-03-10','2026-03-09'),33,'the last day completes the year');
  assert.equal(P.noticeDays('2000-01-01','2026-06-15'),90);
  assert.deepEqual(P.terminationDates('SEM_JUSTA_CAUSA','WORKED','2016-01-01','2026-06-30'),{noticeDays:60,indemnifiedDays:30,projectedEnd:'2026-07-30',paymentDeadline:'2026-07-10'});
  assert.equal(P.terminationDates('PEDIDO_DEMISSAO','WORKED','2016-01-01','2026-06-30').indemnifiedDays,0);
  assert.equal(P.yearAvos(2026,'2026-02-10','2026-05-31'),4,'February from the 10th has 19 days');
  assert.equal(P.yearAvos(2026,'2026-01-01','2026-07-14'),6,'14 days in July do not count');
  assert.equal(P.periodAvos('2026-02-10','2026-05-31'),4);
  assert.equal(P.periodAvos('2026-03-01','2026-03-14'),0);
  assert.throws(()=>P.calculateBrTermination(term({type:'JUSTA_CAUSA',notice:'INDEMNIFIED'})),/does not apply/);
});

test('termination without cause, indemnified notice: projection over 42 days into July, 40% FGTS fine', () => {
  const r=P.calculateBrTermination(term());
  assert.equal(r.projectedEnd,'2026-07-27'); assert.equal(r.paymentDeadline,'2026-06-25');
  assert.equal(line(r,'SALDO_SALARIO'),150000);
  assert.equal(line(r,'AVISO_PREVIO_INDENIZADO'),420000);
  assert.equal(line(r,'DECIMO_TERCEIRO_PROPORCIONAL'),175000,'7/12: July has 27 projected days');
  assert.equal(line(r,'FERIAS_VENCIDAS'),300000);
  assert.equal(line(r,'FERIAS_PROPORCIONAIS'),125000,'5/12 of the period from March');
  assert.equal(line(r,'FERIAS_RESCISAO_TERCO'),141667);
  assert.equal(line(r,'INSS'),11250,'INSS on the salary balance only, not on the notice');
  assert.equal(line(r,'INSS_13'),13319);
  assert.equal(line(r,'IRRF'),undefined); assert.equal(line(r,'IRRF_13'),undefined);
  assert.equal(line(r,'FGTS'),59600,'FGTS on balance, notice (Súmula 305) and 13th; not on vacation');
  assert.equal(r.fgtsFine,423840);
  assert.equal(r.gross,1311667); assert.equal(r.deductions,24569); assert.equal(r.net,1287098);
  const withNoticeInss=P.calculateBrTermination(term({tables:{...T,inssOnIndemnifiedNotice:true}}));
  assert.equal(line(withNoticeInss,'INSS'),P.inssContribution(570000,T.inss),'configurable INSS on the notice');
});

test('resignation without working the notice: no notice pay, 30 days deducted, proportional items from a 2026 admission', () => {
  const r=P.calculateBrTermination(term({type:'PEDIDO_DEMISSAO',notice:'NOT_FULFILLED',hireDate:'2026-02-10',lastDay:'2026-05-31',vestedVacations:[],currentPeriod:{start:'2026-02-10',absences:0}}));
  assert.equal(r.projectedEnd,'2026-05-31');
  assert.equal(line(r,'SALDO_SALARIO'),300000,'a month ending on its last day is 30 commercial days');
  assert.equal(line(r,'AVISO_PREVIO_INDENIZADO'),undefined);
  assert.equal(line(r,'DECIMO_TERCEIRO_PROPORCIONAL'),100000);
  assert.equal(line(r,'FERIAS_PROPORCIONAIS'),100000);
  assert.equal(line(r,'FERIAS_RESCISAO_TERCO'),33333);
  assert.equal(line(r,'INSS'),24860); assert.equal(line(r,'INSS_13'),7500);
  assert.equal(line(r,'AVISO_PREVIO_DESCONTO'),300000);
  assert.equal(r.fgtsFine,0); assert.equal(line(r,'FGTS'),32000);
  assert.equal(r.net,533333-332360);
});

test('dismissal for cause pays salary balance and vested vacation (double when overdue) only; agreement halves the notice and the fine', () => {
  const r=P.calculateBrTermination(term({type:'JUSTA_CAUSA',notice:'NONE',hireDate:'2020-01-10',lastDay:'2026-03-10',vestedVacations:[{start:'2024-01-10',days:30,double:true}]}));
  assert.deepEqual(r.lines.filter(l=>l.kind==='EARNING').map(l=>[l.code,l.amount]),[['SALDO_SALARIO',100000],['FERIAS_VENCIDAS',300000],['FERIAS_VENCIDAS_DOBRO',400000],['FERIAS_RESCISAO_TERCO',100000]]);
  assert.equal(r.net,900000-7500); assert.equal(r.fgtsFine,0);
  const a=P.calculateBrTermination(term({type:'ACORDO',hireDate:'2025-01-02',lastDay:'2026-01-31',vestedVacations:[],currentPeriod:{start:'2026-01-02',absences:0}}));
  assert.equal(a.noticeDays,33); assert.equal(a.projectedEnd,'2026-03-05');
  assert.equal(line(a,'AVISO_PREVIO_INDENIZADO'),165000);
  assert.equal(a.fgtsFinePercent,20);
  const settled=P.calculateBrTermination(term({thirteenth:[{year:2026,settled:true,advancePaid:0}]}));
  assert.equal(line(settled,'DECIMO_TERCEIRO_PROPORCIONAL'),undefined,'a settled 13th is not paid again');
  const advanced=P.calculateBrTermination(term({thirteenth:[{year:2026,settled:false,advancePaid:150000}]}));
  assert.equal(line(advanced,'DECIMO_TERCEIRO_ADIANTAMENTO_DESCONTO'),150000);
  assert.equal(line(advanced,'FGTS'),P.calculateBrTermination(term()).lines.find(l=>l.code==='FGTS').amount-12000,'FGTS of the advance was already deposited');
  const missing=P.calculateBrTermination(term({fgtsBalance:0}));
  assert.ok(missing.warnings.includes('FGTS_BALANCE_MISSING'));
});
test('salary changed inside the month: each salary pays its commercial days, with admission and vacation', () => {
  const split=P.calculateBrPayslip(base({salary:{type:'MONTHLY',amount:360000,monthlyHours:220},salarySegments:[{from:'2026-02-01',amount:300000},{from:'2026-03-16',amount:360000}]}));
  assert.equal(line(split,'SALARIO'),330000); assert.equal(split.lines.find(l=>l.code==='SALARIO').reference,'15d + 15d');
  assert.ok(split.warnings.includes('SALARY_SPLIT_IN_MONTH'));
  assert.equal(split.inss,P.inssContribution(330000,T.inss),'INSS on the split salary');
  const hired=P.calculateBrPayslip(base({hireDate:'2026-03-10',salary:{type:'MONTHLY',amount:360000,monthlyHours:220},salarySegments:[{from:'2026-03-10',amount:300000},{from:'2026-03-16',amount:360000}]}));
  assert.equal(line(hired,'SALARIO'),240000,'6 days at 3.000 from the 10th, 15 at 3.600');
  const vac=P.calculateBrPayslip(base({salary:{type:'MONTHLY',amount:360000,monthlyHours:220},salarySegments:[{from:'2026-02-01',amount:300000},{from:'2026-03-16',amount:360000}],vacation:{days:10,coversMonth:false,remuneration:0,inss:0}}));
  assert.equal(line(vac,'SALARIO'),220000,'vacation days removed in proportion');
  const late=P.calculateBrPayslip(base({salary:{type:'MONTHLY',amount:360000,monthlyHours:220},salarySegments:[{from:'2026-03-01',amount:300000},{from:'2026-03-31',amount:360000}]}));
  assert.equal(line(late,'SALARIO'),300000,'a change on the 31st has no commercial day left in the month');
});