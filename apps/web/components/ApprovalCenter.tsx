'use client';
import { useEffect, useRef, useState } from 'react';
import { EmployeeChangeRequests } from './EmployeeChangeRequests';
import { changeBusinessFields, changeFieldLabel, formatChangeBusinessField } from './employee-change-format';
import { useLocale } from './i18n/LocaleProvider';
import { approvalLabel, t } from '@northstar/i18n';
import type { ApprovalTaskDetail, WorkflowTask } from '@northstar/contracts';
import { useWorkspaceData, WorkspaceApi, WorkspaceMutation } from './workspace-api';
import { openDocument } from './document-upload';

export function ApprovalCenter({ api, file, mutate, busy, can }: { api: WorkspaceApi; file?: (path: string) => Promise<Blob>; mutate: WorkspaceMutation; busy: boolean; can: (permission: string) => boolean }) {
  const { locale } = useLocale();
  const label = (key: string) => approvalLabel(locale, key);
  const [status, setStatus] = useState('PENDING'); const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState(''); const [comment, setComment] = useState('');
  const [focusBusinessId, setFocusBusinessId] = useState(''); const focusHandled = useRef(false);
  const tasks = useWorkspaceData<WorkflowTask[]>(api, can('workflows.tasks.read_self') ? `/workflow-tasks?status=${status}` : null, revision);
  useEffect(() => { setFocusBusinessId(new URLSearchParams(window.location.search).get('businessId') ?? ''); }, []);
  useEffect(() => {
    if (!focusBusinessId || focusHandled.current || !tasks.data) return;
    focusHandled.current = true;
    const task = tasks.data.find(item => item.instance.businessType === 'LEARNING_NOMINATION' && item.instance.businessId === focusBusinessId && item.status === 'PENDING');
    if (task) setSelected(task.id);
  }, [focusBusinessId, tasks.data]);
  const detail = useWorkspaceData<ApprovalTaskDetail>(api, selected ? `/workflow-tasks/${selected}` : null);
  const executable = detail.data?.task.status === 'PENDING';
  const employeeChange = !!detail.data && ['EMPLOYEE_TRANSFER', 'EMPLOYEE_SEPARATION'].includes(detail.data.task.instance.businessType);
  const decisionPermissions: Record<string, string> = { HC_REQUEST: 'hc.approve', LEAVE_REQUEST: 'leave.approve', ATTENDANCE_CORRECTION: 'attendance.approve_correction', SALARY_CHANGE: 'payroll.salary_change', EMPLOYEE_TRANSFER: 'employees.transfer', EMPLOYEE_SEPARATION: 'employees.separate', LEARNING_NOMINATION: 'learning.assign' };
  const canDecide = !!detail.data && can('workflows.tasks.decide') && can(decisionPermissions[detail.data.task.instance.businessType] || '');
  const decide = (decision: 'APPROVED' | 'REJECTED') => mutate(async () => { await api(`/workflow-tasks/${selected}/decision`, 'POST', { decision, comment }); setSelected(''); setComment(''); setRevision(value => value + 1); });
  return <>
    <EmployeeChangeRequests api={api} mutate={mutate} busy={busy} can={can} refreshKey={revision} />
    <section className="panel"><div className="panel-heading"><h2>{label('title')}</h2><select aria-label={label('status')} value={status} onChange={event => { setStatus(event.target.value); setSelected(''); }}>{['PENDING', 'APPROVED', 'REJECTED', 'SKIPPED'].map(value => <option key={value} value={value}>{label(`status.${value}`)}</option>)}</select></div>{!can('workflows.tasks.read_self') && <p className="empty">{label('no_permission')}</p>}{tasks.loading && <p role="status">{label('loading')}</p>}{tasks.error && <p role="alert" className="notice">{tasks.error}</p>}<div className="table-scroll"><table><thead><tr><th>{label('type')}</th><th>{label('submitted')}</th><th>{label('step')}</th><th>{label('state')}</th><th>{label('actions')}</th></tr></thead><tbody>{tasks.data?.map(task => <tr key={task.id}><td>{label(`business.${task.instance.businessType}`) === `business.${task.instance.businessType}` ? task.instance.businessType : label(`business.${task.instance.businessType}`)}</td><td>{new Date(task.instance.submittedAt).toLocaleString(locale, { hour12: false })}</td><td>{locale === 'pt-BR' ? `Etapa ${task.stepOrder}` : `第 ${task.stepOrder} 步`}</td><td><span className="badge">{label(`status.${task.status}`) === `status.${task.status}` ? task.status : label(`status.${task.status}`)}</span></td><td><button disabled={busy} onClick={() => { setSelected(task.id); setComment(''); }}>{label('details')}</button></td></tr>)}</tbody></table></div>{tasks.data?.length === 0 && <p className="empty">{label('empty')}</p>}</section>
    {selected && <section className="panel"><div className="panel-heading"><h2>{label('detail')}</h2><button disabled={busy} onClick={() => setSelected('')}>{label('close')}</button></div>{detail.loading && <p role="status">{label('loading_detail')}</p>}{detail.error && <p role="alert" className="notice">{detail.error}</p>}{detail.data && <><p>{label('requester')}：{detail.data.requesterName}</p>{detail.data.business && <dl className="business-detail">{Object.entries(detail.data.business).filter(([key]) => key !== 'attachment' && (!employeeChange || changeBusinessFields.has(key))).map(([key, value]) => { const translated = label(`field.${key}`); return <div key={key}><dt>{translated !== `field.${key}` ? translated : changeFieldLabel(key, locale)}</dt><dd>{employeeChange ? formatChangeBusinessField(key, value, locale) : value === null ? label('dash') : typeof value === 'object' ? ('name' in value ? value.name : 'title' in value ? value.title : label('dash')) : ['neededBy', 'effectiveOn'].includes(key) ? String(value).slice(0, 10) : ['startAt', 'endAt', 'requestedAt'].includes(key) && typeof value === 'string' ? new Date(value).toLocaleString(locale, { hour12: false }) : String(value)}</dd></div>; })}</dl>}{detail.data.business?.attachment && file && <button disabled={busy} onClick={() => mutate(() => openDocument(file, `/leave-requests/${detail.data!.task.instance.businessId}/attachment`))}>{t(locale, 'leave.view_attachment')}</button>}{!executable && <p className="muted">{label('completed')}</p>}{executable && <>{employeeChange && <p className="muted">{label('transfer_note')}</p>}<label>{label('approval_note')}<textarea value={comment} onChange={event => setComment(event.target.value)} maxLength={1000} disabled={busy} rows={3} /></label><div className="inline-form"><button className="primary" disabled={busy || !canDecide || !detail.data.business} onClick={() => decide('APPROVED')}>{label('approve')}</button><button disabled={busy || !canDecide || !detail.data.business} onClick={() => decide('REJECTED')}>{label('reject')}</button></div></>}</>}</section>}
  </>;
}
