import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire,Module} from 'node:module';
import {readFileSync} from 'node:fs';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'time-engine-tests.js'));
const source=new URL('../src/attendance/time-engine.ts',import.meta.url);
const filename=path.join(build,'attendance/time-engine.js'),mod=new Module(filename);mod.filename=filename;mod.paths=Module._nodeModulePaths(path.dirname(filename));
mod._compile(require('typescript').transpileModule(readFileSync(source,'utf8'),{compilerOptions:{module:1,target:9}}).outputText,filename);
const E=mod.exports;
const SP='America/Sao_Paulo', rules=E.normalizeRuleParams({});
const at=(local)=>new Date(`${local}-03:00`);
const plan=(workDate,start,end,breakMinutes=60,dayType='WORK')=>({workDate,dayType,shift:start?{startMinute:E.parseClock(start),endMinute:E.parseClock(end),breakMinutes}:null});

test('zone helpers convert São Paulo and Manaus local times without DST surprises',()=>{
 assert.equal(E.zoneOffsetMinutes(new Date('2026-07-01T12:00:00Z'),SP),-180);
 assert.equal(E.zoneOffsetMinutes(new Date('2026-07-01T12:00:00Z'),'America/Manaus'),-240);
 assert.equal(E.zonedInstant('2026-12-15',8*60,SP).toISOString(),'2026-12-15T11:00:00.000Z');
 assert.equal(E.zonedInstant('2026-12-15',29*60,SP).toISOString(),'2026-12-16T08:00:00.000Z');
 assert.equal(E.localDate(new Date('2026-12-16T02:30:00Z'),SP),'2026-12-15');
});

test('rule parameters default to CLT and reject unknown or out-of-range overrides',()=>{
 assert.equal(rules.markToleranceMinutes,5);assert.equal(rules.dailyToleranceMinutes,10);assert.equal(rules.minInterjornadaMinutes,660);assert.equal(rules.nightHourSeconds,3150);
 assert.equal(E.normalizeRuleParams({maxDailyOvertimeMinutes:60}).maxDailyOvertimeMinutes,60);
 for(const bad of [{foo:1},{markToleranceMinutes:-1},{breakRules:'x'},{preAssignedBreak:'yes'},[]])assert.throws(()=>E.normalizeRuleParams(bad),E.RuleParamsError);
});

test('a normal 08:00-17:00 day with a one-hour lunch is 480 minutes and clean',()=>{
 const r=E.computeDay(plan('2026-12-14','08:00','17:00'),[at('2026-12-14T08:00'),at('2026-12-14T12:00'),at('2026-12-14T13:00'),at('2026-12-14T17:00')],SP,rules);
 assert.equal(r.status,'NORMAL');assert.equal(r.scheduledMinutes,480);assert.equal(r.workedMinutes,480);assert.equal(r.breakMinutes,60);assert.deepEqual(r.violations,[]);
});

test('art. 58 §1 tolerance ignores ≤5 min per mark and ≤10 per day, otherwise counts everything (Súmula 366)',()=>{
 const within=E.computeDay(plan('2026-12-14','08:00','17:00'),[at('2026-12-14T08:04'),at('2026-12-14T12:00'),at('2026-12-14T13:00'),at('2026-12-14T17:05')],SP,rules);
 assert.equal(within.lateMinutes,0);assert.equal(within.overtimeMinutes,0);assert.equal(within.status,'NORMAL');
 const over=E.computeDay(plan('2026-12-14','08:00','17:00'),[at('2026-12-14T08:06'),at('2026-12-14T12:00'),at('2026-12-14T13:00'),at('2026-12-14T17:00')],SP,rules);
 assert.equal(over.lateMinutes,6);assert.equal(over.status,'IRREGULAR');
 const daily=E.computeDay(plan('2026-12-14','08:00','17:00'),[at('2026-12-14T07:55'),at('2026-12-14T12:00'),at('2026-12-14T13:00'),at('2026-12-14T17:06')],SP,rules);
 assert.equal(daily.overtimeMinutes,11);
});

