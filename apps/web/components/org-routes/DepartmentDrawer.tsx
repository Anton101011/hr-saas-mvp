'use client';
import { useEffect, useState } from 'react';
import { Alert, App, Button, DatePicker, Drawer, Form, Input, Select, Space, TreeSelect } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import type { CostCenter } from '@northstar/contracts';
import type { WorkspaceApi } from '../workspace-api';
import { orgTypes, type Snapshot, type SnapshotUnit } from '../organization/types';
import { departmentLeaderPatch, departmentCostCenterPatch } from './department-model';
import { organizationIdentityPatch } from './organization-identity-policy';
import type { OrganizationIdentity } from './organization-identity-types';
import { organizationTypeIssue, organizationParentOptions, type TypeRule } from './organization-type-policy';
type Values = { code?:string; legalEntityId?:string|null; operatingUnitId?:string|null; name:string; type:string; parentId?:string; costCenterId?:string; primaryPositionId?:string; actingPositionId?:string; actingValidTo?:Dayjs; effectiveAt?:Dayjs; reason:string };
export function DepartmentDrawer({open,unit,initialParentId,initialType,snapshot,costs,api,typeRules,identities,canReadIdentities=false,canManage=false,canCreate=false,onClose,onSaved}:{open:boolean;unit?:SnapshotUnit;initialParentId?:string;initialType?:string;snapshot:Snapshot;costs:CostCenter[];api:WorkspaceApi;typeRules?:readonly TypeRule[];identities?:OrganizationIdentity[];canReadIdentities?:boolean;canManage?:boolean;canCreate?:boolean;onClose:()=>void;onSaved:()=>void}) {
 const [form]=Form.useForm<Values>(); const [busy,setBusy]=useState(false); const [error,setError]=useState(''); const {message}=App.useApp();
 const acting=Form.useWatch('actingPositionId',form), selectedType=Form.useWatch('type',form), selectedParent=Form.useWatch('parentId',form);
 const primary = Form.useWatch('primaryPositionId', form);
 const actingEnd = Form.useWatch('actingValidTo', form);
 const currentHolders = (positionId?: string) => {
  const bindings = snapshot.units.flatMap(item => item.leadership).filter(binding => binding.positionId === positionId);
  if (!bindings.length) return '当前快照未列出此岗位的任职人。';
  const names = [...new Set(bindings.flatMap(binding => binding.holders.map(holder => `${holder.employeeNo} · ${holder.fullName}`)))];
  return names.length ? `当前任职人：${names.join('、')}` : '当前无人任职。';
 };
 const typeIssue=organizationTypeIssue(typeRules,unit,{type:selectedType??unit?.type??'DEPARTMENT',parentId:selectedParent},snapshot.units);
 const typeMessage='所选上级或现有下级与组织类型不兼容，请调整类型或上级；最终以生效期间的服务端校验为准。';
 useEffect(()=>{ if(!open)return; form.resetFields(); setError(''); form.setFieldsValue(unit?{code:unit.code,name:unit.name,legalEntityId:unit.legalEntityId??undefined,operatingUnitId:unit.operatingUnitId??undefined,type:unit.type,parentId:unit.parentId??undefined,costCenterId:unit.costCenterId??undefined,primaryPositionId:unit.leadership.find(l=>l.kind==='PRIMARY')?.positionId,actingPositionId:unit.leadership.find(l=>l.kind==='ACTING')?.positionId,actingValidTo:unit.leadership.find(l=>l.kind==='ACTING')?.validTo?dayjs(unit.leadership.find(l=>l.kind==='ACTING')!.validTo):undefined}:{type:initialType??'DEPARTMENT',parentId:initialParentId}); },[open,unit,initialParentId,initialType,form]);
 const save=async(values:Values)=>{if(organizationTypeIssue(typeRules,unit,values,snapshot.units)){setError(typeMessage);return;}setBusy(true);setError('');try{
  const dates={...(values.effectiveAt?{effectiveAt:values.effectiveAt.toISOString()}:{}),...(values.actingPositionId&&values.actingValidTo?{actingValidTo:values.actingValidTo.toISOString()}:{})};
  const leaders=unit?departmentLeaderPatch({primaryPositionId:unit.leadership.find(l=>l.kind==='PRIMARY')?.positionId,actingPositionId:unit.leadership.find(l=>l.kind==='ACTING')?.positionId,actingValidTo:unit.leadership.find(l=>l.kind==='ACTING')?.validTo},{primaryPositionId:values.primaryPositionId,actingPositionId:values.actingPositionId,actingValidTo:values.actingPositionId?dates.actingValidTo:null}):{};
  if(unit) await api('/organization/changes','POST',{kind:'ORG',resourceId:unit.id,reason:values.reason,...(dates.effectiveAt?{effectiveAt:dates.effectiveAt}:{}),payload:{name:values.name,type:values.type,parentOrgUnitId:values.parentId??null,...departmentCostCenterPatch(unit.costCenterId,values.costCenterId),...organizationIdentityPatch(unit,values,canReadIdentities&&canManage),...leaders}});
  else await api('/organization/departments','POST',{name:values.name,type:values.type,parentId:values.parentId,costCenterId:values.costCenterId,primaryPositionId:values.primaryPositionId,actingPositionId:values.actingPositionId,...organizationIdentityPatch({},values,canReadIdentities&&canCreate),...dates,reason:values.reason});
  message.success(unit?'已保存草稿，需管理员审核后生效':'组织单元已创建');onSaved();onClose();
 }catch(reason){setError(reason instanceof Error?reason.message:'保存失败');}finally{setBusy(false);}};
 const positions=snapshot.positions.filter(p=>p.active||p.id===unit?.leadership.find(l=>l.kind==='PRIMARY')?.positionId||p.id===unit?.leadership.find(l=>l.kind==='ACTING')?.positionId).map(p=>({value:p.id,label:`${p.title} · ${p.code}`,disabled:!p.active}));
 return <Drawer title={unit?`维护组织单元 · ${unit.name}`:'新增组织单元'} open={open} onClose={onClose} width={560} destroyOnHidden footer={<Space><Button onClick={onClose}>取消</Button><Button type="primary" loading={busy} disabled={Boolean(typeIssue)} onClick={()=>form.submit()}>{unit?'保存待审核草稿':'创建组织单元'}</Button></Space>}>
  <Alert type="info" showIcon message="当前组织资料：新增按生效时间创建，维护变更需管理员审核。" style={{marginBottom:16}}/>{error&&<Alert type="error" showIcon message={error} style={{marginBottom:16}}/>}
  {typeIssue&&<Alert type="warning" showIcon message={typeMessage} style={{marginBottom:16}}/>}
  <Form form={form} name="organization-department" layout="vertical" onFinish={save}>
   <Form.Item label="组织编号"><Input readOnly value={unit?.code ?? '保存后由系统生成'}/></Form.Item>
   <Form.Item label="组织名称" name="name" rules={[{required:true,whitespace:true},{max:120}]}><Input maxLength={120}/></Form.Item>
   <Form.Item label="组织类型" name="type" rules={[{required:true}]}><Select options={orgTypes.map(([value,label])=>({value,label}))}/></Form.Item>
   <Form.Item label="上级组织" name="parentId"><TreeSelect allowClear showSearch treeNodeFilterProp="title" treeDataSimpleMode={{id:'value',pId:'pId'}} treeData={organizationParentOptions(snapshot.units,unit,selectedType??unit?.type??'DEPARTMENT',typeRules)} placeholder="无上级组织" style={{width:'100%'}}/></Form.Item>
   <Alert type="info" message="归属为显式配置，不从父级继承；法人归属不等同劳动合同雇主或薪酬归属。" style={{marginBottom:16}}/>
   {canReadIdentities&&(unit?canManage:canCreate)?(['legalEntityId','operatingUnitId'] as const).map(field=>{const kind=field==='legalEntityId'?'LEGAL_ENTITY':'OPERATING_UNIT',label=field==='legalEntityId'?'法人归属':'经营单元归属';const options=(identities??[]).filter(item=>item.kind===kind&&item.effectiveVersion?.active).map(item=>({value:item.id,label:`${item.code} · ${item.effectiveVersion!.name}`}));const currentId=unit?.[field],brief=field==='legalEntityId'?unit?.legalEntity:unit?.operatingUnit;if(currentId&&!options.some(option=>option.value===currentId))options.push({value:currentId,label:brief?`${brief.code} · ${brief.name}（当前归属，保持）`:'当前归属（保持）'});return <Form.Item key={field} name={field} label={label}><Select aria-label={label} allowClear showSearch optionFilterProp="label" disabled={!identities||busy} options={options} placeholder="未配置"/></Form.Item>;}):unit&&!unit.contextOnly?<div><p>法人归属：{unit.legalEntity?`${unit.legalEntity.code} · ${unit.legalEntity.name} · v${unit.legalEntity.versionNo}`:'未配置'}</p><p>经营单元归属：{unit.operatingUnit?`${unit.operatingUnit.code} · ${unit.operatingUnit.name} · v${unit.operatingUnit.versionNo}`:'未配置'}</p></div>:unit?.contextOnly?<p>仅路径，归属资料不可见。</p>:null}
   <Form.Item label="成本中心" name="costCenterId"><Select allowClear showSearch optionFilterProp="label" options={costs.filter(c=>c.active||c.id===unit?.costCenterId).map(c=>({value:c.id,label:`${c.name} · ${c.code}`,disabled:!c.active}))}/></Form.Item>
   <Form.Item label="正职负责人岗位" name="primaryPositionId" extra={primary ? currentHolders(primary) : "选择平时负责本部门的岗位。"}><Select allowClear showSearch optionFilterProp="label" options={positions} placeholder="选择岗位，任职人员随岗位确定"/></Form.Item>
   <Form.Item label="代理负责人岗位" name="actingPositionId" extra={acting ? [currentHolders(acting), actingEnd && `代理截止：${actingEnd.format("YYYY-MM-DD HH:mm")}`].filter(Boolean).join(" ") : "临时代管时选择，代理到期后恢复正职。"}><Select allowClear showSearch optionFilterProp="label" options={positions}/></Form.Item>
   {acting&&<Form.Item label="代理截止时间" name="actingValidTo" rules={[{required:true,message:'请选择代理截止时间'}]}><DatePicker showTime style={{width:'100%'}}/></Form.Item>}
   <Form.Item label="生效时间" name="effectiveAt" extra="留空使用当前时间"><DatePicker showTime style={{width:'100%'}}/></Form.Item>
   <Form.Item label="变更原因" name="reason" rules={[{required:true,whitespace:true},{min:3,max:500}]}><Input.TextArea rows={3} maxLength={500} showCount/></Form.Item>
  </Form>
 </Drawer>;
}
