'use client';
import {useState} from 'react';
import type {AuditLogPage} from '@northstar/contracts';
import {formData,useWorkspaceData,type WorkspaceApi} from './workspace-api';
import {auditFilters} from './audit-filters';
import {useLocale} from './i18n/LocaleProvider';

export function AuditLogs({api,permitted}:{api:WorkspaceApi;permitted:boolean}){
 const {locale}=useLocale(),l=(zh:string,pt:string)=>locale==='pt-BR'?pt:zh;
 const [page,setPage]=useState(1),[query,setQuery]=useState(''),[revision,setRevision]=useState(0),[error,setError]=useState(''),[actorId,setActorId]=useState('');
 const result=useWorkspaceData<AuditLogPage>(api,permitted?`/audit-logs?page=${page}&pageSize=20${query?`&${query}`:''}`:null,revision);
 if(!permitted)return <p role="alert" className="notice">{l('审计查询需要 audit.read 的总部范围授权。','A consulta de auditoria exige autorização audit.read no escopo da sede.')}</p>;
 const actorFilter=(id:string)=>{setActorId(id);const next=new URLSearchParams(query);next.set('actorUserId',id);setQuery(next.toString());setPage(1);};
 return <section className="panel" aria-label={l('审计日志','Registros de auditoria')}>
  <div className="panel-heading"><h2>{l('审计日志','Registros de auditoria')}</h2><button disabled={result.loading} onClick={()=>{setError('');setRevision(v=>v+1);}}>{l('刷新审计日志','Atualizar registros de auditoria')}</button></div>
  <p className="muted">{l('仅展示操作元数据。业务详情由对应模块授权查看；此页面不展示原始日志摘要、联系方式、IP或薪资快照。','Exibe apenas metadados das operações. Os detalhes de negócio dependem da autorização do módulo correspondente; esta página não exibe resumos brutos, contatos, IPs ou dados salariais.')}</p>
  <form className="form-grid audit-filters" aria-label={l('审计筛选','Filtros de auditoria')} onSubmit={event=>{const data=formData(event);try{setQuery(auditFilters(data,locale));setPage(1);setError('');}catch(e){setError(e instanceof Error?e.message:l('筛选条件无效','Filtros inválidos'));}}}>
   <label>{l('操作者编号','ID do responsável')}<input name="actorUserId" maxLength={36} value={actorId} onChange={event=>setActorId(event.target.value)}/></label><label>{l('业务类型','Tipo de recurso')}<input name="resourceType" placeholder={l('如 employee、role','Ex.: employee, role')} maxLength={100}/></label><label>{l('业务记录编号','ID do registro')}<input name="resourceId" maxLength={36}/></label><label>{l('操作代码','Código da ação')}<input name="action" placeholder={l('如 employee.create','Ex.: employee.create')} maxLength={100}/></label>
   <label>{l('开始时间','Data e hora inicial')}<input name="from" type="datetime-local"/></label><label>{l('结束时间','Data e hora final')}<input name="to" type="datetime-local"/></label>
   <p className="muted">{l('时间按设备本地时区','Horários no fuso local do dispositivo')} {Intl.DateTimeFormat().resolvedOptions().timeZone} {l('输入，结束时间不包含在查询范围内。','; o horário final não está incluído na consulta.')}</p><button disabled={result.loading}>{l('查询审计日志','Buscar registros')}</button><button type="reset" disabled={result.loading} onClick={()=>{setActorId('');setQuery('');setPage(1);setError('');}}>{l('清空筛选','Limpar filtros')}</button>
  </form>
  {(error||result.error)&&<p role="alert" className="notice">{error||result.error}</p>}{result.loading&&<p role="status">{l('正在读取审计日志…','Carregando registros de auditoria…')}</p>}
  {result.data?.items.map(item=><article className="budget-card" key={item.id} style={{overflowWrap:'anywhere'}}>
   <h3>{item.action}</h3><p>{item.actor.displayName} · {new Date(item.createdAt).toLocaleString(locale)}</p><p>{item.resourceType} · <code>{item.resourceId}</code></p><button onClick={()=>actorFilter(item.actor.id)} disabled={result.loading}>{l('只看此操作者','Filtrar por este responsável')}</button>
  </article>)}
  {result.data?.items.length===0&&<p className="empty">{l('当前条件下暂无操作记录。','Nenhuma operação encontrada para estes filtros.')}</p>}
  <nav aria-label={l('审计分页','Paginação dos registros')} className="chart-toolbar"><button disabled={result.loading||page<=1} onClick={()=>setPage(v=>v-1)}>{l('上一页','Anterior')}</button><span>{l(`第${page}页 · 共${result.data?.total??0}条`,`Página ${page} · ${result.data?.total??0} registros`)}</span><button disabled={result.loading||!result.data||page*20>=result.data.total} onClick={()=>setPage(v=>v+1)}>{l('下一页','Próxima')}</button></nav>
 </section>;
}