test('overtime beyond two hours is flagged (art. 59)',()=>{
 const r=E.computeDay(plan('2026-12-14','08:00','17:00'),[at('2026-12-14T08:00'),at('2026-12-14T12:00'),at('2026-12-14T13:00'),at('2026-12-14T19:30')],SP,rules);
 assert.equal(r.overtimeMinutes,150);assert.deepEqual(r.violations,[{code:'EXCESS_OVERTIME',minutes:30}]);
});

test('short lunch breaks are recorded as suppressed break minutes (art. 71 §4)',()=>{
 const r=E.computeDay(plan('2026-12-14','08:00','17:00'),[at('2026-12-14T08:00'),at('2026-12-14T12:00'),at('2026-12-14T12:30'),at('2026-12-14T17:00')],SP,rules);
 assert.equal(r.suppressedBreakMinutes,30);assert.equal(r.violations[0].code,'INTRAJORNADA');
 const sixHours=E.computeDay(plan('2026-12-14','08:00','14:00',15),[at('2026-12-14T08:00'),at('2026-12-14T14:00')],SP,rules);
 assert.equal(sixHours.suppressedBreakMinutes,15,'4-6h needs 15 minutes');
 const preNoted=E.computeDay(plan('2026-12-14','08:00','17:00'),[at('2026-12-14T08:00'),at('2026-12-14T17:00')],SP,{...rules,preAssignedBreak:true});
 assert.equal(preNoted.workedMinutes,480);assert.equal(preNoted.suppressedBreakMinutes,0);
});

test('night shift uses the 52m30s hour and Súmula 60 extension after a full night',()=>{
 const night=plan('2026-12-14','22:00','05:00',0);
 assert.equal(E.scheduledMinutes(night,SP,rules),480,'7 clock hours of night are 8 legal hours');
 const r=E.computeDay(night,[at('2026-12-14T22:00'),at('2026-12-15T05:00')],SP,{...rules,breakRules:[]});
 assert.equal(r.nightMinutes,420);assert.equal(r.nightReducedMinutes,480);assert.equal(r.workedMinutes,480);
 const extended=E.nightMinutes([{start:at('2026-12-14T22:00'),end:at('2026-12-15T07:00')}],SP,rules);
 assert.equal(extended,540,'hours after 05:00 following a full night are still night');
 const partial=E.nightMinutes([{start:at('2026-12-14T23:00'),end:at('2026-12-15T07:00')}],SP,rules);
 assert.equal(partial,360,'no extension when the night window was not fully worked');
});

test('missing marks never become absences; no marks on a work day is an absence',()=>{
 const odd=E.computeDay(plan('2026-12-14','08:00','17:00'),[at('2026-12-14T08:00')],SP,rules);
 assert.equal(odd.status,'MISSING_MARK');assert.equal(odd.absenceMinutes,0);
 const none=E.computeDay(plan('2026-12-14','08:00','17:00'),[],SP,rules);
 assert.equal(none.status,'ABSENT');assert.equal(none.absenceMinutes,480);
 assert.equal(E.computeDay({...plan('2026-12-14','08:00','17:00'),onLeave:true},[],SP,rules).status,'LEAVE');
 assert.equal(E.computeDay(plan('2026-12-14',null,null,0,'DSR'),[],SP,rules).status,'REST');
 assert.equal(E.computeDay(plan('2026-12-14',null,null,0,'HOLIDAY'),[],SP,rules).status,'HOLIDAY');
});

test('work on a rest day or holiday is reported separately for 100% pay',()=>{
 const r=E.computeDay(plan('2026-12-20',null,null,0,'DSR'),[at('2026-12-20T08:00'),at('2026-12-20T12:00')],SP,rules);
 assert.equal(r.restDayWorkMinutes,240);assert.equal(r.violations[0].code,'WORK_ON_REST_DAY');
});

test('interjornada under 11 hours is flagged with the deficit (art. 66, OJ 355)',()=>{
 const r=E.computeDay(plan('2026-12-15','06:00','15:00'),[at('2026-12-15T06:00'),at('2026-12-15T10:00'),at('2026-12-15T11:00'),at('2026-12-15T15:00')],SP,rules,at('2026-12-14T22:00'));
 assert.deepEqual(r.violations,[{code:'INTERJORNADA',minutes:180}]);
});

