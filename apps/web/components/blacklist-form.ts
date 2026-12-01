import type { BlacklistInput } from '@northstar/contracts';
export function blacklistFormInput(data:Record<string,unknown>):BlacklistInput {
  const fullName=String(data.fullName??'').trim(),reason=String(data.reason??'').trim();
  const phone=String(data.phone??'').trim()||null,email=String(data.email??'').trim()||null;
  const subjectType=String(data.subjectType??'');
  if(!fullName||fullName.length>120)throw Error('姓名需填写1至120个字符');
  if(!reason||reason.length>1000)throw Error('原因需填写1至1000个字符');
  if(!['CANDIDATE','FORMER_EMPLOYEE','OTHER'].includes(subjectType))throw Error('请选择明确的对象类型');
  if(!phone&&!email)throw Error('至少填写一种联系信息；系统不按姓名自动匹配');
  const expiresOn=String(data.expiresOn??'')||null;
  if(expiresOn){const at=new Date(`${expiresOn}T00:00:00.000Z`);if(!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)||!Number.isFinite(at.getTime())||at.toISOString().slice(0,10)!==expiresOn)throw Error('截止日期无效');}
  const details={fullName,reason,subjectType:subjectType as BlacklistInput['subjectType'],expiresOn};
  return phone?{...details,phone,email}:{...details,phone:null,email:email!};
}
