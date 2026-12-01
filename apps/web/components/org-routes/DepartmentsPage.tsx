'use client';
import { useMemo, useState, type Key } from 'react';
import { Alert, App, Button, DatePicker, Form, Input, Modal, Space, Table, Tag, Tree, Typography, Skeleton, Empty } from 'antd';
import dayjs from 'dayjs';
import type { CostCenter, OrganizationTypeRulesView } from '@northstar/contracts';
import { useWorkspaceData, type WorkspaceApi } from '../workspace-api';
import type { Snapshot, SnapshotUnit } from '../organization/types';
import { DepartmentDrawer } from './DepartmentDrawer';
import { DepartmentImport, downloadDepartmentWorkbook } from './DepartmentImport';
import type { OrganizationIdentityList } from './organization-identity-types';
import styles from './department-tree.module.css';
import { departmentAsOf } from './department-model';
type DepartmentNode = SnapshotUnit & { key: string; children?: DepartmentNode[] };

export function DepartmentsPage({api,can,canReadIdentities=false,canManage=false,canCreate=false,tree=false,onChanged}:{api:WorkspaceApi;can:(p:string)=>boolean;canReadIdentities?:boolean;canManage?:boolean;canCreate?:boolean;canApprove?:boolean;tree?:boolean;onChanged?:()=>void}) {
 const [date,setDate]=useState(()=>dayjs()),[revision,setRevision]=useState(0),[selected,setSelected]=useState<SnapshotUnit|undefined>(),[drawer,setDrawer]=useState(false),[importOpen,setImportOpen]=useState(false),[revoke,setRevoke]=useState<SnapshotUnit|undefined>(),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [treeExpansion, setTreeExpansion] = useState<{ date: string; keys: Key[] }>();
 const [initialParentId,setInitialParentId]=useState<string>();
 const [initialType,setInitialType]=useState<string>();
 const [form]=Form.useForm<{reason:string}>(); const {message}=App.useApp();
 const asOf=useMemo(()=>departmentAsOf(date.format('YYYY-MM-DD')),[date,revision]);
 const snapshot=useWorkspaceData<Snapshot>(api,can('organization.read')?`/organization/snapshot?asOf=${encodeURIComponent(asOf)}`:null,revision);
 const current=useWorkspaceData<Snapshot>(api,can('organization.read')?'/organization/snapshot':null,revision);
 const costs=useWorkspaceData<CostCenter[]>(api,can('organization.read')?'/cost-centers':null,revision);
 const identities=useWorkspaceData<OrganizationIdentityList>(api,canReadIdentities?'/organization/identities':null,revision);
 const typeRules=useWorkspaceData<OrganizationTypeRulesView>(api,can('organization.read')?'/organization/type-rules':null);
 const historical=!date.isSame(dayjs(),'day'); const units=snapshot.data?.units??[];
 const treeRows = useMemo(() => {
  if (!tree || !snapshot.data) return [];
  const byId = new Map<string, DepartmentNode>(snapshot.data.units.map(unit => [unit.id, { ...unit, key: unit.id }]));
  const roots: DepartmentNode[] = [];
  for (const row of byId.values()) {
   const parent = row.parentId ? byId.get(row.parentId) : undefined;
   if (parent && parent !== row && parent.level < row.level) (parent.children ??= []).push(row);
   else roots.push(row);
  }
  return roots;
 }, [tree,snapshot.data]);
 const treeDate = date.format('YYYY-MM-DD');
 const expandedKeys = treeExpansion?.date === treeDate ? treeExpansion.keys : treeRows.map(row => row.id);
 const expandedIds = new Set(expandedKeys);
 const saved=()=>{setRevision(value=>value+1);onChanged?.();};
 const maintain=(unit:SnapshotUnit)=>{const live=current.data?.units.find(item=>item.id===unit.id);if(!live)return;setInitialParentId(undefined);setSelected(live);setDrawer(true);};
 const deactivate=async({reason}:{reason:string})=>{if(!revoke)return;setBusy(true);setError('');try{await api('/organization/changes','POST',{kind:'ORG',resourceId:revoke.id,reason,payload:{active:false}});message.success('撤销草稿已保存，需管理员审核后生效');setRevoke(undefined);saved();}catch(e){setError(e instanceof Error?e.message:'保存失败');}finally{setBusy(false);}};
 const exportRows=async()=>{setError('');try{await downloadDepartmentWorkbook([['组织名称','组织编码','层级','成本中心','正职','正职负责人岗位','代理','代理负责人岗位','直辖人数','含下级人数'],...units.map(unit=>{const primary=unit.leadership.find(l=>l.kind==='PRIMARY'),acting=unit.leadership.find(l=>l.kind==='ACTING');return [unit.name,unit.code,`L${unit.level}`,unit.costCenter?`${unit.costCenter.name} · ${unit.costCenter.code}`:'',primary?.holders.map(h=>h.fullName).join('、'),primary?.positionTitle,acting?.holders.map(h=>h.fullName).join('、'),acting?.positionTitle,unit.directCount,unit.subtreeCount];})],`组织单元-${date.format('YYYY-MM-DD')}.xlsx`);}catch(e){setError(e instanceof Error?e.message:'导出失败');}};
 if(!can('organization.read'))return <Alert type="warning" message="无组织查看权限"/>;
 return <section aria-label={tree ? "部门结构树" : "组织单元管理"}><Space direction="vertical" size={16} style={{width:'100%'}}>
  <Space wrap style={{width:'100%',justifyContent:'space-between'}}><div><Typography.Title level={2} style={{margin:0}}>{tree ? "部门结构树" : "组织单元"}</Typography.Title><Typography.Text type="secondary">{tree ? "折叠时显示部门总人数，展开时显示直辖人数。" : "组织层级、负责人岗位和人员规模"}</Typography.Text></div><Space wrap><label>查询日期 <DatePicker value={date} allowClear={false} disabledDate={value=>value.isAfter(dayjs(),'day')} onChange={value=>{if(value)setDate(value);}}/></label>{can('organization.create')&&<><Button type="primary" disabled={(tree && historical)||!current.data||!costs.data} onClick={()=>{setInitialParentId(undefined);setInitialType(undefined);setSelected(undefined);setDrawer(true);}}>新增组织单元</Button>{tree && canCreate && <Button disabled={historical || !current.data || !costs.data} onClick={() => { setSelected(undefined); setInitialParentId(undefined); setInitialType('GROUP'); setDrawer(true); }}>新增集团</Button>}<Button disabled={(tree && historical)||!current.data||!costs.data} onClick={()=>setImportOpen(true)}>批量导入 Excel</Button></>}<Button disabled={!snapshot.data} onClick={()=>void exportRows()}>导出</Button></Space></Space>
  {historical&&<Alert type="info" showIcon message="历史预览" description={tree ? "当前为所选日期的只读快照。切回今天即可维护组织。" : "表格展示所选日期的组织快照。维护将打开当前组织资料，变更需管理员审核，不会直接修改历史记录。"}/>}
  {[snapshot.error,current.error,costs.error,identities.error,error].filter(Boolean).map((item,index)=><Alert key={index} type="error" showIcon message={item}/>)}
  {tree ? <div className={styles.canvas}>
   {snapshot.loading ? <Skeleton active /> : treeRows.length === 0 ? <Empty description="暂无组织单元" /> :
    <Tree<DepartmentNode>
     key={asOf}
     showLine blockNode selectable={false}
     fieldNames={{ key: 'id', title: 'name', children: 'children' }}
     expandedKeys={expandedKeys}
     onExpand={keys => setTreeExpansion({ date: treeDate, keys })}
     treeData={treeRows}
     titleRender={unit => {
      const live = current.data?.units.find(item => item.id === unit.id);
      const editable = !historical && !unit.contextOnly && !!live && !!costs.data;
      const folded = !!unit.children?.length && !expandedIds.has(unit.id);
      const count = folded ? unit.subtreeCount : unit.directCount;
      return <div className={styles.node}>
       {!unit.contextOnly && unit.type === 'COMPANY' && unit.legalEntity && <span className={styles.entity}>
        <span className={styles.entityLabel}>公司主体</span>
        <span>{unit.legalEntity.name}</span>
       </span>}
       <span className={styles.name}>{unit.type === 'GROUP' && <Tag color="geekblue">集团</Tag>}{unit.name}{!unit.active && <Tag>已停用</Tag>}</span>
       <span className={styles.count}>{folded ? '含下级' : '直辖'} {count == null ? '—' : `${count} 人`}</span>
       {!unit.contextOnly && unit.leadership.map(leader => <Space key={leader.id} size={4} wrap>
        <Typography.Text type="secondary">{({ PRIMARY: '正职', DEPUTY: '副职', ACTING: '代理' } as Record<string, string>)[leader.kind] ?? '负责人'}</Typography.Text>
        {leader.holders.length === 0 && <Typography.Text type="secondary">空缺</Typography.Text>}
        {leader.holders.map(holder => <Typography.Text key={holder.id} type={holder.status === 'SEPARATED' ? 'danger' : undefined}>
         {holder.employeeNo} · {holder.fullName}{holder.status === 'SEPARATED' ? '（已离职）' : ''}
        </Typography.Text>)}
       </Space>)}
       {editable && (canManage || (canCreate && live?.active)) && <Space wrap size={4} className={styles.actions}>
        {canManage && <Button type="link" size="small" aria-label={`维护 ${unit.name}`} onClick={()=>maintain(unit)}>维护</Button>}
        {canCreate && live?.active && <Button type="link" size="small" aria-label={`为 ${unit.name} 新增下级`} onClick={()=>{setSelected(undefined);setInitialParentId(unit.id);setInitialType(unit.type === 'GROUP' ? 'COMPANY' : undefined);setDrawer(true);}}>新增下级</Button>}
       </Space>}
      </div>;
     }}
    />}
  </div> : <Table<SnapshotUnit> rowKey="id" loading={snapshot.loading} dataSource={units} pagination={{pageSize:20,showSizeChanger:true,showTotal:total=>`共 ${total} 个组织单元`}} scroll={{x:1300}} columns={[
   {title:'组织名称',dataIndex:'name',fixed:'left',width:180,render:(value,unit)=><Space direction="vertical" size={0}><Typography.Text strong>{value}</Typography.Text>{!unit.active&&<Tag>已撤销</Tag>}</Space>},
   {title:'类型',dataIndex:'type',width:120,render:(value: string)=>({ COMPANY:'公司', BUSINESS_UNIT:'BU', BUSINESS_DIVISION:'事业部', DEPARTMENT:'部门', TEAM:'团队', OTHER:'其他' } as Record<string,string>)[value] ?? value},
   {title:'组织编码',dataIndex:'code',width:130},{title:'层级',dataIndex:'level',width:70,render:value=>`L${value}`},
   {title:'成本中心',width:180,render:(_,unit)=>unit.costCenter?`${unit.costCenter.name} · ${unit.costCenter.code}`:'—'},
   ...(['PRIMARY','ACTING'] as const).map(kind=>({title:kind==='PRIMARY'?'正职负责人 / 岗位':'代理负责人 / 岗位',width:200,render:(_:unknown,unit:SnapshotUnit)=>{const leader=unit.leadership.find(item=>item.kind===kind);return leader?<Space direction="vertical" size={0}><span>{leader.holders.length?leader.holders.map(h=>h.fullName).join('、'):'岗位空缺'}</span><Typography.Text type="secondary">{leader.positionTitle} · {leader.positionId}</Typography.Text>{kind==='ACTING'&&leader.validTo&&<Typography.Text type="secondary">截至 {dayjs(leader.validTo).format('YYYY-MM-DD HH:mm')}</Typography.Text>}</Space>:'—';}})),
   {title:'直辖人数',dataIndex:'directCount',width:100,render:(value:number|null)=>value??'—'},{title:'含下级人数',dataIndex:'subtreeCount',width:110,render:(value:number|null)=>value??'—'},
   {title:'操作',fixed:'right',width:150,render:(_,unit)=>{const live=current.data?.units.find(item=>item.id===unit.id);return (!tree || !historical) && can('organization.update')?<Space><Button size="small" disabled={Boolean(unit.contextOnly)||!live||!costs.data} onClick={()=>maintain(unit)}>维护</Button><Button size="small" danger disabled={Boolean(unit.contextOnly)||!live?.active} onClick={()=>{setError('');form.resetFields();setRevoke(live);}}>撤销</Button></Space>:<Typography.Text type="secondary">仅查看</Typography.Text>;}}
  ]}/>}
 </Space>
 {current.data&&<><DepartmentDrawer open={drawer} unit={selected} initialParentId={initialParentId} initialType={initialType} snapshot={current.data} costs={costs.data??[]} api={api} typeRules={typeRules.data?.rules} identities={identities.data?.items} canReadIdentities={canReadIdentities} canManage={canManage} canCreate={canCreate} onClose={()=>setDrawer(false)} onSaved={saved}/><DepartmentImport open={importOpen} api={api} existingCodes={current.data.units.map(unit=>unit.code)} costCenterCodes={(costs.data??[]).filter(cost=>cost.active).map(cost=>cost.code)} onClose={()=>setImportOpen(false)} onSaved={saved}/></>}
 <Modal title={`撤销组织单元 · ${revoke?.name??''}`} open={Boolean(revoke)} onCancel={()=>setRevoke(undefined)} confirmLoading={busy} okText="保存撤销草稿" onOk={()=>form.submit()}><Alert type="warning" showIcon message="撤销为停用组织单元，需管理员审核。" description="系统会校验下级组织、岗位和人员等依赖；存在依赖时可能无法撤销。组织历史将保留。" style={{marginBottom:16}}/>{error&&<Alert type="error" message={error}/>}<Form form={form} layout="vertical" onFinish={deactivate}><Form.Item label="撤销原因" name="reason" rules={[{required:true,whitespace:true},{min:3,max:500}]}><Input.TextArea rows={3} maxLength={500}/></Form.Item></Form></Modal>
 </section>;
}
