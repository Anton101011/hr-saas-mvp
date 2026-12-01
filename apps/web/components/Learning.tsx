'use client';
import { useState } from 'react';
import type { LearningEmployee, LearningAssignmentPage, MyLearningAssignmentPage } from '@northstar/contracts';
import { formData, useWorkspaceData, type WorkspaceApi } from './workspace-api';
import { LearningManagement } from './LearningManagement';

type AssignmentItem = LearningAssignmentPage['items'][number] & { progress?: { completedActivityIds?: string[]; lastActivityId?: string | null } | null; courseVersion?: { version: number; activities: unknown[] } | null };
type AssignmentPage = Omit<LearningAssignmentPage, 'items'> & { items: AssignmentItem[] } & Partial<Pick<MyLearningAssignmentPage, 'linked'>>;
const statuses = { ASSIGNED: '待开始', IN_PROGRESS: '学习中', COMPLETED: '已完成', CANCELLED: '已取消' };
const date = (value: string | null) => value ? new Date(value).toLocaleString('zh-CN') : '未知';
export function Learning({ api, file, permissionCodes, tenantPermissionCodes, employeeId }: { api: WorkspaceApi; file: (path: string) => Promise<Blob>; permissionCodes: string[]; tenantPermissionCodes: string[]; employeeId: string | null }) {
  const [mine, setMine] = useState(true);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const canRead = permissionCodes.includes('learning.read');
  const canAssign = permissionCodes.includes('learning.assign');
  const canUpdate = permissionCodes.includes('learning.update_self');
  const params = `page=${page}&pageSize=20${status ? `&status=${status}` : ''}${!mine && selectedId ? `&employeeId=${encodeURIComponent(selectedId)}` : ''}`;
  const plans = useWorkspaceData<AssignmentPage>(api, canRead ? `/learning-assignments${mine ? '/mine' : ''}?${params}` : null, revision);
  const eligible = useWorkspaceData<LearningEmployee[]>(api, canAssign && search ? `/learning-assignments/eligible-employees?search=${encodeURIComponent(search)}` : null, revision);
  const selected = canAssign ? eligible.data?.find(employee => employee.id === selectedId) : undefined;
  const act = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try { await work(); setRevision(value => value + 1); if (status) setPage(1); setMessage('已保存，学习计划已刷新。'); }
    catch (failure) { setError(failure instanceof Error ? failure.message : '保存失败，请刷新后重试'); }
    finally { setBusy(false); }
  };
  const refresh = () => { setError(''); setMessage(''); setRevision(value => value + 1); };
  return <><LearningManagement api={api} file={file} permissionCodes={permissionCodes} tenantPermissionCodes={tenantPermissionCodes} /><section className="panel" aria-label="学习计划">
    <div className="panel-heading"><h2>学习计划</h2><button disabled={busy || plans.loading} onClick={refresh}>刷新学习计划</button></div>
    <p className="muted">查看分配的学习任务并记录开始、完成状态。预计分钟仅供安排，不计算工时或薪酬。</p>
    {[error, plans.error, eligible.error].filter(Boolean).map((text, index) => <p className="notice" role="alert" key={index}>{text}</p>)}
    {message && <p role="status">{message}</p>}
    {canRead ? <>
      <div className="chart-toolbar"><button disabled={busy} aria-pressed={!mine} onClick={() => { setMine(value => !value); setPage(1); setError(''); }}>{mine ? '查看授权范围计划' : '返回我的计划'}</button></div>
      <label>学习状态<select aria-label="学习状态" value={status} disabled={busy} onChange={event => { setStatus(event.target.value); setPage(1); setError(''); }}><option value="">全部状态</option>{Object.entries(statuses).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label>
    </> : <p className="muted">当前账号未开通学习计划查看权限。</p>}
    {canAssign && <section className="budget-card" aria-label="分配与维护所选员工计划">
      <h3>分配与维护所选员工计划</h3><p className="muted">员工搜索与取消操作均使用学习分配权限范围；切换搜索后需重新选择员工。</p>
      <form className="inline-form" aria-label="学习员工搜索" onSubmit={event => { event.preventDefault(); setSelectedId(''); setSearch(query.trim()); setPage(1); setError(''); }}>
        <label>搜索学习计划员工<input value={query} onChange={event => setQuery(event.target.value)} maxLength={100} disabled={busy} /></label><button disabled={busy || eligible.loading}>查询学习员工</button>
      </form>
      {eligible.loading && <p role="status">正在搜索员工…</p>}
      {search && eligible.data?.length === 0 && <p className="empty">没有可分配的匹配员工。</p>}
      <label>学习计划员工<select aria-label="学习计划员工" value={selectedId} disabled={busy || eligible.loading} onChange={event => { setSelectedId(event.target.value); if (canRead) setMine(false); setPage(1); setError(''); }}><option value="">请选择员工</option>{eligible.data?.map(employee => <option value={employee.id} key={employee.id}>{employee.employeeNo} · {employee.fullName}</option>)}</select></label>
      {selected && <form className="form-grid" aria-label="分配学习计划" key={selected.id} onSubmit={event => {
        const values = formData(event), form = event.currentTarget;
        void act(async () => {
          if (eligible.loading || !selected) throw Error('请重新查询并选择可分配员工。');
          const title = String(values.title ?? '').trim(), summary = String(values.summary ?? ''), dueDate = String(values.dueDate ?? ''), duration = String(values.estimatedMinutes ?? '');
          if (!title || title.length > 200) throw Error('标题需填写 1 至 200 个字符。');
          if (summary.length > 2000) throw Error('学习说明最多 2000 个字符。');
          if (dueDate && (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || !Number.isFinite(Date.parse(`${dueDate}T00:00:00Z`)) || new Date(`${dueDate}T00:00:00Z`).toISOString().slice(0, 10) !== dueDate)) throw Error('请填写有效截止日期。');
          if (duration && (!/^\d+$/.test(duration) || Number(duration) < 1 || Number(duration) > 100000)) throw Error('预计分钟需为 1 至 100000 的整数，或留空。');
          await api('/learning-assignments', 'POST', { employeeId: selected.id, title, ...(summary ? { summary } : {}), ...(dueDate ? { dueDate } : {}), ...(duration ? { estimatedMinutes: Number(duration) } : {}) }); form?.reset(); setPage(1);
        });
      }}>
        <h3>分配给 {selected.fullName}</h3>
        <label>学习计划标题<input name="title" required maxLength={200} disabled={busy} /></label>
        <label>学习说明<textarea name="summary" maxLength={2000} rows={3} disabled={busy} style={{ width: '100%', minWidth: 0, maxWidth: '100%' }} /></label>
        <label>截止日期<input name="dueDate" type="date" disabled={busy} /></label>
        <label>预计分钟<input name="estimatedMinutes" type="number" min={1} max={100000} step={1} disabled={busy} /></label>
        <button className="primary" disabled={busy || eligible.loading}>分配学习计划</button>
      </form>}
    </section>}
    {canRead && <>
      <h3>{mine ? '我的计划' : selected ? `${selected.employeeNo} · ${selected.fullName} 的计划` : '授权范围计划'}</h3>
      {!mine && selectedId && <button disabled={busy} onClick={() => { setSelectedId(''); setPage(1); }}>清除员工筛选</button>}
      {plans.loading && <p role="status">正在读取学习计划…</p>}
      {mine && plans.data?.linked === false ? <p className="empty">账号尚未绑定员工档案，暂无法查询本人学习计划。</p> : <>
        {plans.data?.items.map(item => <article className="budget-card" key={item.id} style={{ overflowWrap: 'anywhere' }}>
          <h3>{item.title}</h3><p>{statuses[item.status]} · {item.employee.employeeNo} · {item.employee.fullName}</p>
          {item.summary && <p style={{ whiteSpace: 'pre-wrap' }}>{item.summary}</p>}
          <p>截止日期：{item.dueDate ?? '未设置'} · 预计时长：{item.estimatedMinutes == null ? '未设置' : `${item.estimatedMinutes} 分钟`}</p>
          <p>分配时间：{date(item.assignedAt)}{item.status === 'COMPLETED' ? ` · 完成时间：${date(item.completedAt)}` : ''}</p>
          {item.courseVersion && Array.isArray(item.courseVersion.activities) && item.courseVersion.activities.length > 0 && <section aria-label="课程学习内容"><h4>课程内容 · v{item.courseVersion.version}</h4>{item.courseVersion.activities.filter((activity): activity is Record<string, unknown> => !!activity && typeof activity === 'object' && !Array.isArray(activity)).map((activity, index) => { const activityId = typeof activity.id === 'string' ? activity.id : String(index); const done = item.progress?.completedActivityIds?.includes(activityId) ?? false; return <div key={activityId} className="leader-history"><div><span>{done ? '✓ ' : ''}{String(activity.title ?? `第 ${index + 1} 项`)}</span>{typeof activity.assetId === 'string' && <button type="button" onClick={() => void (async () => { try { const version = typeof activity.assetVersion === 'number' ? `?version=${activity.assetVersion}` : ''; const content = await api<{ externalUrl?: string; contentUrl?: string; contentPath?: string }>(`/learning/courseware/${activity.assetId}/content${version}`); const url = content.externalUrl ?? content.contentUrl ?? content.contentPath; if (url) window.open(url, '_blank', 'noopener,noreferrer'); else throw Error('课件暂不可用，请联系培训管理员。'); } catch (failure) { setError(failure instanceof Error ? failure.message : '课件打开失败。'); } })()}>打开课件</button>}{canUpdate && item.employee.id === employeeId && ['ASSIGNED', 'IN_PROGRESS'].includes(item.status) && <button type="button" disabled={busy} onClick={() => act(() => api(`/learning-assignments/${item.id}/progress`, 'PATCH', { expectedVersion: item.version, completedActivityIds: done ? item.progress?.completedActivityIds?.filter(id => id !== activityId) ?? [] : [...(item.progress?.completedActivityIds ?? []), activityId], lastActivityId: activityId }))}>{done ? '撤销完成' : '标记已学'}</button>}<span>{activity.required === false ? '选修' : '必修'}</span></div></div>; })}</section>}
          {canUpdate && item.employee.id === employeeId && ['ASSIGNED', 'IN_PROGRESS'].includes(item.status) && !(item.courseVersion && item.courseVersion.activities.length > 0) && <button disabled={busy || plans.loading} onClick={() => act(() => api(`/learning-assignments/${item.id}`, 'PATCH', { expectedVersion: item.version, status: item.status === 'ASSIGNED' ? 'IN_PROGRESS' : 'COMPLETED' }))}>{item.status === 'ASSIGNED' ? '开始学习' : '标记完成'}</button>}
          {!mine && selected?.id === item.employee.id && !eligible.loading && ['ASSIGNED', 'IN_PROGRESS'].includes(item.status) && <button disabled={busy || plans.loading} onClick={() => act(() => api(`/learning-assignments/${item.id}/cancel`, 'POST', { expectedVersion: item.version }))}>取消分配</button>}
        </article>)}
        {plans.data?.items.length === 0 && <p className="empty">暂无学习计划。</p>}
      </>}
      <nav className="chart-toolbar" aria-label="学习计划分页"><button disabled={busy || plans.loading || page <= 1} onClick={() => setPage(value => value - 1)}>上一页</button><span>第 {page} 页 · 共 {plans.data?.total ?? 0} 条</span><button disabled={busy || plans.loading || !plans.data || page * 20 >= plans.data.total} onClick={() => setPage(value => value + 1)}>下一页</button></nav>
    </>}
  </section></>;
}
