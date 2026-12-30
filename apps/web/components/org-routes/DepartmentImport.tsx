'use client';
import { useRef, useState } from 'react';
import { Alert, App, Button, Input, Modal, Space, Table, Typography, Upload } from 'antd';
import type { WorkspaceApi } from '../workspace-api';
import { departmentTemplateHeaders, parseDepartmentRows, type DepartmentPreview } from './department-model';
import { useLocale } from '../i18n/LocaleProvider';
export async function downloadDepartmentWorkbook(rows: unknown[][], filename: string) {
 const {default:writeXlsx}=await import('write-excel-file/browser');
 await writeXlsx(rows.map(row=>row.map(value=>({value:typeof value==='number'?value:String(value??''),type:typeof value==='number'?Number:String})))).toFile(filename);
}
export function DepartmentImport({open,api,existingCodes,costCenterCodes,onClose,onSaved}:{open:boolean;api:WorkspaceApi;existingCodes:string[];costCenterCodes:string[];onClose:()=>void;onSaved:()=>void}) {
 const {locale}=useLocale(),l=(zh:string,pt:string)=>locale==='pt-BR'?pt:zh;
 const [rows,setRows]=useState<DepartmentPreview[]>([]),[reason,setReason]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[reading,setReading]=useState(false); const generation=useRef(0); const {message}=App.useApp();
 const close=()=>{generation.current++;setRows([]);setReason('');setError('');setReading(false);onClose();};
 const read=async(file:File)=>{const version=++generation.current;setRows([]);setError('');if(file.size>2*1024*1024){setError(l('文件不得超过 2 MB','O arquivo deve ter no máximo 2 MB'));return;}setReading(true);try{const {readSheet}=await import('read-excel-file/browser');const matrix=await readSheet(file);if(version===generation.current)setRows(parseDepartmentRows(matrix,existingCodes,costCenterCodes,locale));}catch(e){if(version===generation.current)setError(e instanceof Error?e.message:l('无法读取 Excel','Não foi possível ler o Excel'));}finally{if(version===generation.current)setReading(false);}};
 const confirm=async()=>{if(!rows.length||rows.some(row=>row.errors.length)||reason.trim().length<3)return;setBusy(true);setError('');try{await api('/organization/departments/import','POST',{rows:rows.map(item=>item.row),reason:reason.trim()});message.success(l(`已创建 ${rows.length} 个组织单元`,`${rows.length} unidade(s) criada(s)`));onSaved();close();}catch(e){setError(e instanceof Error?e.message:l('导入失败','Falha na importação'));}finally{setBusy(false);}};
 return <Modal title={l('批量导入组织单元','Importar unidades em lote')} open={open} width={960} onCancel={close} destroyOnHidden footer={<Space><Button disabled={busy} onClick={close}>{l('取消','Cancelar')}</Button><Button type="primary" loading={busy} disabled={reading||!rows.length||rows.some(row=>row.errors.length>0)||reason.trim().length<3} onClick={()=>void confirm()}>{l('确认整批导入','Confirmar importação do lote')}</Button></Space>}>
  <Space direction="vertical" size={16} style={{width:'100%'}}>
   <Alert type="info" showIcon message={l('先本地预览校验，再整批提交；任一行失败不会写入。每次最多 200 行 / 2 MB。','Primeiro a pré-visualização valida localmente, depois o lote é enviado inteiro; se qualquer linha falhar, nada é gravado. Até 200 linhas / 2 MB.')} description={l('支持组织编码、组织名称、上级编码、类型、成本中心编码、生效时间；也支持对应英文表头。导入后按生效时间创建组织单元。','Colunas: código e nome da unidade, código da unidade superior, tipo, código do centro de custo e vigência; cabeçalhos em chinês ou inglês também são aceitos. As unidades são criadas na vigência informada.')}/>
   <Space wrap><Upload accept=".xlsx" showUploadList={false} disabled={busy||reading} beforeUpload={file=>{void read(file);return false;}}><Button loading={reading}>{l('选择 Excel 文件','Escolher arquivo Excel')}</Button></Upload><Button onClick={()=>void downloadDepartmentWorkbook([departmentTemplateHeaders(locale)],l('组织导入模板.xlsx','modelo-importacao-unidades.xlsx')).catch(e=>setError(e.message))}>{l('下载空白模板','Baixar modelo em branco')}</Button></Space>
   {error&&<Alert type="error" message={error} showIcon/>}
   {rows.length>0&&<><Typography.Text>{l(`预览 ${rows.length} 行 · ${rows.filter(row=>row.errors.length).length} 行需修正`,`${rows.length} linha(s) · ${rows.filter(row=>row.errors.length).length} a corrigir`)}</Typography.Text><Table<DepartmentPreview> size="small" dataSource={rows} rowKey="key" pagination={{pageSize:10}} scroll={{x:860}} columns={[{title:l('Excel 行','Linha do Excel'),dataIndex:'key',width:80},{title:l('组织编码','Código da unidade'),render:(_,item)=>item.row.code},{title:l('组织名称','Nome da unidade'),render:(_,item)=>item.row.name},{title:l('上级编码','Código superior'),render:(_,item)=>item.row.parentCode||'—'},{title:l('类型','Tipo'),render:(_,item)=>item.row.type},{title:l('校验结果','Validação'),width:260,render:(_,item)=>item.errors.length?<Typography.Text type="danger">{item.errors.join(l('；','; '))}</Typography.Text>:l('通过','OK')}]}/></>}
   <label htmlFor="department-import-reason">{l('导入原因（至少 3 字）','Motivo da importação (mín. 3 caracteres)')}</label><Input.TextArea id="department-import-reason" value={reason} onChange={event=>setReason(event.target.value)} maxLength={500} rows={2}/>
  </Space>
 </Modal>;
}
