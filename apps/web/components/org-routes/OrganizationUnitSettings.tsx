'use client';
import { useState } from 'react';
import { Select } from 'antd';
import type { CostCenter } from '@northstar/contracts';
import type { WorkspaceApi } from '../workspace-api';
import { formData } from '../workspace-api';
import type { Snapshot, SnapshotUnit } from '../organization/types';
import type { Write } from '../organization/OrganizationChanges';
import { OrganizationCorrection } from '../organization/OrganizationCorrection';
import { CapacityView } from '../organization/CapacityView';
export function OrganizationUnitSettings({snapshot,costs,api,revision,write,busy,canUpdate}:{snapshot:Snapshot|null;costs:CostCenter[];api:WorkspaceApi;revision:number;write:Write;busy:boolean;canUpdate:boolean}){
 const [selected,setSelected]=useState('');const unit=snapshot?.units.find(u=>u.id===selected);
 return <section className="panel"><h2>组织历史与编制</h2><label>选择组织<Select aria-label="编制配置组织" style={{width:'100%',maxWidth:480}} value={selected||undefined} onChange={setSelected} options={snapshot?.units.map(u=>({value:u.id,label:`${u.name} · ${u.code}`}))}/></label>
 {unit&&<><div className="budget-grid"><CapacityView label="直属编制 DIRECT" value={unit.capacity.direct}/><CapacityView label="含下级编制 SUBTREE" value={unit.capacity.subtree}/></div>{canUpdate&&<><OrganizationCorrection unit={unit} units={snapshot?.units??[]} costs={costs} api={api} revision={revision} write={write} busy={busy}/><details><summary>组织编制调整草稿</summary><form className="form-grid" onSubmit={event=>{const data=formData(event);void write('/organization/changes',{kind:'ORG_CAPACITY',resourceId:unit.id,reason:data.reason,...(data.effectiveAt?{effectiveAt:new Date(String(data.effectiveAt)).toISOString()}:{}),payload:{scope:data.scope,approvedHc:Number(data.approvedHc),approvedFte:Number(data.approvedFte)}});}}><label>编制范围<select name="scope"><option value="DIRECT">直属</option><option value="SUBTREE">含下级</option></select></label><label>核定HC<input name="approvedHc" type="number" min={0} max={10000} required/></label><label>核定FTE<input name="approvedFte" type="number" step="0.001" min={0} max={10000} required/></label><label>生效时间<input name="effectiveAt" type="datetime-local"/></label><label>调整原因<input name="reason" minLength={3} maxLength={500} required/></label><button disabled={busy} className="primary">保存组织编制草稿</button></form></details></>}</>}
 </section>;
}
