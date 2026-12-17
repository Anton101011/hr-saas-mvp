import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
const build=process.env.HR_API_BUILD||path.resolve(import.meta.dirname,'../dist');
const require=createRequire(path.join(build,'cnab-itau-tests.js'));
const C=require(path.join(build,'payroll/br/cnab-itau.js'));
const S=require(path.join(build,'payroll/br/payroll-bank.service.js'));

/** Positions as the manual numbers them: 1-based, inclusive. */
const at=(line,from,to)=>line.slice(from-1,to);
const company={document:'11222333000181',name:'Transportes Rápidos Ltda',branch:'0057',account:'72192',accountDigit:'2',street:'Av. Paulista',number:'1000',complement:'Sala 5',city:'São Paulo',zip:'01310100',state:'SP'};
const pay=(over={})=>({ref:'000001000001',name:'José da Silva',cpf:'52998224725',amount:345678,bankCode:'341',branch:'1234',account:'5678',accountDigit:'9',accountType:'CHECKING',history:'HP01',...over});
const lines=content=>content.split('\r\n').filter(Boolean);

test('Itaú remittance: header de arquivo and header de lote positions (layout 080 / 040)', () => {
  const file=C.buildItauRemittance({company,paymentDate:'2027-01-06',generatedDate:'05012027',generatedTime:'093015',lots:[{paymentType:'30',form:'01',payments:[pay()]}]});
  assert.ok(file.content.endsWith('\r\n'),'records end with CRLF');
  const rows=lines(file.content);
  assert.ok(rows.every(row=>row.length===240),'every record has 240 characters');
  const h=rows[0];
  assert.equal(at(h,1,3),'341'); assert.equal(at(h,4,7),'0000'); assert.equal(at(h,8,8),'0'); assert.equal(at(h,15,17),'080');
  assert.equal(at(h,18,18),'2','CNPJ'); assert.equal(at(h,19,32),'11222333000181');
  assert.equal(at(h,53,57),'00057'); assert.equal(at(h,59,70),'000000072192'); assert.equal(at(h,72,72),'2');
  assert.equal(at(h,73,102).trimEnd(),'TRANSPORTES RAPIDOS LTDA','upper case, no accents');
  assert.equal(at(h,103,132).trimEnd(),'BANCO ITAU SA'); assert.equal(at(h,143,143),'1','remessa');
  assert.equal(at(h,144,151),'05012027'); assert.equal(at(h,152,157),'093015'); assert.equal(at(h,167,171),'00000','teleprocessing density');
  const l=rows[1];
  assert.equal(at(l,4,7),'0001'); assert.equal(at(l,8,8),'1'); assert.equal(at(l,9,9),'C'); assert.equal(at(l,10,11),'30'); assert.equal(at(l,12,13),'01'); assert.equal(at(l,14,16),'040');
  assert.equal(at(l,33,36),'    ','no 1707 history unless contracted');
  assert.equal(at(l,143,172).trimEnd(),'AV. PAULISTA'); assert.equal(at(l,173,177),'01000'); assert.equal(at(l,193,212).trimEnd(),'SAO PAULO'); assert.equal(at(l,213,220),'01310100'); assert.equal(at(l,221,222),'SP');
});

test('Itaú remittance: segmento A for an Itaú account (Nota 11a) and the TED lot for another bank (Nota 11b)', () => {
  const file=C.buildItauRemittance({company,paymentDate:'2027-01-06',generatedDate:'05012027',generatedTime:'093015',statementHistory:true,lots:[
    {paymentType:'30',form:'01',payments:[pay()]},
    {paymentType:'30',form:'41',payments:[pay({ref:'000001000002',name:'Ana Ç. Souza',bankCode:'237',branch:'3456',account:'1234567',accountDigit:'X',history:'HP01'}),pay({ref:'000001000003',bankCode:'001',branch:'99',account:'12',accountDigit:'3X',amount:100})]},
  ]});
  const rows=lines(file.content);
  assert.equal(rows.length,1+3+4+1); assert.equal(file.lots,2); assert.equal(file.payments,3); assert.equal(file.total,345678*2+100);
  const a=rows[2];
  assert.equal(at(a,8,8),'3'); assert.equal(at(a,9,13),'00001'); assert.equal(at(a,14,14),'A'); assert.equal(at(a,15,17),'000'); assert.equal(at(a,18,20),'000');
  assert.equal(at(a,21,23),'341'); assert.equal(at(a,24,43),'01234 000000005678 9','zero, agency 4, blank, zeros 6, account 6, blank, DAC');
  assert.equal(at(a,44,73).trimEnd(),'JOSE DA SILVA'); assert.equal(at(a,74,93),'000001000001        ');
  assert.equal(at(a,94,101),'06012027'); assert.equal(at(a,102,104),'REA'); assert.equal(at(a,120,134),'000000000345678');
  assert.equal(at(a,135,149),' '.repeat(15),'nosso número blank on inclusion'); assert.equal(at(a,178,181),'HP01','salary history with 1707');
  assert.equal(at(a,204,217),'00052998224725'); assert.equal(at(a,220,224),'     ','no TED purpose on an Itaú credit'); assert.equal(at(a,230,230),'0');
  assert.equal(at(rows[1],33,36),'1707');
  assert.equal(at(rows[3],8,8),'5'); assert.equal(at(rows[3],18,23),'000003');
  const t=rows[4];
  assert.equal(at(t,10,11),'30'); assert.equal(at(t,12,13),'41'); assert.equal(at(t,33,36),'    ','history code only for forma 01');
  const ted=rows[5];
  assert.equal(at(ted,4,7),'0002'); assert.equal(at(ted,9,13),'00001'); assert.equal(at(ted,21,23),'237');
  assert.equal(at(ted,24,43),'03456 000001234567 X','agency 5, blank, account 12, DAC right-aligned');
  assert.equal(at(ted,44,73).trimEnd(),'ANA C. SOUZA'); assert.equal(at(ted,178,197),' '.repeat(20)); assert.equal(at(ted,220,224),'00004','TED purpose: salaries');
  assert.equal(at(rows[6],24,43),'00099 0000000000123X','two-character DAC in 042-043');
  const lotTrailer=rows[7];
  assert.equal(at(lotTrailer,8,8),'5'); assert.equal(at(lotTrailer,18,23),'000004','header + 2 details + trailer'); assert.equal(at(lotTrailer,24,41),String(345678+100).padStart(18,'0'));
  const trailer=rows[8];
  assert.equal(at(trailer,4,7),'9999'); assert.equal(at(trailer,8,8),'9'); assert.equal(at(trailer,18,23),'000002'); assert.equal(at(trailer,24,29),'000009','all records 0+1+3+5+9');
});

