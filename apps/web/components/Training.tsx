'use client';
import { useState } from 'react';
import type { WorkspaceApi } from './workspace-api';
import { formData, useWorkspaceData } from './workspace-api';
import { LearningSessionsAdmin } from './LearningSessionsAdmin';
import { useLocale } from './i18n/LocaleProvider';
type Pair = readonly [zh: string, pt: string];
const statusLabels: Record<string, Pair> = { SCHEDULED: ['已排期', 'Agendada'], COMPLETED: ['已完成', 'Concluída'], CANCELLED: ['已取消', 'Cancelada'], ENROLLED: ['已报名', 'Inscrito'], ATTENDED: ['已出席', 'Presente'], ABSENT: ['缺席', 'Ausente'] };
const useTrainingText = () => { const { locale } = useLocale(), pt = locale === 'pt-BR'; return { locale, l: (zh: string, br: string) => pt ? br : zh, status: (value: string) => statusLabels[value]?.[pt ? 1 : 0] ?? value }; };

type Participant = { id: string; status: string; version: number; employee: { id: string; employeeNo: string; fullName: string } };
type Session = { id: string; startsAt: string; endsAt: string; location: string | null; capacity: number | null; status: string; version: number; course: { id: string; title: string; description: string | null; status: string }; _count: { participants: number }; myParticipation: { id: string; status: string; version: number; feedback: { id: string } | null } | null };
type Feedback = { id: string; rating: number; comments: string | null; submittedAt: string; employee: { employeeNo: string; fullName: string } };

