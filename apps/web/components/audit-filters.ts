const l=(locale:'pt-BR'|'zh-CN',zh:string,pt:string)=>locale==='pt-BR'?pt:zh;
export function auditFilters(data:Record<string,unknown>,locale:'pt-BR'|'zh-CN'='zh-CN'):string {
 const query=new URLSearchParams();
 for(const key of ['actorUserId','resourceType','resourceId','action']){const value=String(data[key]??'').trim();if(value)query.set(key,value);}
 for(const key of ['from','to']){
  const value=String(data[key]??'');if(!value)continue;
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))throw Error(l(locale,'请填写完整的本地日期和时间','Informe data e hora locais completas'));
  const date=new Date(value),pad=(n:number)=>String(n).padStart(2,'0');
  if(!Number.isFinite(date.getTime())||`${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`!==value)throw Error(l(locale,'日期时间无效，或处于夏令时跳过期间','Data e hora inválidas ou dentro do intervalo pulado pelo horário de verão'));
  query.set(key,date.toISOString());
 }
 if(query.has('from')&&query.has('to')&&query.get('from')!>=query.get('to')!)throw Error(l(locale,'结束时间必须晚于开始时间','O fim deve ser posterior ao início'));
 return query.toString();
}
