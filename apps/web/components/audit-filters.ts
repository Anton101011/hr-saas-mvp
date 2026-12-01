export function auditFilters(data:Record<string,unknown>):string {
 const query=new URLSearchParams();
 for(const key of ['actorUserId','resourceType','resourceId','action']){const value=String(data[key]??'').trim();if(value)query.set(key,value);}
 for(const key of ['from','to']){
  const value=String(data[key]??'');if(!value)continue;
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))throw Error('请填写完整的本地日期和时间');
  const date=new Date(value),pad=(n:number)=>String(n).padStart(2,'0');
  if(!Number.isFinite(date.getTime())||`${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`!==value)throw Error('日期时间无效，或处于夏令时跳过期间');
  query.set(key,date.toISOString());
 }
 if(query.has('from')&&query.has('to')&&query.get('from')!>=query.get('to')!)throw Error('结束时间必须晚于开始时间');
 return query.toString();
}