export function Training({ api, canRead, canManage, canEnroll, canFeedback, canAttendance, permissionCodes, tenantPermissionCodes }: { api: WorkspaceApi; canRead: boolean; canManage: boolean; canEnroll: boolean; canFeedback: boolean; canAttendance: boolean; permissionCodes: string[]; tenantPermissionCodes: string[] }) {
  const { locale, l, status } = useTrainingText();
  const [revision, setRevision] = useState(0), [selected, setSelected] = useState(''), [feedbackSession, setFeedbackSession] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const sessions = useWorkspaceData<Session[]>(api, canRead ? '/training/sessions' : null, revision);
  const participants = useWorkspaceData<Participant[]>(api, selected && canAttendance ? `/training/sessions/${selected}/participants` : null, revision);
  const feedback = useWorkspaceData<Feedback[]>(api, feedbackSession && canManage ? `/training/sessions/${feedbackSession}/feedback` : null, revision);
  const act = async (work: () => Promise<unknown>, success = l('培训信息已更新。','Treinamento atualizado.')) => {
    if (busy) return; setBusy(true); setError(''); setMessage('');
    try { await work(); setRevision(value => value + 1); setMessage(success); }
    catch (failure) { setError(failure instanceof Error ? failure.message : l('操作失败，请刷新后重试。','Não foi possível concluir. Atualize e tente novamente.')); }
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
    }, l('课程已发布，培训场次已创建。','Curso publicado e turma criada.'));
  };
  return <><LearningSessionsAdmin api={api} permissionCodes={permissionCodes} tenantPermissionCodes={tenantPermissionCodes} /><section className="panel" aria-label={l('培训工作区','Área de treinamentos')}>
    <div className="panel-heading"><h2>{l('培训课程与场次','Cursos e turmas de treinamento')}</h2><button disabled={busy} onClick={() => setRevision(value => value + 1)}>{l('刷新','Atualizar')}</button></div>
    <p className="muted">{l('管理课程和场次，员工自行报名；HR 在场次结束后记录参与情况，出席员工可提交反馈。不包含考试或自动能力评分。','Gerencie cursos e turmas; os colaboradores se inscrevem por conta própria. O RH registra a presença após a turma e quem participou pode enviar avaliação. Não inclui provas nem avaliação automática de competências.')}</p>
    {error && <p role="alert" className="notice">{error}</p>}{message && <p role="status">{message}</p>}
    {canManage && <form className="budget-card" aria-label={l('创建培训课程和场次','Criar curso e turma')} onSubmit={createCourseSession}>
      <h3>{l('创建并发布课程与场次','Criar e publicar curso e turma')}</h3><label>{l('课程名称','Nome do curso')}<input name="title" required maxLength={200} /></label><label>{l('课程说明','Descrição do curso')}<textarea name="description" maxLength={4000} /></label>
      <label>{l('开始时间','Início')}<input name="startsAt" type="datetime-local" required /></label><label>{l('结束时间','Término')}<input name="endsAt" type="datetime-local" required /></label><label>{l('地点或会议链接','Local ou link da reunião')}<input name="location" maxLength={200} /></label><label>{l('名额上限','Vagas')}<input name="capacity" type="number" min={1} max={5000} /></label><button disabled={busy}>{l('保存并发布场次','Salvar e publicar turma')}</button>
    </form>}
    {canRead && <section><h3>{l('场次','Turmas')}</h3>{sessions.error && <p role="alert">{sessions.error}</p>}{sessions.loading && <p role="status">{l('正在读取场次…','Carregando turmas…')}</p>}
      {sessions.data?.map(session => <article className="budget-card" key={session.id}><h3>{session.course.title}</h3><p>{new Date(session.startsAt).toLocaleString(locale)} {l('至', 'até')} {new Date(session.endsAt).toLocaleString(locale)} · {session.location ?? l('未指定地点','Local não informado')}</p><p>{l('状态：', 'Status: ')}{status(session.status)} · {l('已报名', 'Inscritos:')} {session._count.participants}{session.capacity ? ` / ${session.capacity}` : ''}</p>{session.course.description && <p>{session.course.description}</p>}
        {canEnroll && session.status === 'SCHEDULED' && !session.myParticipation && <button disabled={busy} onClick={() => void act(() => api(`/training/sessions/${session.id}/enroll`, 'POST'), l('报名成功。','Inscrição realizada.'))}>{l('报名参加','Inscrever-me')}</button>}
        {session.myParticipation && <p>{l('我的参与状态：', 'Minha participação: ')}{status(session.myParticipation.status)}</p>}
        {canManage && session.status === 'SCHEDULED' && <><button disabled={busy} onClick={() => void act(() => api(`/training/sessions/${session.id}`, 'PATCH', { expectedVersion: session.version, status: 'COMPLETED' }), l('场次已标记完成。','Turma marcada como concluída.'))}>{l('结束场次','Encerrar turma')}</button><button disabled={busy} onClick={() => void act(() => api(`/training/sessions/${session.id}`, 'PATCH', { expectedVersion: session.version, status: 'CANCELLED' }), l('场次已取消。','Turma cancelada.'))}>{l('取消场次','Cancelar turma')}</button></>}
        {canFeedback && session.status === 'COMPLETED' && session.myParticipation?.status === 'ATTENDED' && !session.myParticipation.feedback && <FeedbackForm busy={busy} api={api} sessionId={session.id} act={act} />}
        {canAttendance && <button disabled={busy} onClick={() => setSelected(value => value === session.id ? '' : session.id)}>{selected === session.id ? l('隐藏参与名单','Ocultar participantes') : l('记录出席','Registrar presença')}</button>}
        {canManage && <button disabled={busy} onClick={() => setFeedbackSession(value => value === session.id ? '' : session.id)}>{feedbackSession === session.id ? l('隐藏反馈','Ocultar avaliações') : l('查看培训反馈','Ver avaliações')}</button>}
        {selected === session.id && canAttendance && <div><h4>{l('参与记录','Participantes')}</h4>{participants.error && <p role="alert">{participants.error}</p>}{participants.data?.map(participant => <p key={participant.id}>{participant.employee.employeeNo} · {participant.employee.fullName} · {status(participant.status)}{participant.status === 'ENROLLED' && session.status === 'COMPLETED' && <><button disabled={busy} onClick={() => void act(() => api(`/training/participations/${participant.id}/attendance`, 'POST', { expectedVersion: participant.version, status: 'ATTENDED' }), l('已记录出席。','Presença registrada.'))}>{l('出席','Presente')}</button><button disabled={busy} onClick={() => void act(() => api(`/training/participations/${participant.id}/attendance`, 'POST', { expectedVersion: participant.version, status: 'ABSENT' }), l('已记录缺席。','Falta registrada.'))}>{l('缺席','Ausente')}</button></>}</p>)}</div>}
        {feedbackSession === session.id && canManage && <div><h4>{l('培训反馈','Avaliações do treinamento')}</h4>{feedback.error && <p role="alert">{feedback.error}</p>}{feedback.data?.map(item => <p key={item.id}>{item.employee.employeeNo} · {item.employee.fullName} · {item.rating} {l('分', 'pts')} · {item.comments ?? l('无文字反馈','Sem comentário')}</p>)}{feedback.data?.length === 0 && <p>{l('暂无已提交反馈。','Nenhuma avaliação enviada.')}</p>}</div>}
      </article>)}{sessions.data?.length === 0 && <p>{l('暂无培训场次。','Nenhuma turma de treinamento.')}</p>}
    </section>}
    {!canRead && !canManage && <p>{l('当前账号没有培训访问权限。','Sua conta não tem acesso a treinamentos.')}</p>}
  </section></>;
}

function FeedbackForm({ busy, api, sessionId, act }: { busy: boolean; api: WorkspaceApi; sessionId: string; act: (work: () => Promise<unknown>, success?: string) => Promise<void> }) {
  const { l } = useTrainingText();
  const [rating, setRating] = useState(5), [comments, setComments] = useState('');
  return <div className="budget-card"><label>{l('培训评分','Nota do treinamento')}<select value={rating} disabled={busy} onChange={event => setRating(Number(event.target.value))}>{[5, 4, 3, 2, 1].map(value => <option value={value} key={value}>{value} {l('分', 'pts')}</option>)}</select></label><label>{l('反馈','Comentário')}<textarea maxLength={2000} value={comments} onChange={event => setComments(event.target.value)} /></label><button disabled={busy} onClick={() => void act(() => api(`/training/sessions/${sessionId}/feedback`, 'POST', { rating, comments }), l('培训反馈已提交。','Avaliação enviada.'))}>{l('提交反馈','Enviar avaliação')}</button></div>;
}