test('double taps within a minute are merged',()=>{
 const r=E.computeDay(plan('2026-12-14','08:00','17:00'),[at('2026-12-14T08:00'),at('2026-12-14T08:00:30'),at('2026-12-14T12:00'),at('2026-12-14T13:00'),at('2026-12-14T17:00')],SP,rules);
 assert.equal(r.markCount,4);assert.equal(r.status,'NORMAL');
});

test('day cut keeps a night shift together and splits back-to-back shifts by nearest boundary',()=>{
 const plans=[plan('2026-12-14','22:00','05:00',0),plan('2026-12-15','06:00','14:00',0)];
 const marks=[at('2026-12-14T21:58'),at('2026-12-15T05:02'),at('2026-12-15T05:55'),at('2026-12-15T14:00')];
 const map=E.assignMarksToDays(marks,plans,SP,rules);
 assert.deepEqual(map.get('2026-12-14').map(d=>d.toISOString()),[marks[0],marks[1]].map(d=>d.toISOString()));
 assert.equal(map.get('2026-12-15').length,2);
 const unscheduled=E.assignMarksToDays([at('2026-12-20T20:00'),at('2026-12-21T01:00')],[],SP,rules);
 assert.equal(unscheduled.get('2026-12-20').length,2,'an open pair continues across midnight');
});

test('weekly checks flag a 7th consecutive day, Sunday rotation and weekly contract excess',()=>{
 const days=Array.from({length:8},(_,i)=>({workDate:E.addDays('2026-12-14',i),workedMinutes:480}));
 const map=E.weeklyViolations(days,rules);
 assert.equal(map.get('2026-12-20').some(v=>v.code==='CONSECUTIVE_DAYS'),true);
 assert.equal(map.get('2026-12-19'),undefined);
 assert.equal(map.get('2026-12-20').some(v=>v.code==='WEEKLY_OVER_CONTRACT'&&v.minutes===7*480-2640),true);
 const sundays=Array.from({length:3},(_,i)=>({workDate:E.addDays('2026-12-06',7*i),workedMinutes:300}));
 assert.equal(E.weeklyViolations(sundays,{...rules,sundayRestEveryWeeks:3}).get('2026-12-20')[0].code,'NO_SUNDAY_REST');
});

test('period summary totals minutes and counts weeks losing DSR',()=>{
 const base={workedMinutes:0,overtimeMinutes:0,nightMinutes:0,nightReducedMinutes:0,restDayWorkMinutes:0,absenceMinutes:0,lateMinutes:0,earlyLeaveMinutes:0,interjornadaDeficitMinutes:0,suppressedBreakMinutes:0};
 const s=E.summarizePeriod([{...base,workDate:'2026-12-14',status:'ABSENT',absenceMinutes:480},{...base,workDate:'2026-12-16',status:'ABSENT',absenceMinutes:480},{...base,workDate:'2026-12-22',status:'NORMAL',workedMinutes:480,overtimeMinutes:30},{...base,workDate:'2026-12-23',status:'MISSING_MARK'}]);
 assert.equal(s.absentDays,2);assert.equal(s.dsrLossWeeks,1);assert.equal(s.absenceMinutes,960);assert.equal(s.overtimeMinutes,30);assert.equal(s.missingMarkDays,1);
});

test('geofence picks the nearest site and credits GPS accuracy up to 100 m',()=>{
 const sites=[{id:'a',latitude:-23.5505,longitude:-46.6333,radiusMeters:150},{id:'b',latitude:-22.9068,longitude:-43.1729,radiusMeters:150}];
 const near=E.evaluateFence(-23.5515,-46.6333,10,sites);
 assert.equal(near.siteId,'a');assert.ok(near.distanceMeters>100&&near.distanceMeters<120);assert.equal(near.within,true);
 const far=E.evaluateFence(-23.5525,-46.6333,10,sites);assert.equal(far.within,false,'~222 m is outside 150 m + 10 m accuracy');
 assert.equal(E.evaluateFence(-23.5525,-46.6333,200,sites).within,true,'accuracy credit is capped at 100 m');
 assert.equal(E.evaluateFence(-23.5535,-46.6333,500,sites).within,false,'~333 m stays outside even with a weak fix');
 assert.deepEqual(E.evaluateFence(null,null,null,sites),{siteId:null,distanceMeters:null,within:null});
});
