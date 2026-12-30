'use client';
import { useState } from 'react';
import { Popconfirm } from 'antd';
import type { BlacklistEntry, BlacklistPage } from '@northstar/contracts';
import { formData, useWorkspaceData, type WorkspaceApi } from './workspace-api';
import { blacklistFormInput } from './blacklist-form';
import { useLocale } from './i18n/LocaleProvider';

export function Blacklist({api,canRead,canManage}:{api:WorkspaceApi;canRead:boolean;canManage:boolean}){
 const {locale}=useLocale(),l=(zh:string,pt:string)=>locale==='pt-BR'?pt:zh;
 const [page,setPage]=useState(1),[status,setStatus]=useState(''),[search,setSearch]=useState('');
 const [revision,setRevision]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const result=useWorkspaceData<BlacklistPage>(api,canRead?`/blacklist?page=${page}&pageSize=20${status?`&status=${status}`:''}${search?`&search=${encodeURIComponent(search)}`:''}`:null,revision);
 const act=async(work:()=>Promise<unknown>,success:string)=>{if(busy)return;setBusy(true);setError('');setMessage('');try{await work();setRevision(v=>v+1);setMessage(success);}catch(e){setError(e instanceof Error?e.message:l('操作失败','Falha na operação'));}finally{setBusy(false);}};
 const revoke=(entry:BlacklistEntry)=>act(()=>api(`/blacklist/${entry.id}/revoke`,'POST',{expectedVersion:entry.version}),l('记录已撤销，原始原因和历史已保留。','Registro revogado. O motivo original e o histórico foram preservados.'));
 const subjects:Record<string,string>={CANDIDATE:l('候选人','Candidato'),FORMER_EMPLOYEE:l('离职员工','Ex-colaborador'),OTHER:l('其他','Outro')};
 if(!canRead&&!canManage)return <p role="alert" className="notice">{l('黑名单维护需要相应权限的总部数据范围授权。','A manutenção da lista de bloqueio exige a permissão correspondente no escopo da sede.')}</p>;
 return <section className="panel" aria-label={l('黑名单管理','Gestão da lista de bloqueio')}>
  <div className="panel-heading"><h2>{l('黑名单管理','Lista de bloqueio')}</h2><button disabled={busy||result.loading} onClick={()=>{setError('');setRevision(v=>v+1);}}>{l('刷新黑名单','Atualizar lista')}</button></div>
  <p className="muted">{l('仅按明确的联系信息匹配候选人、Offer和建档，不按姓名判断。截止日期包含公司业务日；撤销保留历史。','A correspondência com candidatos, propostas e cadastros considera apenas informações de contato explícitas, nunca o nome. A data de validade inclui o dia indicado; a revogação preserva o histórico.')}</p>
  {(error||result.error)&&<p role="alert" className="notice">{error||result.error}</p>}{message&&<p role="status">{message}</p>}
  {canManage&&<details><summary>{l('新增黑名单记录','Adicionar registro à lista')}</summary><form className="form-grid" aria-label={l('新增黑名单','Novo registro de bloqueio')} onSubmit={event=>{const data=formData(event),form=event.currentTarget;void act(async()=>{await api('/blacklist','POST',blacklistFormInput(data,locale));form.reset();},l('记录已保存，招聘与建档会复核联系信息。','Registro salvo. Recrutamento e cadastro verificarão as informações de contato.'));}}>
   <label>{l('姓名','Nome')}<input name="fullName" required maxLength={120}/></label><label>{l('对象类型','Tipo de pessoa')}<select name="subjectType" aria-label={l('黑名单对象类型','Tipo de pessoa na lista')}><option value="CANDIDATE">{l('候选人','Candidato')}</option><option value="FORMER_EMPLOYEE">{l('离职员工','Ex-colaborador')}</option><option value="OTHER">{l('其他','Outro')}</option></select></label>
   <label>{l('联系电话','Telefone')}<input name="phone" maxLength={64} autoComplete="off"/></label><label>{l('联系邮箱','E-mail')}<input name="email" type="email" maxLength={254} autoComplete="off"/></label>
   <label>{l('截止日期（含当日）','Válido até (inclusive)')}<input name="expiresOn" type="date"/></label><label>{l('记录原因','Motivo')}<textarea name="reason" required maxLength={1000} rows={3}/></label><button className="primary" disabled={busy}>{l('保存黑名单记录','Salvar registro')}</button>
  </form></details>}
  {canRead? <>
   <form className="inline-form" onSubmit={event=>{const data=formData(event);setSearch(String(data.search??'').trim());setPage(1);}}><label>{l('搜索姓名或联系信息','Buscar nome ou contato')}<input name="search" maxLength={100}/></label><label>{l('记录状态','Status do registro')}<select aria-label={l('黑名单状态','Status da lista')} value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="">{l('全部','Todos')}</option><option value="ACTIVE">{l('未撤销','Ativo')}</option><option value="REVOKED">{l('已撤销','Revogado')}</option></select></label><button disabled={busy}>{l('查询黑名单','Buscar registros')}</button></form>
   {result.loading&&<p role="status">{l('正在读取黑名单…','Carregando lista…')}</p>}
   {result.data?.items.map(entry=><article className="budget-card" key={entry.id} style={{overflowWrap:'anywhere'}}>
    <h3>{entry.fullName} · {subjects[entry.subjectType]}</h3><p>{entry.status==='REVOKED'?l('已撤销','Revogado'):entry.effective?l('当前生效','Ativo agora'):l('已过期','Expirado')} · {l(`版本 ${entry.version}`,`Versão ${entry.version}`)} · {l('截止','Válido até')} {entry.expiresOn??l('长期有效','Sem prazo')}</p>
    <p>{entry.phone??l('未提供电话','Telefone não informado')} · {entry.email??l('未提供邮箱','E-mail não informado')}</p><p style={{whiteSpace:'pre-wrap'}}>{entry.reason}</p>
    <p className="muted">{l('创建于','Criado em')} {new Date(entry.createdAt).toLocaleString(locale)}{entry.revokedAt?` · ${l('撤销于','Revogado em')} ${new Date(entry.revokedAt).toLocaleString(locale)}`:''}</p>
    {canManage&&entry.status==='ACTIVE'&&<Popconfirm title={l('确认撤销这条记录？','Revogar este registro?')} description={l(`${entry.fullName} 的记录将停止拦截，历史与原因会保留。`,`O registro de ${entry.fullName} deixará de bloquear; o motivo e o histórico serão mantidos.`)} okText={l('确认撤销','Revogar')} cancelText={l('取消','Cancelar')} onConfirm={()=>revoke(entry)}><button disabled={busy}>{l('撤销记录','Revogar registro')}</button></Popconfirm>}
   </article>)}
   {result.data?.items.length===0&&<p className="empty">{l('当前条件下暂无黑名单记录。','Nenhum registro encontrado para estes filtros.')}</p>}
   <nav aria-label={l('黑名单分页','Paginação da lista')} className="chart-toolbar"><button disabled={busy||result.loading||page<=1} onClick={()=>setPage(v=>v-1)}>{l('上一页','Anterior')}</button><span>{l(`第${page}页 · 共${result.data?.total??0}条`,`Página ${page} · ${result.data?.total??0} registros`)}</span><button disabled={busy||result.loading||!result.data||page*20>=result.data.total} onClick={()=>setPage(v=>v+1)}>{l('下一页','Próxima')}</button></nav>
  </>:<p className="notice">{l('当前账号可新增记录，未获总部黑名单查看权限。','A conta pode adicionar registros, mas não tem permissão da sede para consultar a lista.')}</p>}
 </section>;
}
