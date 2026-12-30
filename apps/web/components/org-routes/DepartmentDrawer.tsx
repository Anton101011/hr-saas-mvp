'use client';
import { useEffect, useState } from 'react';
import { Alert, App, Button, DatePicker, Drawer, Form, Input, Select, Space, TreeSelect } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import type { CostCenter } from '@northstar/contracts';
import type { WorkspaceApi } from '../workspace-api';
import { orgTypeIds, orgTypeText, type Snapshot, type SnapshotUnit } from '../organization/types';
import { departmentLeaderPatch, departmentCostCenterPatch } from './department-model';
import { organizationIdentityPatch } from './organization-identity-policy';
import type { OrganizationIdentity } from './organization-identity-types';
import { organizationTypeIssue, organizationParentOptions, type TypeRule } from './organization-type-policy';
import { useLocale } from '../i18n/LocaleProvider';
type Values = { code?:string; legalEntityId?:string|null; operatingUnitId?:string|null; name:string; type:string; parentId?:string; costCenterId?:string; primaryPositionId?:string; actingPositionId?:string; actingValidTo?:Dayjs; effectiveAt?:Dayjs; reason:string };
export function DepartmentDrawer({open,unit,initialParentId,initialType,snapshot,costs,api,typeRules,identities,canReadIdentities=false,canManage=false,canCreate=false,onClose,onSaved}:{open:boolean;unit?:SnapshotUnit;initialParentId?:string;initialType?:string;snapshot:Snapshot;costs:CostCenter[];api:WorkspaceApi;typeRules?:readonly TypeRule[];identities?:OrganizationIdentity[];canReadIdentities?:boolean;canManage?:boolean;canCreate?:boolean;onClose:()=>void;onSaved:()=>void}) {
 const {locale}=useLocale(),l=(zh:string,pt:string)=>locale==='pt-BR'?pt:zh;
 const [form]=Form.useForm<Values>(); const [busy,setBusy]=useState(false); const [error,setError]=useState(''); const {message}=App.useApp();
 const acting=Form.useWatch('actingPositionId',form), selectedType=Form.useWatch('type',form), selectedParent=Form.useWatch('parentId',form);
 const primary = Form.useWatch('primaryPositionId', form);
 const actingEnd = Form.useWatch('actingValidTo', form);
 const notSet=l('未配置','Não configurado');
 const currentHolders = (positionId?: string) => {
  const bindings = snapshot.units.flatMap(item => item.leadership).filter(binding => binding.positionId === positionId);
  if (!bindings.length) return l('当前快照未列出此岗位的任职人。','O retrato atual não lista ocupantes deste cargo.');
  const names = [...new Set(bindings.flatMap(binding => binding.holders.map(holder => `${holder.employeeNo} · ${holder.fullName}`)))];
  return names.length ? `${l('当前任职人：','Ocupantes atuais: ')}${names.join(l('、',', '))}` : l('当前无人任职。','Sem ocupante no momento.');
 };
 const typeIssue=organizationTypeIssue(typeRules,unit,{type:selectedType??unit?.type??'DEPARTMENT',parentId:selectedParent},snapshot.units);
 const typeMessage=l('所选上级或现有下级与组织类型不兼容，请调整类型或上级；最终以生效期间的服务端校验为准。','A unidade superior escolhida ou as subordinadas atuais não são compatíveis com o tipo. Ajuste o tipo ou a unidade superior; a validação final do servidor considera a vigência.');
 useEffect(()=>{ if(!open)return; form.resetFields(); setError(''); form.setFieldsValue(unit?{code:unit.code,name:unit.name,legalEntityId:unit.legalEntityId??undefined,operatingUnitId:unit.operatingUnitId??undefined,type:unit.type,parentId:unit.parentId??undefined,costCenterId:unit.costCenterId??undefined,primaryPositionId:unit.leadership.find(l=>l.kind==='PRIMARY')?.positionId,actingPositionId:unit.leadership.find(l=>l.kind==='ACTING')?.positionId,actingValidTo:unit.leadership.find(l=>l.kind==='ACTING')?.validTo?dayjs(unit.leadership.find(l=>l.kind==='ACTING')!.validTo):undefined}:{type:initialType??'DEPARTMENT',parentId:initialParentId}); },[open,unit,initialParentId,initialType,form]);
 const save=async(values:Values)=>{if(organizationTypeIssue(typeRules,unit,values,snapshot.units)){setError(typeMessage);return;}setBusy(true);setError('');try{
  const dates={...(values.effectiveAt?{effectiveAt:values.effectiveAt.toISOString()}:{}),...(values.actingPositionId&&values.actingValidTo?{actingValidTo:values.actingValidTo.toISOString()}:{})};
  const leaders=unit?departmentLeaderPatch({primaryPositionId:unit.leadership.find(l=>l.kind==='PRIMARY')?.positionId,actingPositionId:unit.leadership.find(l=>l.kind==='ACTING')?.positionId,actingValidTo:unit.leadership.find(l=>l.kind==='ACTING')?.validTo},{primaryPositionId:values.primaryPositionId,actingPositionId:values.actingPositionId,actingValidTo:values.actingPositionId?dates.actingValidTo:null}):{};
  if(unit) await api('/organization/changes','POST',{kind:'ORG',resourceId:unit.id,reason:values.reason,...(dates.effectiveAt?{effectiveAt:dates.effectiveAt}:{}),payload:{name:values.name,type:values.type,parentOrgUnitId:values.parentId??null,...departmentCostCenterPatch(unit.costCenterId,values.costCenterId),...organizationIdentityPatch(unit,values,canReadIdentities&&canManage),...leaders}});
  else await api('/organization/departments','POST',{name:values.name,type:values.type,parentId:values.parentId,costCenterId:values.costCenterId,primaryPositionId:values.primaryPositionId,actingPositionId:values.actingPositionId,...organizationIdentityPatch({},values,canReadIdentities&&canCreate),...dates,reason:values.reason});
  message.success(unit?l('已保存草稿，需管理员审核后生效','Rascunho salvo; entra em vigor após aprovação do administrador'):l('组织单元已创建','Unidade organizacional criada'));onSaved();onClose();
 }catch(reason){setError(reason instanceof Error?reason.message:l('保存失败','Não foi possível salvar'));}finally{setBusy(false);}};
 const positions=snapshot.positions.filter(p=>p.active||p.id===unit?.leadership.find(l=>l.kind==='PRIMARY')?.positionId||p.id===unit?.leadership.find(l=>l.kind==='ACTING')?.positionId).map(p=>({value:p.id,label:`${p.title} · ${p.code}`,disabled:!p.active}));
 return <Drawer title={unit?`${l('维护组织单元','Manter unidade organizacional')} · ${unit.name}`:l('新增组织单元','Nova unidade organizacional')} open={open} onClose={onClose} width={560} destroyOnHidden footer={<Space><Button onClick={onClose}>{l('取消','Cancelar')}</Button><Button type="primary" loading={busy} disabled={Boolean(typeIssue)} onClick={()=>form.submit()}>{unit?l('保存待审核草稿','Salvar rascunho para aprovação'):l('创建组织单元','Criar unidade organizacional')}</Button></Space>}>
  <Alert type="info" showIcon message={l('当前组织资料：新增按生效时间创建，维护变更需管理员审核。','Dados atuais da unidade: novas unidades são criadas na vigência informada; alterações precisam de aprovação do administrador.')} style={{marginBottom:16}}/>{error&&<Alert type="error" showIcon message={error} style={{marginBottom:16}}/>}
  {typeIssue&&<Alert type="warning" showIcon message={typeMessage} style={{marginBottom:16}}/>}
  <Form form={form} name="organization-department" layout="vertical" onFinish={save}>
   <Form.Item label={l('组织编号','Código da unidade')}><Input readOnly value={unit?.code ?? l('保存后由系统生成','Gerado pelo sistema ao salvar')}/></Form.Item>
   <Form.Item label={l('组织名称','Nome da unidade')} name="name" rules={[{required:true,whitespace:true},{max:120}]}><Input maxLength={120}/></Form.Item>
   <Form.Item label={l('组织类型','Tipo de unidade')} name="type" rules={[{required:true}]}><Select options={orgTypeIds.map(value=>({value,label:orgTypeText(value,locale)}))}/></Form.Item>
   <Form.Item label={l('上级组织','Unidade superior')} name="parentId"><TreeSelect allowClear showSearch treeNodeFilterProp="title" treeDataSimpleMode={{id:'value',pId:'pId'}} treeData={organizationParentOptions(snapshot.units,unit,selectedType??unit?.type??'DEPARTMENT',typeRules)} placeholder={l('无上级组织','Sem unidade superior')} style={{width:'100%'}}/></Form.Item>
   <Alert type="info" message={l('归属为显式配置，不从父级继承；法人归属不等同劳动合同雇主或薪酬归属。','Os vínculos são configurados explicitamente e não herdados da unidade superior; a pessoa jurídica aqui não equivale ao empregador do contrato nem à folha.')} style={{marginBottom:16}}/>
   {canReadIdentities&&(unit?canManage:canCreate)?(['legalEntityId','operatingUnitId'] as const).map(field=>{const kind=field==='legalEntityId'?'LEGAL_ENTITY':'OPERATING_UNIT',label=field==='legalEntityId'?l('法人归属','Pessoa jurídica'):l('经营单元归属','Unidade operacional');const options=(identities??[]).filter(item=>item.kind===kind&&item.effectiveVersion?.active).map(item=>({value:item.id,label:`${item.code} · ${item.effectiveVersion!.name}`}));const currentId=unit?.[field],brief=field==='legalEntityId'?unit?.legalEntity:unit?.operatingUnit;if(currentId&&!options.some(option=>option.value===currentId))options.push({value:currentId,label:brief?`${brief.code} · ${brief.name}${l('（当前归属，保持）',' (vínculo atual, mantido)')}`:l('当前归属（保持）','Vínculo atual (mantido)')});return <Form.Item key={field} name={field} label={label}><Select aria-label={label} allowClear showSearch optionFilterProp="label" disabled={!identities||busy} options={options} placeholder={notSet}/></Form.Item>;}):unit&&!unit.contextOnly?<div><p>{l('法人归属：','Pessoa jurídica: ')}{unit.legalEntity?`${unit.legalEntity.code} · ${unit.legalEntity.name} · v${unit.legalEntity.versionNo}`:notSet}</p><p>{l('经营单元归属：','Unidade operacional: ')}{unit.operatingUnit?`${unit.operatingUnit.code} · ${unit.operatingUnit.name} · v${unit.operatingUnit.versionNo}`:notSet}</p></div>:unit?.contextOnly?<p>{l('仅路径，归属资料不可见。','Somente o caminho; os vínculos não são visíveis.')}</p>:null}
   <Form.Item label={l('成本中心','Centro de custo')} name="costCenterId"><Select allowClear showSearch optionFilterProp="label" options={costs.filter(c=>c.active||c.id===unit?.costCenterId).map(c=>({value:c.id,label:`${c.name} · ${c.code}`,disabled:!c.active}))}/></Form.Item>
   <Form.Item label={l('正职负责人岗位','Cargo do líder titular')} name="primaryPositionId" extra={primary ? currentHolders(primary) : l('选择平时负责本部门的岗位。','Escolha o cargo que lidera a unidade normalmente.')}><Select allowClear showSearch optionFilterProp="label" options={positions} placeholder={l('选择岗位，任职人员随岗位确定','Escolha um cargo; o líder é quem o ocupa')}/></Form.Item>
   <Form.Item label={l('代理负责人岗位','Cargo do líder interino')} name="actingPositionId" extra={acting ? [currentHolders(acting), actingEnd && `${l('代理截止：','Interinidade até: ')}${actingEnd.format("YYYY-MM-DD HH:mm")}`].filter(Boolean).join(" ") : l('临时代管时选择，代理到期后恢复正职。','Use para substituição temporária; ao fim, volta o titular.')}><Select allowClear showSearch optionFilterProp="label" options={positions}/></Form.Item>
   {acting&&<Form.Item label={l('代理截止时间','Fim da interinidade')} name="actingValidTo" rules={[{required:true,message:l('请选择代理截止时间','Informe o fim da interinidade')}]}><DatePicker showTime style={{width:'100%'}}/></Form.Item>}
   <Form.Item label={l('生效时间','Vigência')} name="effectiveAt" extra={l('留空使用当前时间','Em branco = agora')}><DatePicker showTime style={{width:'100%'}}/></Form.Item>
   <Form.Item label={l('变更原因','Motivo da alteração')} name="reason" rules={[{required:true,whitespace:true},{min:3,max:500}]}><Input.TextArea rows={3} maxLength={500} showCount/></Form.Item>
  </Form>
 </Drawer>;
}
