'use client';
import { useState } from 'react';
import { Select } from 'antd';
import type { CostCenter } from '@northstar/contracts';
import type { WorkspaceApi } from '../workspace-api';
import { formData } from '../workspace-api';
import type { Snapshot } from '../organization/types';
import type { Write } from '../organization/OrganizationChanges';
import { OrganizationCorrection } from '../organization/OrganizationCorrection';
import { CapacityView } from '../organization/CapacityView';
import { useLocale } from '../i18n/LocaleProvider';
export function OrganizationUnitSettings({snapshot,costs,api,revision,write,busy,canUpdate}:{snapshot:Snapshot|null;costs:CostCenter[];api:WorkspaceApi;revision:number;write:Write;busy:boolean;canUpdate:boolean}){
 const {locale}=useLocale(),l=(zh:string,pt:string)=>locale==='pt-BR'?pt:zh;
 const [selected,setSelected]=useState('');const unit=snapshot?.units.find(u=>u.id===selected);
 return <section className="panel"><h2>{l('组织历史与编制','Histórico e quadro da unidade')}</h2><label>{l('选择组织','Selecione a unidade')}<Select aria-label={l('编制配置组织','Unidade para configurar o quadro')} style={{width:'100%',maxWidth:480}} value={selected||undefined} onChange={setSelected} options={snapshot?.units.map(u=>({value:u.id,label:`${u.name} · ${u.code}`}))}/></label>
 {unit&&<><div className="budget-grid"><CapacityView label={l('直属编制 DIRECT','Quadro direto DIRECT')} value={unit.capacity.direct}/><CapacityView label={l('含下级编制 SUBTREE','Quadro com subordinadas SUBTREE')} value={unit.capacity.subtree}/></div>{canUpdate&&<><OrganizationCorrection unit={unit} units={snapshot?.units??[]} costs={costs} api={api} revision={revision} write={write} busy={busy}/><details><summary>{l('组织编制调整草稿','Rascunho de ajuste do quadro')}</summary><form className="form-grid" onSubmit={event=>{const data=formData(event);void write('/organization/changes',{kind:'ORG_CAPACITY',resourceId:unit.id,reason:data.reason,...(data.effectiveAt?{effectiveAt:new Date(String(data.effectiveAt)).toISOString()}:{}),payload:{scope:data.scope,approvedHc:Number(data.approvedHc),approvedFte:Number(data.approvedFte)}});}}><label>{l('编制范围','Escopo do quadro')}<select name="scope"><option value="DIRECT">{l('直属','Direto')}</option><option value="SUBTREE">{l('含下级','Com subordinadas')}</option></select></label><label>{l('核定HC','HC aprovado')}<input name="approvedHc" type="number" min={0} max={10000} required/></label><label>{l('核定FTE','FTE aprovado')}<input name="approvedFte" type="number" step="0.001" min={0} max={10000} required/></label><label>{l('生效时间','Vigência')}<input name="effectiveAt" type="datetime-local"/></label><label>{l('调整原因','Motivo do ajuste')}<input name="reason" minLength={3} maxLength={500} required/></label><button disabled={busy} className="primary">{l('保存组织编制草稿','Salvar rascunho do quadro')}</button></form></details></>}</>}
 </section>;
}