test('Itaú remittance: PIX by key needs segmento B, PIX by account carries the account type; PIX travels alone', () => {
  const key=pay({ref:'000002000001',bankCode:null,branch:null,account:null,accountDigit:null,accountType:null,pixKeyType:'RANDOM',pixKey:'123e4567-e89b-12d3-a456-426614174000'});
  const acct=pay({ref:'000002000002',bankCode:'260',branch:'1',account:'987654',accountDigit:'1',accountType:'PAYMENT',ispb:'18236120'});
  const file=C.buildItauRemittance({company,paymentDate:'2027-01-06',generatedDate:'05012027',generatedTime:'093015',lots:[{paymentType:'98',form:'45',payments:[key,acct]}]});
  const rows=lines(file.content);
  assert.equal(rows.length,1+1+3+1+1);
  const a=rows[2],b=rows[3],a2=rows[4];
  assert.equal(at(a,18,20),'009','câmara PIX (SPI)'); assert.equal(at(a,21,23),'000'); assert.equal(at(a,24,43),' '.repeat(20)); assert.equal(at(a,113,114),'04','transfer by key');
  assert.equal(at(b,14,14),'B'); assert.equal(at(b,9,13),'00002'); assert.equal(at(b,15,16),'04','random key'); assert.equal(at(b,18,18),'1'); assert.equal(at(b,19,32),'00052998224725');
  assert.equal(at(b,128,227).trimEnd(),'123e4567-e89b-12d3-a456-426614174000','key kept exactly');
  assert.equal(at(a2,9,13),'00003'); assert.equal(at(a2,21,23),'260'); assert.equal(at(a2,24,43),'00000000000009876541','payment account: 20 digits'); assert.equal(at(a2,105,112),'18236120'); assert.equal(at(a2,113,114),'PG');
  assert.equal(at(rows[5],18,23),'000005');
  assert.throws(()=>C.buildItauRemittance({company,paymentDate:'2027-01-06',generatedDate:'05012027',generatedTime:'093015',lots:[{paymentType:'30',form:'01',payments:[pay()]},{paymentType:'98',form:'45',payments:[key]}]}),/separate file/);
  assert.throws(()=>C.buildItauRemittance({company:{...company,document:'12ABC34501DE35'},paymentDate:'2027-01-06',generatedDate:'05012027',generatedTime:'093015',lots:[{paymentType:'30',form:'01',payments:[pay()]}]}),/numeric/);
  assert.throws(()=>C.buildItauRemittance({company,paymentDate:'2027-01-06',generatedDate:'05012027',generatedTime:'093015',lots:[{paymentType:'30',form:'01',payments:[pay({amount:0})]}]}),/positive/);
});

