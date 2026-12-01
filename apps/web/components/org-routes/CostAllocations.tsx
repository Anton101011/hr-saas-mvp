'use client';
import { useState } from 'react';
import type { ApiPage, EmployeeSummary, CostCenter, EmployeeCostAllocationView, CostAllocationRecord } from '@northstar/contracts';
import { formData, useWorkspaceData, type WorkspaceApi } from '../workspace-api';

type AllocationRow = { costCenterId: string; percentage: string };
type CostChange = { id: string; kind: string; resourceId: string; status: string; version: number; requestedById: string; reason: string; effectiveAt?: string | null; payload: { items: { costCenterId: string; basisPoints: number }[] } };
const statuses: Record<string, string> = { DRAFT: '草稿', PENDING: '待审批', PUBLISHED: '已批准发布', APPROVED: '已批准', REJECTED: '已驳回', WITHDRAWN: '已撤回' };
const date = (value: string | null) => value ? new Date(value).toLocaleString('zh-CN') : '长期有效';
export function costAllocationItems(rows: AllocationRow[]) {
  if (!rows.length || rows.length > 20) throw new Error('成本分配需配置 1 至 20 个中心。');
  const seen = new Set<string>();
  const items = rows.map(row => {
    if (!row.costCenterId || seen.has(row.costCenterId)) throw new Error('请选择互不重复的成本中心。');
    seen.add(row.costCenterId);
    if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(row.percentage)) throw new Error('比例最多保留两位小数。');
    const [whole, fraction = ''] = row.percentage.split('.');
    const basisPoints = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    if (basisPoints < 1 || basisPoints > 10000) throw new Error('每项比例须大于 0%，且不超过 100%。');
    return { costCenterId: row.costCenterId, basisPoints };
  });
  if (items.reduce((sum, item) => sum + item.basisPoints, 0) !== 10000) throw new Error('成本分配比例合计必须为 100%。');
  return items;
}
function PublishedAllocation({ allocation }: { allocation: CostAllocationRecord }) {
  return <article className="budget-card">
    <h4>配置版本 {allocation.versionNo}{allocation.cancelledAt ? ' · 已取消' : new Date(allocation.validFrom) > new Date() ? ' · 未来生效' : ''}</h4>
    <p>{date(allocation.validFrom)} 至 {date(allocation.validTo)}</p>
    {allocation.items.map(item => <p key={item.costCenterId}>{item.code} · {item.name}：{(item.basisPoints / 100).toFixed(2)}%</p>)}
  </article>;
}
export function CostAllocations({ api, userId, canReadEmployees, canManage, canApprove }: {
  api: WorkspaceApi; userId: string; canReadEmployees: boolean; canManage: boolean; canApprove: boolean;
}) {
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [employeeQuery, setEmployeeQuery] = useState('');
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [selected, setSelected] = useState('');
  const [asOfInput, setAsOfInput] = useState('');
  const [asOf, setAsOf] = useState('');
  const [rows, setRows] = useState<AllocationRow[]>([{ costCenterId: '', percentage: '100' }]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const employees = useWorkspaceData<ApiPage<EmployeeSummary>>(api, canReadEmployees ? `/employees?pageSize=50&q=${encodeURIComponent(employeeSearch)}` : null, revision);
  const centers = useWorkspaceData<CostCenter[]>(api, '/cost-centers', revision);
  const allocation = useWorkspaceData<EmployeeCostAllocationView>(api, selected ? `/organization/employees/${selected}/cost-allocations${asOf ? `?asOf=${encodeURIComponent(asOf)}` : ''}` : null, revision);
  const changes = useWorkspaceData<CostChange[]>(api, selected ? '/organization/changes' : null, revision);
  const act = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await work(); setRevision(value => value + 1); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '保存失败，请重试'); }
    finally { setBusy(false); }
  };
  const selectEmployee = (employeeId: string) => {
    setSelected(employeeId);
    setRows([{ costCenterId: '', percentage: '100' }]);
    setError(''); setAsOf(''); setAsOfInput('');
  };
  const employeeChanges = changes.data?.filter(change => change.kind === 'COST_ALLOCATION' && change.resourceId === selected) ?? [];
  return <section className="panel" aria-label="员工成本分配管理">
    <div className="panel-heading"><h2>员工成本分配</h2><button disabled={busy || allocation.loading} onClick={() => setRevision(value => value + 1)}>刷新成本分配</button></div>
    <p className="muted">整组比例合计 100%，经另一位管理员审批后发布。历史名称使用发布时快照；未配置时不推导默认比例。本页不计算实际薪酬。</p>
    {[error, employees.error, centers.error, allocation.error, changes.error].filter(Boolean).map((message, index) => <p role="alert" className="notice" key={index}>{message}</p>)}
    {canReadEmployees ? <>
      <form className="inline-form" onSubmit={event => { event.preventDefault(); selectEmployee(''); setEmployeeSearch(employeeQuery.trim()); }}>
        <label>搜索成本分配员工<input value={employeeQuery} onChange={event => setEmployeeQuery(event.target.value)} maxLength={120} /></label><button disabled={employees.loading}>查询成本分配员工</button>
      </form>
      <label>成本分配员工<select aria-label="成本分配员工" value={selected} onChange={event => selectEmployee(event.target.value)}>
        <option value="">请选择员工</option>{employees.data?.items.map(employee => <option value={employee.id} key={employee.id}>{employee.employeeNo} · {employee.fullName}</option>)}
      </select></label>
    </> : <p className="muted">需要员工查看权限才能选择员工。</p>}
    {selected && <>
      <form className="inline-form" onSubmit={event => { event.preventDefault(); setAsOf(asOfInput ? new Date(asOfInput).toISOString() : ''); }}>
        <label>成本分配查询时点<input type="datetime-local" value={asOfInput} onChange={event => setAsOfInput(event.target.value)} /></label><button disabled={allocation.loading}>查询成本分配时点</button>
        <button type="button" onClick={() => { setAsOf(''); setAsOfInput(''); }}>返回当前成本分配</button>
      </form>
      {allocation.loading && <p role="status">正在读取成本分配…</p>}
      {allocation.data && <>
        <h3>{asOf ? '所选时点' : '当前'}成本分配</h3><p className="muted">查询时间：{date(allocation.data.asOf)} · 名称取发布时快照</p>
        {allocation.data.state === 'UNCONFIGURED' || !allocation.data.allocation ? <p className="empty">尚未配置成本分配。</p> : <PublishedAllocation allocation={allocation.data.allocation} />}
        <details><summary>已发布配置历史</summary>{allocation.data.history.map(item => <PublishedAllocation allocation={item} key={item.id} />)}{!allocation.data.history.length && <p className="empty">暂无已发布配置。</p>}</details>
      </>}
      {canManage && !asOf && <form className="form-grid" aria-label="成本分配草稿" key={selected} onSubmit={event => {
        const data = formData(event);
        void act(async () => {
          const items = costAllocationItems(rows);
          await api('/organization/changes', 'POST', { kind: 'COST_ALLOCATION', resourceId: selected, reason: data.reason, ...(data.effectiveAt ? { effectiveAt: new Date(String(data.effectiveAt)).toISOString() } : {}), payload: { items } });
        });
      }}>
        <h3>起草完整成本分配</h3>
        {rows.map((row, index) => <div className="inline-form" key={index}>
          <label>成本中心 {index + 1}<select aria-label={`成本中心 ${index + 1}`} required value={row.costCenterId} onChange={event => setRows(values => values.map((value, i) => i === index ? { ...value, costCenterId: event.target.value } : value))}>
            <option value="">请选择成本中心</option>{centers.data?.filter(center => center.active !== false).map(center => <option value={center.id} key={center.id}>{center.code} · {center.name}</option>)}
          </select></label>
          <label>分配比例 {index + 1}（%）<input type="number" required min="0.01" max="100" step="0.01" value={row.percentage} onChange={event => setRows(values => values.map((value, i) => i === index ? { ...value, percentage: event.target.value } : value))} /></label>
          <button type="button" disabled={busy || rows.length === 1} onClick={() => setRows(values => values.filter((_, i) => i !== index))}>移除成本中心 {index + 1}</button>
        </div>)}
        <button type="button" disabled={busy || rows.length >= 20} onClick={() => setRows(values => [...values, { costCenterId: '', percentage: '' }])}>添加分配成本中心</button>
        <label>成本分配生效时间<input name="effectiveAt" type="datetime-local" /></label>
        <p className="muted">时间留空则审批后立即生效。保存的是完整分配组，须选择每个中心并填写比例。</p>
        <label>成本分配原因<input name="reason" required minLength={3} maxLength={500} /></label>
        <button className="primary" disabled={busy || centers.loading}>保存成本分配草稿</button>
      </form>}
      {asOf && canManage && <p className="muted">历史时点仅供查看，请返回当前成本分配后起草变更。</p>}
      <h3>成本分配审批申请</h3>
      {employeeChanges.map(change => {
        const own = change.requestedById === userId;
        return <article className="budget-card" key={change.id}>
          <h4>{statuses[change.status] ?? change.status} · 申请版本 {change.version}</h4>
          <p>原因：{change.reason}</p><p>生效：{change.effectiveAt ? date(change.effectiveAt) : '审批后立即生效'}</p>
          {change.payload.items.map(item => <p key={item.costCenterId}>{centers.data?.find(center => center.id === item.costCenterId)?.name ?? item.costCenterId}：{(item.basisPoints / 100).toFixed(2)}%</p>)}
          {own && canManage && change.status === 'DRAFT' && <button disabled={busy} onClick={() => void act(() => api(`/organization/changes/${change.id}/submit`, 'POST', { expectedVersion: change.version }))}>提交成本分配审批</button>}
          {own && canManage && ['DRAFT', 'PENDING'].includes(change.status) && <button disabled={busy} onClick={() => void act(() => api(`/organization/changes/${change.id}/withdraw`, 'POST', { expectedVersion: change.version }))}>撤回成本分配</button>}
          {own && change.status === 'PENDING' && <p className="muted">本人申请不能自审，请由另一位有权限的管理员审批。</p>}
          {!own && canApprove && change.status === 'PENDING' && <div className="inline-form">
            <label>成本分配审批意见<input value={notes[change.id] ?? ''} onChange={event => setNotes(values => ({ ...values, [change.id]: event.target.value }))} maxLength={500} /></label>
            <button disabled={busy} onClick={() => void act(() => api(`/organization/changes/${change.id}/approve`, 'POST', { expectedVersion: change.version, ...(notes[change.id] ? { note: notes[change.id] } : {}) }))}>批准成本分配</button>
            <button disabled={busy} onClick={() => void act(() => api(`/organization/changes/${change.id}/reject`, 'POST', { expectedVersion: change.version, ...(notes[change.id] ? { note: notes[change.id] } : {}) }))}>驳回成本分配</button>
          </div>}
        </article>;
      })}
      {!employeeChanges.length && <p className="empty">暂无成本分配申请。</p>}
    </>}
  </section>;
}
