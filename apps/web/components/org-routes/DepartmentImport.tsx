'use client';
import { useRef, useState } from 'react';
import { Alert, App, Button, Input, Modal, Space, Table, Typography, Upload } from 'antd';
import type { WorkspaceApi } from '../workspace-api';
import { parseDepartmentRows, type DepartmentPreview } from './department-model';
export async function downloadDepartmentWorkbook(rows: unknown[][], filename: string) {
 const {default:writeXlsx}=await import('write-excel-file/browser');
 await writeXlsx(rows.map(row=>row.map(value=>({value:typeof value==='number'?value:String(value??''),type:typeof value==='number'?Number:String})))).toFile(filename);
}
export function DepartmentImport({open,api,existingCodes,costCenterCodes,onClose,onSaved}:{open:boolean;api:WorkspaceApi;existingCodes:string[];costCenterCodes:string[];onClose:()=>void;onSaved:()=>void}) {
 const [rows,setRows]=useState<DepartmentPreview[]>([]),[reason,setReason]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[reading,setReading]=useState(false); const generation=useRef(0); const {message}=App.useApp();
 const close=()=>{generation.current++;setRows([]);setReason('');setError('');setReading(false);onClose();};
 const read=async(file:File)=>{const version=++generation.current;setRows([]);setError('');if(file.size>2*1024*1024){setError('文件不得超过 2 MB');return;}setReading(true);try{const {readSheet}=await import('read-excel-file/browser');const matrix=await readSheet(file);if(version===generation.current)setRows(parseDepartmentRows(matrix,existingCodes,costCenterCodes));}catch(e){if(version===generation.current)setError(e instanceof Error?e.message:'无法读取 Excel');}finally{if(version===generation.current)setReading(false);}};
 const confirm=async()=>{if(!rows.length||rows.some(row=>row.errors.length)||reason.trim().length<3)return;setBusy(true);setError('');try{await api('/organization/departments/import','POST',{rows:rows.map(item=>item.row),reason:reason.trim()});message.success(`已创建 ${rows.length} 个组织单元`);onSaved();close();}catch(e){setError(e instanceof Error?e.message:'导入失败');}finally{setBusy(false);}};
 return <Modal title="批量导入组织单元" open={open} width={960} onCancel={close} destroyOnHidden footer={<Space><Button disabled={busy} onClick={close}>取消</Button><Button type="primary" loading={busy} disabled={reading||!rows.length||rows.some(row=>row.errors.length>0)||reason.trim().length<3} onClick={()=>void confirm()}>确认整批导入</Button></Space>}>
  <Space direction="vertical" size={16} style={{width:'100%'}}>
   <Alert type="info" showIcon message="先本地预览校验，再整批提交；任一行失败不会写入。每次最多 200 行 / 2 MB。" description="支持组织编码、组织名称、上级编码、类型、成本中心编码、生效时间；也支持对应英文表头。导入后按生效时间创建组织单元。"/>
   <Space wrap><Upload accept=".xlsx" showUploadList={false} disabled={busy||reading} beforeUpload={file=>{void read(file);return false;}}><Button loading={reading}>选择 Excel 文件</Button></Upload><Button onClick={()=>void downloadDepartmentWorkbook([['组织编码','组织名称','上级编码','类型','成本中心编码','生效时间']],'组织导入模板.xlsx').catch(e=>setError(e.message))}>下载空白模板</Button></Space>
   {error&&<Alert type="error" message={error} showIcon/>}
   {rows.length>0&&<><Typography.Text>预览 {rows.length} 行 · {rows.filter(row=>row.errors.length).length} 行需修正</Typography.Text><Table<DepartmentPreview> size="small" dataSource={rows} rowKey="key" pagination={{pageSize:10}} scroll={{x:860}} columns={[{title:'Excel 行',dataIndex:'key',width:80},{title:'组织编码',render:(_,item)=>item.row.code},{title:'组织名称',render:(_,item)=>item.row.name},{title:'上级编码',render:(_,item)=>item.row.parentCode||'—'},{title:'类型',render:(_,item)=>item.row.type},{title:'校验结果',width:260,render:(_,item)=>item.errors.length?<Typography.Text type="danger">{item.errors.join('；')}</Typography.Text>:'通过'}]}/></>}
   <label htmlFor="department-import-reason">导入原因（至少 3 字）</label><Input.TextArea id="department-import-reason" value={reason} onChange={event=>setReason(event.target.value)} maxLength={500} rows={2}/>
  </Space>
 </Modal>;
}
