import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
import {crc32, inflateRawSync} from 'node:zlib';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'esocial-tests.js'));
const E=require(path.join(build,'payroll/br/esocial.js'));
const S=require(path.join(build,'payroll/br/esocial.service.js'));

const employer={cnpj:'11222333000181',environment:2};
const {rubrics}=E.effectiveRubrics({});
const tag=(xml,name)=>[...xml.matchAll(new RegExp(`<${name}>([^<]*)</${name}>`,'g'))].map(m=>m[1]);

test('event Id: ID + tpInsc + CNPJ root padded to 14 + AAAAMMDDHHMMSS + 5-digit sequence (REGRA_VALIDA_ID_EVENTO)', () => {
  const id=E.eventId(employer,'20270105093015',7);
  assert.equal(id,'ID1112223330000002027010509301500007');
  assert.equal(id.length,36);
  assert.match(id,/^ID\d[A-Z0-9]{12}\d{21}$/,'XSD TS_Id pattern');
  assert.throws(()=>E.eventId(employer,'2027010509301',1));
  assert.throws(()=>E.eventId(employer,'20270105093015',100000));
});

test('decimal: centavos with two places, as the XSD decimal fields expect', () => {
  assert.equal(E.decimal(1),'0.01'); assert.equal(E.decimal(300000),'3000.00'); assert.equal(E.decimal(12345),'123.45');
});

test('default rubrics are all valid and alimony is classified by payslip kind (Tabela 21: 51/52/53)', () => {
  const {errors}=E.effectiveRubrics({});
  assert.deepEqual(errors,[]);
  assert.equal(E.rubricKey('MONTHLY','PENSAO_ALIMENTICIA'),'PENSAO_ALIMENTICIA');
  assert.equal(rubrics[E.rubricKey('THIRTEENTH','PENSAO_ALIMENTICIA')].codIncIRRF,'52');
  assert.equal(rubrics[E.rubricKey('VACATION','PENSAO_ALIMENTICIA')].codIncIRRF,'53');
  assert.equal(E.rubricKey('VACATION','INSS_FERIAS'),'INSS_FERIAS');
  for(const def of Object.values(rubrics)) assert.ok(def.codRubr.length<=30 && !/^esocial/i.test(def.codRubr),def.codRubr);
  assert.equal(rubrics.SALARIO.natRubr,'1000'); assert.equal(rubrics.INSS.codIncCP,'31'); assert.equal(rubrics.IRRF.codIncIRRF,'31');
  assert.equal(rubrics.ABONO_PECUNIARIO.codIncCP,'00','abono pecuniário carries no INSS');
  assert.notEqual(rubrics.DSR_HORISTA.natRubr,'1002','1002 ended in 04/2024; 1012 is in force');
});

test('overrides: bad codes and conflicting codRubr are reported', () => {
  assert.match(E.effectiveRubrics({SALARIO:{codIncCP:'99'}}).errors.join(),/SALARIO: codIncCP/);
  assert.match(E.effectiveRubrics({SALARIO:{codIncIRRF:'0'}}).errors.join(),/Tabela 21 in force/,'code 0 ended in 06/2021');
  assert.match(E.effectiveRubrics({SALARIO:{codRubr:'eSocialX'}}).errors.join(),/cannot start with "eSocial"/);
  assert.match(E.effectiveRubrics({HORA_EXTRA:{codRubr:'SALARIO'}}).errors.join(),/already used with a different definition/);
  assert.match(E.effectiveRubrics({NOPE:{codRubr:'X'}}).errors.join(),/NOPE: unknown payroll code/);
  assert.deepEqual(E.effectiveRubrics({SALARIO:{codRubr:'0001',dscRubr:'Salário base'}}).errors,[],'codes of a previous payroll system can be kept');
  assert.match(E.effectiveRubrics({SALARIO:{codIncCP:'91'}}).errors.join(),/process/);
});

test('remunItems: informative lines dropped, codes sharing a rubric summed, unknown codes reported', () => {
  const lines=[{code:'SALARIO',kind:'EARNING',amount:300000},{code:'FGTS',kind:'INFO',amount:24000},{code:'FERIAS_NO_MES',kind:'INFO',amount:1},{code:'INSS',kind:'DEDUCTION',amount:25000},{code:'XYZ',kind:'EARNING',amount:5}];
  const r=E.remunItems('MONTHLY',lines,rubrics);
  assert.deepEqual(r.items,[{codRubr:'SALARIO',amount:300000},{codRubr:'INSS',amount:25000}]);
  assert.deepEqual(r.unmapped,['XYZ']); assert.equal(r.earnings,300000); assert.equal(r.deductions,25000);
  const merged=E.remunItems('MONTHLY',[{code:'SALARIO',kind:'EARNING',amount:100},{code:'HORA_EXTRA',kind:'EARNING',amount:50}],E.effectiveRubrics({HORA_EXTRA:{codRubr:'SALARIO',dscRubr:'Salário',natRubr:'1000'}}).rubrics);
  assert.deepEqual(merged.items,[{codRubr:'SALARIO',amount:150}]);
});

