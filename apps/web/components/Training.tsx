'use client';
import { useState } from 'react';
import type { WorkspaceApi } from './workspace-api';
import { formData, useWorkspaceData } from './workspace-api';
import { LearningSessionsAdmin } from './LearningSessionsAdmin';

type Participant = { id: string; status: string; version: number; employee: { id: string; employeeNo: string; fullName: string } };
type Session = { id: string; startsAt: string; endsAt: string; location: string | null; capacity: number | null; status: string; version: number; course: { id: string; title: string; description: string | null; status: string }; _count: { participants: number }; myParticipation: { id: string; status: string; version: number; feedback: { id: string } | null } | null };
type Feedback = { id: string; rating: number; comments: string | null; submittedAt: string; employee: { employeeNo: string; fullName: string } };

export function Training({ api, canRead, canManage, canEnroll, canFeedback, canAttendance, permissionCodes, tenantPermissionCodes }: { api: WorkspaceApi; canRead: boolean; canManage: boolean; canEnroll: boolean; canFeedback: boolean; canAttendance: boolean; permissionCodes: string[]; tenantPermissionCodes: string[] }) {
  const [revision, setRevision] = useState(0), [selected, setSelected] = useState(''), [feedbackSession, setFeedbackSession] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const sessions = useWorkspaceData<Session[]>(api, canRead ? '/training/sessions' : null, revision);
  const participants = useWorkspaceData<Participant[]>(api, selected && canAttendance ? `/training/sessions/${selected}/participants` : null, revision);
  const feedback = useWorkspaceData<Feedback[]>(api, feedbackSession && canManage ? `/training/sessions/${feedbackSession}/feedback` : null, revision);
  const act = async (work: () => Promise<unknown>, success = '培训信息已更新。') => {
    if (busy) return; setBusy(true); setError(''); setMessage('');
    try { await work(); setRevision(value => value + 1); setMessage(success); }
    catch (failure) { setError(failure instanceof Error ? failure.message : '操作失败，请刷新后重试。'); }
    finally { setBusy(false); }
  };
  const createCourseSession = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = event.currentTarget, values = formData(event);
    void act(async () => {
      const course = await api<{ id: string; version: number }>('/training/courses', 'POST', { title: String(values.title ?? '').trim(), description: String(values.description ?? '').trim() });
      await api(`/training/courses/${course.id}`, 'PATCH', { expectedVersion: course.version, status: 'PUBLISHED' });
      const startsAt = new Date(String(values.startsAt)), endsAt = new Date(String(values.endsAt));
      await api(`/training/courses/${course.id}/sessions`, 'POST', { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), location: String(values.location ?? '').trim() || undefined, capacity: values.capacity ? Number(values.capacity) : undefined });
      form.reset();
    }, '课程已发布，培训场次已创建。');
  };
  return <><LearningSessionsAdmin api={api} permissionCodes={permissionCodes} tenantPermissionCodes={tenantPermissionCodes} /><section className="panel" aria-label="培训工作区">
    <div className="panel-heading"><h2>培训课程与场次</h2><button disabled={busy} onClick={() => setRevision(value => value + 1)}>刷新</button></div>
    <p className="muted">管理课程和场次，员工自行报名；HR 在场次结束后记录参与情况，出席员工可提交反馈。不包含考试或自动能力评分。</p>
    {error && <p role="alert" className="notice">{error}</p>}{message && <p role="status">{message}</p>}
    {canManage && <form className="budget-card" aria-label="创建培训课程和场次" onSubmit={createCourseSession}>
      <h3>创建并发布课程与场次</h3><label>课程名称<input name="title" required maxLength={200} /></label><label>课程说明<textarea name="description" maxLength={4000} /></label>
      <label>开始时间<input name="startsAt" type="datetime-local" required /></label><label>结束时间<input name="endsAt" type="datetime-local" required /></label><label>地点或会议链接<input name="location" maxLength={200} /></label><label>名额上限<input name="capacity" type="number" min={1} max={5000} /></label><button disabled={busy}>保存并发布场次</button>
    </form>}
    {canRead && <section><h3>场次</h3>{sessions.error && <p role="alert">{sessions.error}</p>}{sessions.loading && <p role="status">正在读取场次…</p>}
      {sessions.data?.map(session => <article className="budget-card" key={session.id}><h3>{session.course.title}</h3><p>{new Date(session.startsAt).toLocaleString()} 至 {new Date(session.endsAt).toLocaleString()} · {session.location ?? '未指定地点'}</p><p>状态：{session.status} · 已报名 {session._count.participants}{session.capacity ? ` / ${session.capacity}` : ''}</p>{session.course.description && <p>{session.course.description}</p>}
        {canEnroll && session.status === 'SCHEDULED' && !session.myParticipation && <button disabled={busy} onClick={() => void act(() => api(`/training/sessions/${session.id}/enroll`, 'POST'), '报名成功。')}>报名参加</button>}
        {session.myParticipation && <p>我的参与状态：{session.myParticipation.status}</p>}
        {canManage && session.status === 'SCHEDULED' && <><button disabled={busy} onClick={() => void act(() => api(`/training/sessions/${session.id}`, 'PATCH', { expectedVersion: session.version, status: 'COMPLETED' }), '场次已标记完成。')}>结束场次</button><button disabled={busy} onClick={() => void act(() => api(`/training/sessions/${session.id}`, 'PATCH', { expectedVersion: session.version, status: 'CANCELLED' }), '场次已取消。')}>取消场次</button></>}
        {canFeedback && session.status === 'COMPLETED' && session.myParticipation?.status === 'ATTENDED' && !session.myParticipation.feedback && <FeedbackForm busy={busy} api={api} sessionId={session.id} act={act} />}
        {canAttendance && <button disabled={busy} onClick={() => setSelected(value => value === session.id ? '' : session.id)}>{selected === session.id ? '隐藏参与名单' : '记录出席'}</button>}
        {canManage && <button disabled={busy} onClick={() => setFeedbackSession(value => value === session.id ? '' : session.id)}>{feedbackSession === session.id ? '隐藏反馈' : '查看培训反馈'}</button>}
        {selected === session.id && canAttendance && <div><h4>参与记录</h4>{participants.error && <p role="alert">{participants.error}</p>}{participants.data?.map(participant => <p key={participant.id}>{participant.employee.employeeNo} · {participant.employee.fullName} · {participant.status}{participant.status === 'ENROLLED' && session.status === 'COMPLETED' && <><button disabled={busy} onClick={() => void act(() => api(`/training/participations/${participant.id}/attendance`, 'POST', { expectedVersion: participant.version, status: 'ATTENDED' }), '已记录出席。')}>出席</button><button disabled={busy} onClick={() => void act(() => api(`/training/participations/${participant.id}/attendance`, 'POST', { expectedVersion: participant.version, status: 'ABSENT' }), '已记录缺席。')}>缺席</button></>}</p>)}</div>}
        {feedbackSession === session.id && canManage && <div><h4>培训反馈</h4>{feedback.error && <p role="alert">{feedback.error}</p>}{feedback.data?.map(item => <p key={item.id}>{item.employee.employeeNo} · {item.employee.fullName} · {item.rating} 分 · {item.comments ?? '无文字反馈'}</p>)}{feedback.data?.length === 0 && <p>暂无已提交反馈。</p>}</div>}
      </article>)}{sessions.data?.length === 0 && <p>暂无培训场次。</p>}
    </section>}
    {!canRead && !canManage && <p>当前账号没有培训访问权限。</p>}
  </section></>;
}

function FeedbackForm({ busy, api, sessionId, act }: { busy: boolean; api: WorkspaceApi; sessionId: string; act: (work: () => Promise<unknown>, success?: string) => Promise<void> }) {
  const [rating, setRating] = useState(5), [comments, setComments] = useState('');
  return <div className="budget-card"><label>培训评分<select value={rating} disabled={busy} onChange={event => setRating(Number(event.target.value))}>{[5, 4, 3, 2, 1].map(value => <option value={value} key={value}>{value} 分</option>)}</select></label><label>反馈<textarea maxLength={2000} value={comments} onChange={event => setComments(event.target.value)} /></label><button disabled={busy} onClick={() => void act(() => api(`/training/sessions/${sessionId}/feedback`, 'POST', { rating, comments }), '培训反馈已提交。')}>提交反馈</button></div>;
}