test('Itaú return file: statuses from the occurrence codes, matched by seu número', () => {
  const file=C.buildItauRemittance({company,paymentDate:'2027-01-06',generatedDate:'05012027',generatedTime:'093015',lots:[{paymentType:'30',form:'01',payments:[pay(),pay({ref:'000001000002'}),pay({ref:'000001000003'})]}]});
  const set=(line,from,value)=>line.slice(0,from-1)+value+line.slice(from-1+value.length);
  const codes=['00','BD','ANAO'];
  const rows=lines(file.content).map((row,i)=>{
    if(i===0) return set(row,143,'2');
    if(row[7]==='3'){const code=codes.shift(); let r=set(row,231,code.padEnd(10,' ')); if(code==='00') r=set(set(set(r,135,'ITAU0000000001 '),155,'06012027'),163,'000000000345678'); return r;}
    return row;
  });
  const parsed=C.parseItauReturn(rows.join('\r\n'));
  assert.equal(parsed.companyDocument,'11222333000181');
  assert.deepEqual(parsed.payments.map(p=>[p.ref,p.status]),[['000001000001','PAID'],['000001000002','SCHEDULED'],['000001000003','REJECTED']]);
  assert.equal(parsed.payments[0].effectiveDate,'2027-01-06'); assert.equal(parsed.payments[0].effectiveAmount,345678); assert.equal(parsed.payments[0].bankRef,'ITAU0000000001');
  assert.deepEqual(parsed.payments[2].occurrences,['AN','AO']);
  assert.throws(()=>C.parseItauReturn(file.content),/remittance, not a return/);
  assert.throws(()=>C.parseItauReturn('short\r\n'),/240/);
  assert.equal(C.classifyOccurrences(['DV']),'RETURNED'); assert.equal(C.classifyOccurrences(['CE']),'CANCELLED'); assert.equal(C.classifyOccurrences([]),'REJECTED'); assert.equal(C.classifyOccurrences(['BD','AE']),'SCHEDULED');
});

test('Payee validation: Itaú formats, other banks, payment accounts and PIX keys of the employee', () => {
  const cpf='52998224725';
  assert.deepEqual(S.cleanBankAccount({method:'ACCOUNT',bankCode:'341',branch:'0057',account:'72192',accountDigit:'2',accountType:'CHECKING'},cpf).accountDigit,'2');
  assert.throws(()=>S.cleanBankAccount({method:'ACCOUNT',bankCode:'341',branch:'57',account:'72192',accountDigit:'2',accountType:'CHECKING'},cpf),/4 digits/);
  assert.throws(()=>S.cleanBankAccount({method:'ACCOUNT',bankCode:'341',branch:'0057',account:'721920',accountDigit:'2',accountType:'CHECKING'},cpf),/up to 5/);
  assert.equal(S.cleanBankAccount({method:'ACCOUNT',bankCode:'001',branch:'1234',account:'123456',accountDigit:'x',accountType:'SAVINGS'},cpf).accountDigit,'X');
  assert.throws(()=>S.cleanBankAccount({method:'ACCOUNT',bankCode:'260',branch:'1',account:'123',accountType:'PAYMENT'},cpf),/ISPB/);
  assert.throws(()=>S.cleanBankAccount({method:'ACCOUNT',bankCode:'237',branch:'1',account:'123'},cpf),/account type/);
  assert.equal(S.cleanBankAccount({method:'PIX',pixKeyType:'PHONE',pixKey:'+55 (11) 98765-4321'},cpf).pixKey,'+5511987654321');
  assert.equal(S.cleanBankAccount({method:'PIX',pixKeyType:'EMAIL',pixKey:'Jose@Example.com'},cpf).pixKey,'jose@example.com');
  assert.equal(S.cleanBankAccount({method:'PIX',pixKeyType:'CPF_CNPJ',pixKey:'529.982.247-25'},cpf).pixKey,cpf);
  assert.throws(()=>S.cleanBankAccount({method:'PIX',pixKeyType:'CPF_CNPJ',pixKey:'11144477735'},cpf),/not the employee/);
  assert.throws(()=>S.cleanBankAccount({method:'PIX',pixKeyType:'CPF_CNPJ',pixKey:'11222333000181'},cpf),/CNPJ key/);
  assert.throws(()=>S.cleanBankAccount({method:'PIX',pixKeyType:'RANDOM',pixKey:'not-a-key'},cpf),/UUID/);
  const pix=S.cleanBankAccount({method:'PIX',pixKeyType:'RANDOM',pixKey:'123E4567-E89B-12D3-A456-426614174000',bankCode:'341'},cpf);
  assert.equal(pix.bankCode,null,'account fields cleared for PIX'); assert.equal(pix.pixKey,'123e4567-e89b-12d3-a456-426614174000');
});

test('Payment calendar helpers: 5th business day (Mon–Sat), Brasília clock, masking', () => {
  assert.equal(S.fifthBusinessDay('2026-12'),'2027-01-06','Jan 2027: Fri 1, Sat 2, Mon 4, Tue 5, Wed 6');
  assert.equal(S.fifthBusinessDay('2027-01'),'2027-02-05');
  const clock=S.bankClock(new Date('2027-01-05T02:30:00Z'));
  assert.equal(clock.day,'2027-01-04','23:30 of the previous day in Brasília'); assert.equal(clock.ddmmyyyy,'04012027'); assert.equal(clock.hhmmss,'233000');
  assert.equal(S.maskTail('1234567'),'****567'); assert.equal(S.maskTail('12'),'**'); assert.equal(S.maskTail(null),null);
});
