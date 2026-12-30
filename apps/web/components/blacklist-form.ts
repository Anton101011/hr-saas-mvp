import type { BlacklistInput } from '@northstar/contracts';
const l=(locale:'pt-BR'|'zh-CN',zh:string,pt:string)=>locale==='pt-BR'?pt:zh;
export function blacklistFormInput(data:Record<string,unknown>,locale:'pt-BR'|'zh-CN'='zh-CN'):BlacklistInput {
  const fullName=String(data.fullName??'').trim(),reason=String(data.reason??'').trim();
  const phone=String(data.phone??'').trim()||null,email=String(data.email??'').trim()||null;
  const subjectType=String(data.subjectType??'');
  if(!fullName||fullName.length>120)throw Error(l(locale,'姓名需填写1至120个字符','O nome deve ter de 1 a 120 caracteres'));
  if(!reason||reason.length>1000)throw Error(l(locale,'原因需填写1至1000个字符','O motivo deve ter de 1 a 1000 caracteres'));
  if(!['CANDIDATE','FORMER_EMPLOYEE','OTHER'].includes(subjectType))throw Error(l(locale,'请选择明确的对象类型','Selecione o tipo de pessoa'));
  if(!phone&&!email)throw Error(l(locale,'至少填写一种联系信息；系统不按姓名自动匹配','Informe ao menos um contato; o sistema não faz correspondência apenas pelo nome'));
  const expiresOn=String(data.expiresOn??'')||null;
  if(expiresOn){const at=new Date(`${expiresOn}T00:00:00.000Z`);if(!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)||!Number.isFinite(at.getTime())||at.toISOString().slice(0,10)!==expiresOn)throw Error(l(locale,'截止日期无效','Data de validade inválida'));}
  const details={fullName,reason,subjectType:subjectType as BlacklistInput['subjectType'],expiresOn};
  return phone?{...details,phone,email}:{...details,phone:null,email:email!};
}
