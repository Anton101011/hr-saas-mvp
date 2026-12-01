export type DepartmentImportRow = { code: string; name: string; parentCode?: string; type: string; costCenterCode?: string; effectiveAt?: string };
export function departmentCostCenterPatch(previous?: string | null, next?: string | null): {costCenterId?: string | null} {
 return (previous ?? null) === (next ?? null) ? {} : {costCenterId: next ?? null};
}
export type DepartmentPreview = { key: number; row: DepartmentImportRow; errors: string[] };
const typeLabels: Record<string, string> = { 集团:'GROUP', 公司:'COMPANY', BU:'BUSINESS_UNIT', 事业部:'BUSINESS_DIVISION', 部门:'DEPARTMENT', 小组:'TEAM', 其他:'OTHER' };
const types = new Set(['GROUP','COMPANY','BUSINESS_UNIT','BUSINESS_DIVISION','DEPARTMENT','TEAM','OTHER']);
export function departmentAsOf(date: string, now = new Date()): string {
 const [year,month,day] = date.split('-').map(Number);
 const end = new Date(year,month-1,day,23,59,59,999);
 return new Date(Math.min(end.getTime(), now.getTime())).toISOString();
}
export function blockedParents(units: {id:string;parentId:string|null}[], id?: string): Set<string> {
 const blocked = new Set<string>(id ? [id] : []);
 let changed = true;
 while(changed) { changed=false; for(const unit of units) if(unit.parentId && blocked.has(unit.parentId) && !blocked.has(unit.id)) { blocked.add(unit.id); changed=true; } }
 return blocked;
}
export function departmentTree(units: {id:string;parentId:string|null;name:string;code:string;active?:boolean}[], excluded?: string): {value:string;title:string;pId:string|null;disabled:boolean}[] {
 const blocked=blockedParents(units,excluded);
 return units.map(unit=>({value:unit.id,title:`${unit.name} · ${unit.code}`,pId:unit.parentId,disabled:blocked.has(unit.id)||unit.active===false}));
}
export function parseDepartmentRows(matrix: unknown[][], existingCodes: string[] = [], costCenterCodes?: string[]): DepartmentPreview[] {
 if(matrix.length < 2) throw new Error('文件需要表头和至少一行组织数据');
 const aliases:Record<string,string>={orgCode:'code',组织编码:'code',orgName:'name',组织名称:'name',parentCode:'parentCode',上级编码:'parentCode',type:'type',类型:'type',costCenterCode:'costCenterCode',成本中心编码:'costCenterCode',effectiveAt:'effectiveAt',生效时间:'effectiveAt'};
 const headers=matrix[0].map(value=>aliases[String(value??'').trim()]);
 if(!headers.includes('code')||!headers.includes('name')) throw new Error('缺少组织编码 / 组织名称列');
 const data=matrix.slice(1).filter(row=>row.some(value=>value!==null&&value!==undefined&&String(value).trim()!==''));
 if(data.length>200) throw new Error('每次最多导入 200 行');
 if(!data.length) throw new Error('没有可导入的数据');
 const parsed:DepartmentPreview[]=data.map((cells,index)=>{
  const fields:Record<string,unknown>={}; headers.forEach((key,i)=>{if(key&&cells[i]!==undefined&&cells[i]!==null&&String(cells[i]).trim()) fields[key]=cells[i];});
  const row:DepartmentImportRow={code:String(fields.code??'').trim(),name:String(fields.name??'').trim(),type:typeLabels[String(fields.type??'').trim()]??String(fields.type??'DEPARTMENT').trim()};
  for(const key of ['parentCode','costCenterCode'] as const) if(fields[key]) row[key]=String(fields[key]).trim();
  const errors:string[]=[];
  if(!row.code||row.code.length>40||!/^[A-Za-z0-9_-]+$/.test(row.code)) errors.push('组织编码需为 1–40 位字母、数字、下划线或连字符');
  if(!row.name||row.name.length>120) errors.push('组织名称需为 1–120 字');
  if(!types.has(row.type)) errors.push('类型无效');
  if(fields.effectiveAt) { const raw=fields.effectiveAt; const date=raw instanceof Date?raw:new Date(String(raw)); if(Number.isNaN(date.getTime())) errors.push('生效时间无效'); else row.effectiveAt=date.toISOString(); }
  if(row.costCenterCode&&costCenterCodes&&!costCenterCodes.includes(row.costCenterCode)) errors.push('成本中心编码不存在或已停用');
  return {key:index+2,row,errors};
 });
 const counts=new Map<string,number>(); for(const {row} of parsed) counts.set(row.code,(counts.get(row.code)??0)+1);
 const existing=new Set(existingCodes), parents=new Map<string,string|undefined>();
 for(const {row} of parsed) if(!parents.has(row.code)) parents.set(row.code,row.parentCode);
 for(const preview of parsed) {
  const {row,errors}=preview;
  if(existing.has(row.code)||Number(counts.get(row.code))>1) errors.push('组织编码重复');
  if(row.parentCode&&!existing.has(row.parentCode)&&!parents.has(row.parentCode)) errors.push('上级编码不存在');
  const visited=new Set([row.code]); let parent=row.parentCode;
  while(parent&&parents.has(parent)) { if(visited.has(parent)) { errors.push('上级关系存在循环'); break; } visited.add(parent); parent=parents.get(parent); }
 }
 return parsed;
}
type DepartmentLeaders = {primaryPositionId?:string|null;actingPositionId?:string|null;actingValidTo?:string|null};
/** Omitted duties preserve their timelines; null is an intentional clear. */
export function departmentLeaderPatch(current:DepartmentLeaders,next:DepartmentLeaders):DepartmentLeaders {
 const patch:DepartmentLeaders={};
 if((current.primaryPositionId??null)!==(next.primaryPositionId??null))patch.primaryPositionId=next.primaryPositionId??null;
 if((current.actingPositionId??null)!==(next.actingPositionId??null)||(current.actingValidTo??null)!==(next.actingValidTo??null)){
  patch.actingPositionId=next.actingPositionId??null;
  if(next.actingPositionId)patch.actingValidTo=next.actingValidTo??null;
 }
 return patch;
}