test('S-1200: namespace, annual 13th indApuracao 2, element order and escaped text', () => {
  const dm={ideDmDev:'13SAL2027',codCateg:'101',establishment:'11222333000262',lotacao:'LOT&1',matricula:'E<1>',exposureGrade:1,items:[{codRubr:'SAL13',amount:300000}]};
  const xml=E.buildS1200(employer,E.eventId(employer,'20271218100000',1),'FOLHA',{perApur:'2027',cpf:'52998224725',demonstratives:[dm]});
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?><eSocial xmlns="http://www.esocial.gov.br/schema/evt/evtRemun/v_S_01_03_00">'));
  assert.deepEqual(tag(xml,'indApuracao'),['2']); assert.deepEqual(tag(xml,'perApur'),['2027']); assert.deepEqual(tag(xml,'tpAmb'),['2']);
  assert.deepEqual(tag(xml,'nrInsc'),['11222333','11222333000262'],'employer root, then establishment');
  assert.deepEqual(tag(xml,'codLotacao'),['LOT&amp;1']); assert.deepEqual(tag(xml,'matricula'),['E&lt;1&gt;']);
  assert.match(xml,/<itensRemun><codRubr>SAL13<\/codRubr><ideTabRubr>FOLHA<\/ideTabRubr><vrRubr>3000\.00<\/vrRubr><indApurIR>0<\/indApurIR><\/itensRemun><infoAgNocivo><grauExp>1<\/grauExp><\/infoAgNocivo>/);
  const monthly=E.buildS1200(employer,E.eventId(employer,'20270105093015',1),'FOLHA',{perApur:'2027-01',cpf:'52998224725',demonstratives:[{...dm,ideDmDev:'FOLHA202701'}]});
  assert.deepEqual(tag(monthly,'indApuracao'),['1']);
});

test('S-1210 and S-1010 carry the fields in schema order', () => {
  const p=E.buildS1210(employer,E.eventId(employer,'20270210080000',1),'2027-02','52998224725',[{dtPgto:'2027-02-05',perRef:'2027-01',ideDmDev:'FOLHA202701',vrLiq:268611}]);
  assert.match(p,/<ideEvento><indRetif>1<\/indRetif><perApur>2027-02<\/perApur><tpAmb>2<\/tpAmb><procEmi>1<\/procEmi><verProc>[^<]+<\/verProc><\/ideEvento>/);
  assert.match(p,/<ideBenef><cpfBenef>52998224725<\/cpfBenef><infoPgto><dtPgto>2027-02-05<\/dtPgto><tpPgto>1<\/tpPgto><perRef>2027-01<\/perRef><ideDmDev>FOLHA202701<\/ideDmDev><vrLiq>2686\.11<\/vrLiq><\/infoPgto><\/ideBenef>/);
  const t=E.buildS1010(employer,E.eventId(employer,'20270105093015',1),rubrics.INSS,'FOLHA','2027-01');
  assert.match(t,/<ideRubrica><codRubr>INSS<\/codRubr><ideTabRubr>FOLHA<\/ideTabRubr><iniValid>2027-01<\/iniValid><\/ideRubrica><dadosRubrica><dscRubr>INSS<\/dscRubr><natRubr>9201<\/natRubr><tpRubr>2<\/tpRubr><codIncCP>31<\/codIncCP><codIncIRRF>41<\/codIncIRRF><codIncFGTS>00<\/codIncFGTS><\/dadosRubrica>/);
});

test('demonstrativeOf: S-1200 and S-1210 agree on ideDmDev and reference period', () => {
  assert.deepEqual(S.demonstrativeOf({kind:'MONTHLY',period:'2027-01'}),{ideDmDev:'FOLHA202701',perApur:'2027-01',context:'MONTHLY'});
  assert.deepEqual(S.demonstrativeOf({kind:'THIRTEENTH_FIRST',period:'2027-11'}),{ideDmDev:'ADT132027',perApur:'2027-11',context:'THIRTEENTH'},'the advance goes in the monthly S-1200 of the month paid');
  assert.deepEqual(S.demonstrativeOf({kind:'THIRTEENTH_SECOND',period:'2027-12'}),{ideDmDev:'13SAL2027',perApur:'2027',context:'THIRTEENTH'});
  assert.deepEqual(S.demonstrativeOf({kind:'VACATION',startDate:'2027-02-01',paymentDate:'2027-01-29'}),{ideDmDev:'FER20270201',perApur:'2027-01',context:'VACATION'},'vacation is declared in the month it is paid (S-1210 cannot precede perRef)');
});

test('zipFiles: a readable deflate archive (local headers, CRC, central directory)', () => {
  const files=[{name:'a.xml',data:Buffer.from('<a>olá</a>','utf8')},{name:'b.xml',data:Buffer.from('x'.repeat(5000))}];
  const zip=E.zipFiles(files);
  const end=zip.length-22;
  assert.equal(zip.readUInt32LE(end),0x06054b50); assert.equal(zip.readUInt16LE(end+10),2);
  let offset=0;
  for(const file of files){
    assert.equal(zip.readUInt32LE(offset),0x04034b50);
    const size=zip.readUInt32LE(offset+18), nameLength=zip.readUInt16LE(offset+26);
    assert.equal(zip.toString('ascii',offset+30,offset+30+nameLength),file.name);
    const data=inflateRawSync(zip.subarray(offset+30+nameLength,offset+30+nameLength+size));
    assert.deepEqual(data,file.data); assert.equal(zip.readUInt32LE(offset+14),crc32(file.data));
    offset+=30+nameLength+size;
  }
  assert.equal(zip.readUInt32LE(end+16),offset,'central directory follows the entries');
});
