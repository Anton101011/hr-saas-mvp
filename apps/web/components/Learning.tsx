'use client';
import { useEffect, useMemo, useState } from 'react';
import type { LearningEmployee, LearningAssignmentPage, MyLearningAssignmentPage } from '@northstar/contracts';
import { formData, useWorkspaceData, type WorkspaceApi } from './workspace-api';
import { LearningManagement } from './LearningManagement';

type AssignmentItem = LearningAssignmentPage['items'][number] & { feedbackSubmitted?: boolean; progress?: { completedActivityIds?: string[]; lastActivityId?: string | null } | null; courseVersion?: { id?: string; courseId?: string; version: number; activities: unknown[] } | null };
type AssignmentPage = Omit<LearningAssignmentPage, 'items'> & { items: AssignmentItem[] } & Partial<Pick<MyLearningAssignmentPage, 'linked'>>;
type CatalogCourse = { id: string; title: string; summary: string | null; category: string | null; selfLearningStatus?: AssignmentItem['status'] | null; versions: Array<{ id: string; version: number; estimatedMinutes: number | null; activities: unknown[] }> };
type CredentialList = { linked: boolean; businessTimeZone: string; items: Array<{ id: string; issuedAt: string; expiresAt: string | null; snapshot: { courseTitle?: string; courseVersion?: number }; courseVersion: { title: string; version: number } }> };
type NominationList = { linked: boolean; items: Array<{ id: string; status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED'; dueDate: string | null; rationale: string; reviewNote: string | null; createdAt: string; reviewedAt: string | null; courseVersion: { title: string; version: number } }> };
type CompetencyEvidenceList = { linked: boolean; items: Array<{ id: string; targetLevel: number; status: string; reviewNote: string | null; createdAt: string; reviewedAt: string | null; courseVersion: { title: string; version: number }; competency: { code: string; name: string }; assessment: { level: number } | null }> };
type TeamLearningOverview = { businessDate: string; assignments: Record<string, number>; overdueAssignments: number; dueSoonAssignments: number; overdueItems: Array<{ id: string; title: string; dueDate: string | null; status: string; employee: { id: string; employeeNo: string; fullName: string }; courseVersion: { title: string } | null }> };
type CompetencyRecommendations = { linked: boolean; profileMapped: boolean; gaps: Array<{ competencyId: string; code: string; name: string; currentLevel: number; targetLevel: number; required: boolean }>; items: Array<{ courseId: string; courseVersionId: string; title: string; category: string | null; version: number; status: string | null; competencies: Array<{ competencyId: string; name: string; currentLevel: number; targetLevel: number; required: boolean }> }> };
type CatalogPath = { id: string; title: string; summary: string | null; versions: Array<{ courses: Array<{ courseVersionId: string; required?: boolean; prerequisiteCourseVersionIds?: string[] }> }> };
type LearningQuestion = { id: string; prompt: string; type: string; options?: string[]; scaleMin?: number; scaleMax?: number };
type AssessmentDetail = { id: string; title: string; questions: LearningQuestion[] };
type SurveyDetail = { id: string; title: string; anonymous: boolean; questions: LearningQuestion[] };
const statuses = { ASSIGNED: '待开始', IN_PROGRESS: '学习中', COMPLETED: '已完成', CANCELLED: '已取消' };
const date = (value: string | null) => value ? new Date(value).toLocaleString('zh-CN') : '未知';
const dateOnly = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString('zh-CN');
export function Learning({ api, file, permissionCodes, tenantPermissionCodes, employeeId }: { api: WorkspaceApi; file: (path: string) => Promise<Blob>; permissionCodes: string[]; tenantPermissionCodes: string[]; employeeId: string | null }) {
  const [mine, setMine] = useState(true);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCategory, setCatalogCategory] = useState('');
  const [status, setStatus] = useState('');
  const [dueState, setDueState] = useState('');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [focusAssignmentId, setFocusAssignmentId] = useState('');
  const [assessmentId, setAssessmentId] = useState(''); const [assessmentAssignmentId, setAssessmentAssignmentId] = useState(''); const [surveyId, setSurveyId] = useState(''); const [surveyAssignmentId, setSurveyAssignmentId] = useState(''); const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [feedbackDrafts, setFeedbackDrafts] = useState<Record<string, { rating: number; comments: string }>>({});
  const canRead = permissionCodes.includes('learning.read');
  const canAssign = permissionCodes.includes('learning.assign');
  const canUpdate = permissionCodes.includes('learning.update_self');
  const params = `page=${page}&pageSize=${catalogOpen && mine ? 100 : 20}${status ? `&status=${status}` : ''}${dueState ? `&dueState=${dueState}` : ''}${!mine && selectedId ? `&employeeId=${encodeURIComponent(selectedId)}` : ''}`;
  const plans = useWorkspaceData<AssignmentPage>(api, canRead ? `/learning-assignments${mine ? '/mine' : ''}?${params}` : null, revision);
  const focusedAssignment = useWorkspaceData<AssignmentItem>(api, canRead && focusAssignmentId ? `/learning-assignments/mine/${encodeURIComponent(focusAssignmentId)}` : null, revision);
  const nominations = useWorkspaceData<NominationList>(api, canRead && mine ? '/learning/nominations/mine' : null, revision);
  const teamQuery = new URLSearchParams(selectedId ? { employeeId: selectedId } : '').toString();
  const teamOverview = useWorkspaceData<TeamLearningOverview>(api, canRead && !mine && !catalogOpen ? `/learning-assignments/team-overview${teamQuery ? `?${teamQuery}` : ''}` : null, revision);
  const credentials = useWorkspaceData<CredentialList>(api, canRead && mine ? '/learning/credentials/mine' : null, revision);
  const competencyEvidence = useWorkspaceData<CompetencyEvidenceList>(api, canRead && mine ? '/learning/competency-evidence/mine' : null, revision);
  const recommendations = useWorkspaceData<CompetencyRecommendations>(api, canRead && mine ? '/learning/recommendations/mine' : null, revision);
  const courses = useWorkspaceData<CatalogCourse[]>(api, canRead && catalogOpen ? '/learning/courses' : null, revision);
  const paths = useWorkspaceData<CatalogPath[]>(api, canRead && catalogOpen ? '/learning/paths' : null, revision);
  const eligible = useWorkspaceData<LearningEmployee[]>(api, canAssign && search ? `/learning-assignments/eligible-employees?search=${encodeURIComponent(search)}` : null, revision);
  const assessment = useWorkspaceData<AssessmentDetail>(api, assessmentId ? `/learning/assessments/${assessmentId}` : null, revision);
  const survey = useWorkspaceData<SurveyDetail>(api, surveyId ? `/learning/surveys/${surveyId}` : null, revision);
  useEffect(() => {
    if (!mine) return;
    const refresh = () => { if (document.visibilityState === 'visible') setRevision(value => value + 1); };
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.removeEventListener('pageshow', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [mine]);
  useEffect(() => {
    const assignmentId = new URLSearchParams(window.location.search).get('assignmentId');
    if (!assignmentId || !/^[0-9a-f-]{36}$/i.test(assignmentId)) return;
    setFocusAssignmentId(assignmentId);
    setCatalogOpen(false); setMine(true); setStatus(''); setDueState(''); setPage(1);
  }, []);
  const displayAssignments = useMemo(() => {
    const items = plans.data?.items ?? [];
    return focusedAssignment.data ? [focusedAssignment.data, ...items.filter(item => item.id !== focusedAssignment.data!.id)] : items;
  }, [plans.data, focusedAssignment.data]);
  const selected = canAssign ? eligible.data?.find(employee => employee.id === selectedId) : undefined;
  const categories = useMemo(() => [...new Set((courses.data ?? []).map(course => course.category).filter((value): value is string => !!value))].sort(), [courses.data]);
  const visibleCourses = useMemo(() => (courses.data ?? []).filter(course => (!catalogCategory || course.category === catalogCategory) && (!catalogSearch || `${course.title} ${course.summary ?? ''} ${course.category ?? ''}`.toLowerCase().includes(catalogSearch.toLowerCase()))), [courses.data, catalogCategory, catalogSearch]);
  const selfStatusForVersion = (versionId: string) => plans.data?.items.find(item => item.courseVersion?.id === versionId && item.status !== 'CANCELLED')?.status ?? courses.data?.find(course => course.versions.some(version => version.id === versionId))?.selfLearningStatus ?? null;
  const act = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try { await work(); setRevision(value => value + 1); if (status) setPage(1); setMessage('已保存，学习计划已刷新。'); }
    catch (failure) { setError(failure instanceof Error ? failure.message : '保存失败，请刷新后重试'); }
    finally { setBusy(false); }
  };
  const openAssignedCourseware = async (assetId: string, assetVersion?: number) => {
    const tab = window.open('about:blank', '_blank');
    if (!tab) { setError('浏览器阻止了新窗口，请允许弹出窗口后重试。'); return; }
    tab.opener = null;
    try {
      const version = typeof assetVersion === 'number' ? `?version=${assetVersion}` : '';
      const content = await api<{ externalUrl?: string; contentUrl?: string; contentPath?: string }>(`/learning/courseware/${assetId}/access-link${version}`);
      const url = content.externalUrl ?? content.contentUrl ?? (content.contentPath ? new URL(content.contentPath, window.location.origin).toString() : undefined);
      if (!url) throw Error('课件暂不可用，请联系培训管理员。');
      tab.location.replace(url);
    } catch (failure) {
      tab.close();
      setError(failure instanceof Error ? failure.message : '课件打开失败。');
    }
  };
  const refresh = () => { setError(''); setMessage(''); setRevision(value => value + 1); };
  const completeActivity = async (assignmentId: string, activityId: string) => {
    const assignment = displayAssignments.find(item => item.id === assignmentId);
    if (!assignment || assignment.progress?.completedActivityIds?.includes(activityId)) return;
    await api(`/learning-assignments/${assignment.id}/progress`, 'PATCH', { expectedVersion: assignment.version, completedActivityIds: [...(assignment.progress?.completedActivityIds ?? []), activityId], lastActivityId: activityId });
  };
  const submitAssessment = () => void act(async () => {
    const attempt = await api<{ passed: boolean | null }>(`/learning/assessments/${assessmentId}/attempts`, 'POST', { answers, assignmentId: assessmentAssignmentId });
    const submittedAssessmentId = assessmentId, submittedAssignmentId = assessmentAssignmentId;
    setAssessmentId(''); setAssessmentAssignmentId(''); setAnswers({});
    if (attempt.passed === true) {
      const assignment = displayAssignments.find(item => item.id === submittedAssignmentId);
      const activity = assignment?.courseVersion?.activities.find(value => !!value && typeof value === 'object' && !Array.isArray(value) && (value as Record<string, unknown>).assessmentId === submittedAssessmentId) as Record<string, unknown> | undefined;
      if (typeof activity?.id === 'string') await completeActivity(submittedAssignmentId, activity.id);
    }
  });
  const submitSurvey = () => void act(async () => {
    const submittedSurveyId = surveyId, submittedAssignmentId = surveyAssignmentId;
    await api(`/learning/surveys/${submittedSurveyId}/responses`, 'POST', { answers, ...(survey.data?.anonymous || !submittedAssignmentId ? {} : { assignmentId: submittedAssignmentId }) });
    setSurveyId(''); setSurveyAssignmentId(''); setAnswers({});
    if (submittedAssignmentId) {
      const assignment = displayAssignments.find(item => item.id === submittedAssignmentId);
      const activity = assignment?.courseVersion?.activities.find(value => !!value && typeof value === 'object' && !Array.isArray(value) && (value as Record<string, unknown>).surveyId === submittedSurveyId) as Record<string, unknown> | undefined;
      if (typeof activity?.id === 'string') await completeActivity(submittedAssignmentId, activity.id);
    }
  });
  const questionForm = (questions: LearningQuestion[], isSurvey: boolean) => <div className="form-grid">{questions.map(question => <fieldset key={question.id}><legend>{question.prompt}</legend>{['single_choice', 'choice', 'true_false'].includes(question.type) && (question.options ?? (question.type === 'true_false' ? ['true', 'false'] : [])).map(option => <label key={option} style={{ flexDirection: 'row', alignItems: 'center' }}><input type="radio" name={question.id} checked={answers[question.id] === option} onChange={() => setAnswers(current => ({ ...current, [question.id]: option }))} />{option}</label>)}{['multiple_choice', 'multi_choice'].includes(question.type) && (question.options ?? []).map(option => <label key={option} style={{ flexDirection: 'row', alignItems: 'center' }}><input type="checkbox" checked={Array.isArray(answers[question.id]) && (answers[question.id] as string[]).includes(option)} onChange={event => setAnswers(current => { const values = Array.isArray(current[question.id]) ? current[question.id] as string[] : []; return { ...current, [question.id]: event.target.checked ? [...values, option] : values.filter(value => value !== option) }; })} />{option}</label>)}{question.type === 'scale' && <input aria-label={question.prompt} type="number" min={question.scaleMin ?? 1} max={question.scaleMax ?? 5} value={String(answers[question.id] ?? '')} onChange={event => setAnswers(current => ({ ...current, [question.id]: Number(event.target.value) }))} />}{['fill_blank', 'written', 'text'].includes(question.type) && <textarea aria-label={question.prompt} value={String(answers[question.id] ?? '')} onChange={event => setAnswers(current => ({ ...current, [question.id]: event.target.value }))} rows={question.type === 'fill_blank' ? 1 : 3} />}</fieldset>)}<button className="primary" disabled={busy} onClick={isSurvey ? submitSurvey : submitAssessment}>{isSurvey ? '提交问卷' : '提交测评'}</button></div>;
  return <><LearningManagement api={api} file={file} permissionCodes={permissionCodes} tenantPermissionCodes={tenantPermissionCodes} /><section className="panel" aria-label="学习计划">
    <div className="panel-heading"><h2>学习计划</h2><button disabled={busy || plans.loading} onClick={refresh}>刷新学习计划</button></div>
    <p className="muted">查看分配的学习任务并记录开始、完成状态。预计分钟仅供安排，不计算工时或薪酬。</p>
    {[error, plans.error, focusedAssignment.error, eligible.error, catalogOpen ? courses.error : '', catalogOpen ? paths.error : ''].filter(Boolean).map((text, index) => <p className="notice" role="alert" key={index}>{text}</p>)}
    {message && <p role="status">{message}</p>}
    {canRead ? <>
      <div className="chart-toolbar"><button disabled={busy} aria-pressed={!catalogOpen} onClick={() => setCatalogOpen(false)}>我的学习</button><button disabled={busy} aria-pressed={catalogOpen} onClick={() => { setCatalogOpen(true); setMine(true); setPage(1); setStatus(''); }}>课程目录</button><button disabled={busy || catalogOpen} aria-pressed={!mine} onClick={() => { setMine(value => !value); setPage(1); setError(''); }}>{mine ? '查看授权范围计划' : '返回我的计划'}</button></div>
      {!catalogOpen && <><label>学习状态<select aria-label="学习状态" value={status} disabled={busy} onChange={event => { setStatus(event.target.value); setPage(1); setError(''); }}><option value="">全部状态</option>{Object.entries(statuses).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label><label>截止日期<select aria-label="按截止日期筛选" value={dueState} disabled={busy} onChange={event => { setDueState(event.target.value); setPage(1); setError(''); }}><option value="">所有截止日期</option><option value="OVERDUE">已逾期</option><option value="DUE_SOON">未来 7 天到期</option><option value="NO_DUE_DATE">未设置截止日</option></select></label></>}
      {!mine && !catalogOpen && <section className="budget-card" aria-label="授权范围学习概览"><h3>授权范围学习概览</h3><p className="muted">数据按当前账号的 learning.read 员工范围统计，日期使用租户业务时区（{teamOverview.data?.businessDate ?? '—'}）。</p>{teamOverview.loading && <p role="status">正在读取团队学习概览…</p>}{teamOverview.error && <p role="alert">{teamOverview.error}</p>}{teamOverview.data && <><div className="budget-grid"><article className="budget-card"><span>待开始</span><strong>{teamOverview.data.assignments.ASSIGNED ?? 0}</strong></article><article className="budget-card"><span>学习中</span><strong>{teamOverview.data.assignments.IN_PROGRESS ?? 0}</strong></article><article className="budget-card"><span>已完成</span><strong>{teamOverview.data.assignments.COMPLETED ?? 0}</strong></article><article className="budget-card"><span>已逾期</span><strong>{teamOverview.data.overdueAssignments}</strong></article><article className="budget-card"><span>7 天内到期</span><strong>{teamOverview.data.dueSoonAssignments}</strong></article></div>{teamOverview.data.overdueItems.length > 0 && <><h4>逾期任务（最多 20 项）</h4>{teamOverview.data.overdueItems.map(item => <article className="leader-history" key={item.id}><div><strong>{item.employee.employeeNo} · {item.employee.fullName}</strong><p>{item.courseVersion?.title ?? item.title} · 截止 {item.dueDate ?? '未设置'} · {statuses[item.status as keyof typeof statuses] ?? item.status}</p></div></article>)}</>}</>}</section>}
    </> : <p className="muted">当前账号未开通学习计划查看权限。</p>}
    {canAssign && !catalogOpen && <section className="budget-card" aria-label="分配与维护所选员工计划">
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
          const reminderText = String(values.reminderOffsets ?? '').trim();
          const reminderOffsets = reminderText ? reminderText.split(',').map(value => Number(value.trim())) : [];
          if (!title || title.length > 200) throw Error('标题需填写 1 至 200 个字符。');
          if (summary.length > 2000) throw Error('学习说明最多 2000 个字符。');
          if (dueDate && (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || !Number.isFinite(Date.parse(`${dueDate}T00:00:00Z`)) || new Date(`${dueDate}T00:00:00Z`).toISOString().slice(0, 10) !== dueDate)) throw Error('请填写有效截止日期。');
          if (duration && (!/^\d+$/.test(duration) || Number(duration) < 1 || Number(duration) > 100000)) throw Error('预计分钟需为 1 至 100000 的整数，或留空。');
          if (reminderOffsets.length > 12 || reminderOffsets.some(value => !Number.isInteger(value) || value < -365 || value > 365) || new Set(reminderOffsets).size !== reminderOffsets.length) throw Error('提醒节点请填写 12 个以内、不重复的整数天数（-365 到 365），留空表示关闭。');
          await api('/learning-assignments', 'POST', { employeeId: selected.id, title, ...(summary ? { summary } : {}), ...(dueDate ? { dueDate } : {}), ...(duration ? { estimatedMinutes: Number(duration) } : {}), reminderOffsets }); form?.reset(); setPage(1);
        });
      }}>
        <h3>分配给 {selected.fullName}</h3>
        <label>学习计划标题<input name="title" required maxLength={200} disabled={busy} /></label>
        <label>学习说明<textarea name="summary" maxLength={2000} rows={3} disabled={busy} style={{ width: '100%', minWidth: 0, maxWidth: '100%' }} /></label>
        <label>截止日期<input name="dueDate" type="date" disabled={busy} /></label>
        <label>预计分钟<input name="estimatedMinutes" type="number" min={1} max={100000} step={1} disabled={busy} /></label>
        <label>提醒节点（距截止日天数）<input name="reminderOffsets" defaultValue="7,3,1,0,-1,-3,-7" disabled={busy} /><small className="muted">逗号分隔；正数为截止前，0 为截止日，负数为逾期后；留空关闭提醒。</small></label>
        <button className="primary" disabled={busy || eligible.loading}>分配学习计划</button>
      </form>}
    </section>}
    {canRead && catalogOpen && <section aria-label="课程目录">
      <h3>发现课程与学习路径</h3>
      <div className="inline-form"><label>搜索课程<input aria-label="搜索课程" value={catalogSearch} onChange={event => setCatalogSearch(event.target.value)} maxLength={100} /></label><label>课程分类<select aria-label="课程分类" value={catalogCategory} onChange={event => setCatalogCategory(event.target.value)}><option value="">全部分类</option>{categories.map(category => <option key={category}>{category}</option>)}</select></label></div>
      {(courses.loading || paths.loading) && <p role="status">正在加载课程目录…</p>}
      <div className="budget-grid">{visibleCourses.map(course => {
        const version = course.versions[0];
        const enrolled = course.selfLearningStatus != null || plans.data?.items.some(item => item.status !== 'CANCELLED' && (item.courseVersion?.courseId === course.id || (item.title === course.title && item.courseVersion?.version === version?.version)));
        return <article className="budget-card" key={course.id}><h4>{course.title}</h4><p>{course.category ?? '课程'} · v{version?.version ?? '—'} · {version?.estimatedMinutes ? `${version.estimatedMinutes} 分钟` : '时长未设置'}</p>{course.summary && <p>{course.summary}</p>}<p>课件活动：{version?.activities.length ?? 0}</p><button className="primary" disabled={busy || plans.loading || enrolled || !employeeId} onClick={() => act(() => api(`/learning/courses/${course.id}/enroll`, 'POST'))}>{enrolled ? '已加入我的学习' : !employeeId ? '账号未绑定员工档案' : '加入学习计划'}</button></article>;
      })}</div>
      {visibleCourses.length === 0 && !courses.loading && <p className="empty">没有符合条件的已发布课程。</p>}
      <h3>学习路径</h3>
      {(paths.data ?? []).map(path => <article className="budget-card" key={path.id}><h4>{path.title}</h4>{path.summary && <p>{path.summary}</p>}<button className="primary" disabled={busy || plans.loading || !employeeId || !(path.versions[0]?.courses ?? []).some(step => step.required !== false) || (path.versions[0]?.courses ?? []).filter(step => step.required !== false).every(step => !!selfStatusForVersion(step.courseVersionId))} onClick={() => act(() => api(`/learning/paths/${path.id}/enroll`, 'POST'))}>加入整条学习路径（必修课程）</button><ol>{(path.versions[0]?.courses ?? []).map((step, index) => {
        const course = courses.data?.find(item => item.versions.some(version => version.id === step.courseVersionId));
        const assignedStatus = selfStatusForVersion(step.courseVersionId);
        const blocked = (step.prerequisiteCourseVersionIds ?? []).some(id => selfStatusForVersion(id) !== 'COMPLETED');
        return <li key={`${step.courseVersionId}-${index}`} style={{ marginBlock: 10 }}><strong>{course?.title ?? '课程'}{step.required === false ? ' · 选修' : ''}</strong><p>{assignedStatus ? statuses[assignedStatus] : blocked ? '完成前置课程后解锁' : '尚未加入学习计划'}</p>{course && !assignedStatus && <button disabled={busy || blocked || !employeeId} onClick={() => act(() => api(`/learning/courses/${course.id}/enroll`, 'POST'))}>{blocked ? '前置课程未完成' : !employeeId ? '账号未绑定员工档案' : '加入此课程'}</button>}</li>;
      })}</ol></article>)}
      {paths.data?.length === 0 && !paths.loading && <p className="empty">暂无已发布的学习路径。</p>}
    </section>}
    {canRead && !catalogOpen && <>
      <h3>{mine ? '我的计划' : selected ? `${selected.employeeNo} · ${selected.fullName} 的计划` : '授权范围计划'}</h3>
      {mine && <section className="budget-card"><h4>主管课程提名</h4>{nominations.loading && <p role="status">正在读取提名状态…</p>}{nominations.error && <p role="alert">{nominations.error}</p>}{nominations.data?.items.map(item => <article className="leader-history" key={item.id}><div><strong>{item.courseVersion.title} · v{item.courseVersion.version}</strong><p>{item.status === 'PENDING' ? '审批中' : item.status === 'APPROVED' ? '已批准' : item.status === 'REJECTED' ? '已拒绝' : '已撤回'} · {item.dueDate ? `建议截止：${dateOnly(item.dueDate)}` : '未设置建议截止日期'}</p><p>提名理由：{item.rationale}</p>{item.reviewNote && <small>审批备注：{item.reviewNote}</small>}</div></article>)}{nominations.data?.items.length === 0 && <p className="empty">暂无主管课程提名。</p>}</section>}
      {mine && <section className="budget-card"><h4>我的学习证书</h4>{credentials.loading && <p role="status">正在读取证书…</p>}{credentials.error && <p role="alert">{credentials.error}</p>}{credentials.data?.items.map(item => { const expired = item.expiresAt != null && new Date(item.expiresAt) <= new Date(); const businessDate = (value: string) => new Date(value).toLocaleDateString('zh-CN', { timeZone: credentials.data?.businessTimeZone }); return <article className="leader-history" key={item.id}><div><strong>{item.snapshot.courseTitle ?? item.courseVersion.title} · v{item.snapshot.courseVersion ?? item.courseVersion.version}</strong><p>签发：{businessDate(item.issuedAt)} · {item.expiresAt ? `有效至：${businessDate(item.expiresAt)}` : '长期有效'}{expired ? ' · 已过期' : ''}</p><small>证书编号：{item.id}</small></div></article>; })}{credentials.data?.items.length === 0 && <p className="empty">完成已启用证书的课程后，证书会显示在这里。</p>}</section>}
      {mine && <section className="budget-card"><h4>岗位能力证据状态</h4><p className="muted">课程目标只作为待审核证据；正式能力等级由授权评估者确认。</p>{competencyEvidence.loading && <p role="status">正在读取能力证据…</p>}{competencyEvidence.error && <p role="alert">{competencyEvidence.error}</p>}{competencyEvidence.data?.items.map(item => <article className="leader-history" key={item.id}><div><strong>{item.competency.code} · {item.competency.name}</strong><p>{item.courseVersion.title} · v{item.courseVersion.version} · 课程目标 {item.targetLevel} 级</p><p>{item.status === 'PENDING' ? '待审核' : item.status === 'APPROVED' ? `已确认：正式评估 ${item.assessment?.level ?? '—'} 级` : '已驳回'}{item.reviewedAt ? ` · ${date(item.reviewedAt)}` : ''}</p>{item.reviewNote && <small>审核说明：{item.reviewNote}</small>}</div></article>)}{competencyEvidence.data?.items.length === 0 && <p className="empty">课程完成后，映射的岗位能力证据会显示在这里。</p>}</section>}
      {mine && recommendations.data?.profileMapped && <section className="budget-card"><h4>岗位能力差距与课程建议</h4>{recommendations.data.gaps.map(gap => <p key={gap.competencyId}>{gap.name}：当前 {gap.currentLevel} 级 / 目标 {gap.targetLevel} 级{gap.required ? ' · 必需' : ''}</p>)}{recommendations.data.items.map(item => <article className="leader-history" key={item.courseVersionId}><div><strong>{item.title} · v{item.version}</strong><p>{item.competencies.map(value => `${value.name} ${value.currentLevel}→${value.targetLevel}级`).join(' · ')}</p>{item.status && <p>学习状态：{statuses[item.status as keyof typeof statuses] ?? item.status}</p>}</div>{!item.status && <button disabled={busy || !employeeId} onClick={() => act(() => api(`/learning/courses/${item.courseId}/enroll`, 'POST'))}>加入学习</button>}</article>)}{recommendations.data.items.length === 0 && <p className="empty">没有找到对应岗位能力差距的课程建议。</p>}</section>}
      {!mine && selectedId && <button disabled={busy} onClick={() => { setSelectedId(''); setPage(1); }}>清除员工筛选</button>}
      {plans.loading && <p role="status">正在读取学习计划…</p>}{focusAssignmentId && focusedAssignment.loading && <p role="status">正在打开通知关联的学习任务…</p>}{focusAssignmentId && focusedAssignment.data && <p role="status">已定位通知关联任务：{focusedAssignment.data.title}。该任务已置顶。</p>}
      {mine && plans.data?.linked === false ? <p className="empty">账号尚未绑定员工档案，暂无法查询本人学习计划。</p> : <>
        {displayAssignments.map(item => <article id={`learning-assignment-${item.id}`} className="budget-card" key={item.id} style={{ overflowWrap: 'anywhere', ...(item.id === focusAssignmentId ? { border: '2px solid #4f46e5' } : {}) }}>
          <h3>{item.title}</h3><p>{statuses[item.status]} · {item.employee.employeeNo} · {item.employee.fullName}</p>
          {item.summary && <p style={{ whiteSpace: 'pre-wrap' }}>{item.summary}</p>}
          <p>截止日期：{item.dueDate ?? '未设置'} · 预计时长：{item.estimatedMinutes == null ? '未设置' : `${item.estimatedMinutes} 分钟`}</p>
          <p>分配时间：{date(item.assignedAt)}{item.status === 'COMPLETED' ? ` · 完成时间：${date(item.completedAt)}` : ''}</p>
          {item.courseVersion && Array.isArray(item.courseVersion.activities) && item.courseVersion.activities.length > 0 && <section aria-label="课程学习内容"><h4>课程内容 · v{item.courseVersion.version}</h4>{item.courseVersion.activities.filter((activity): activity is Record<string, unknown> => !!activity && typeof activity === 'object' && !Array.isArray(activity)).map((activity, index) => { const activityId = typeof activity.id === 'string' ? activity.id : String(index); const assetId = typeof activity.assetId === 'string' ? activity.assetId : null; const assetVersion = typeof activity.assetVersion === 'number' ? activity.assetVersion : undefined; const scorm = activity.assetMediaKind === 'scorm12'; const done = item.progress?.completedActivityIds?.includes(activityId) ?? false; const learnerCanAct = canUpdate && item.employee.id === employeeId && ['ASSIGNED', 'IN_PROGRESS'].includes(item.status); return <div key={activityId} className="leader-history"><div><span>{done ? '✓ ' : ''}{String(activity.title ?? `第 ${index + 1} 项`)}</span>{assetId && !scorm && <button type="button" onClick={() => void openAssignedCourseware(assetId, assetVersion)}>打开课件</button>}{scorm && item.employee.id === employeeId && ['ASSIGNED', 'IN_PROGRESS'].includes(item.status) && <button type="button" disabled={busy} onClick={() => act(async () => { const launch = await api<{ launchUrl: string }>(`/learning/assignments/${item.id}/scorm/${encodeURIComponent(activityId)}/launch`, 'POST'); window.location.assign(launch.launchUrl); })}>开始 SCORM 课程</button>}{learnerCanAct && typeof activity.assessmentId === 'string' && <button type="button" onClick={() => { setAssessmentId(activity.assessmentId as string); setAssessmentAssignmentId(item.id); setAnswers({}); }}>开始测评</button>}{learnerCanAct && typeof activity.surveyId === 'string' && <button type="button" onClick={() => { setSurveyId(activity.surveyId as string); setSurveyAssignmentId(item.id); setAnswers({}); }}>填写问卷</button>}{learnerCanAct && !scorm && <button type="button" disabled={busy} onClick={() => act(() => api(`/learning-assignments/${item.id}/progress`, 'PATCH', { expectedVersion: item.version, completedActivityIds: done ? item.progress?.completedActivityIds?.filter(id => id !== activityId) ?? [] : [...(item.progress?.completedActivityIds ?? []), activityId], lastActivityId: activityId }))}>{done ? '撤销完成' : '标记已学'}</button>}<span>{activity.required === false ? '选修' : '必修'}</span></div></div>; })}</section>}
          {canUpdate && item.employee.id === employeeId && ['ASSIGNED', 'IN_PROGRESS'].includes(item.status) && !(item.courseVersion && item.courseVersion.activities.length > 0) && <button disabled={busy || plans.loading} onClick={() => act(() => api(`/learning-assignments/${item.id}`, 'PATCH', { expectedVersion: item.version, status: item.status === 'ASSIGNED' ? 'IN_PROGRESS' : 'COMPLETED' }))}>{item.status === 'ASSIGNED' ? '开始学习' : '标记完成'}</button>}
          {mine && canUpdate && item.employee.id === employeeId && item.courseVersion && item.status === 'COMPLETED' && <section aria-label="课程评价"><h4>课程评价</h4>{item.feedbackSubmitted ? <p>已提交评价，感谢反馈。</p> : <><div className="chart-toolbar" role="group" aria-label="课程评分">{[1, 2, 3, 4, 5].map(rating => <button type="button" key={rating} aria-pressed={feedbackDrafts[item.id]?.rating === rating} onClick={() => setFeedbackDrafts(value => ({ ...value, [item.id]: { rating, comments: value[item.id]?.comments ?? '' } }))}>{rating} 分</button>)}</div><label>改进建议（选填）<textarea value={feedbackDrafts[item.id]?.comments ?? ''} maxLength={2000} rows={3} onChange={event => setFeedbackDrafts(value => ({ ...value, [item.id]: { rating: value[item.id]?.rating ?? 0, comments: event.target.value } }))} /></label><button type="button" className="primary" disabled={busy || !feedbackDrafts[item.id]?.rating} onClick={() => act(() => api(`/learning-assignments/${item.id}/feedback`, 'POST', feedbackDrafts[item.id]))}>提交课程评价</button><p className="muted">培训运营人员只会看到至少 5 位学员后的匿名汇总，不会看到个人评论。</p></>}</section>}
          {!mine && selected?.id === item.employee.id && !eligible.loading && ['ASSIGNED', 'IN_PROGRESS'].includes(item.status) && <button disabled={busy || plans.loading} onClick={() => act(() => api(`/learning-assignments/${item.id}/cancel`, 'POST', { expectedVersion: item.version }))}>取消分配</button>}
        </article>)}
        {plans.data?.items.length === 0 && <p className="empty">暂无学习计划。</p>}
      </>}
      {assessmentId && <section className="budget-card"><h3>{assessment.data?.title ?? '测评'}</h3>{assessment.loading && <p role="status">正在读取测评…</p>}{assessment.error && <p role="alert">{assessment.error}</p>}{assessment.data && questionForm(assessment.data.questions, false)}<button type="button" onClick={() => { setAssessmentId(''); setAssessmentAssignmentId(''); }}>关闭</button></section>}
      {surveyId && <section className="budget-card"><h3>{survey.data?.title ?? '问卷'}</h3>{survey.data?.anonymous && <p className="muted">此问卷匿名提交。</p>}{survey.loading && <p role="status">正在读取问卷…</p>}{survey.error && <p role="alert">{survey.error}</p>}{survey.data && questionForm(survey.data.questions, true)}<button type="button" onClick={() => { setSurveyId(''); setSurveyAssignmentId(''); }}>关闭</button></section>}
      <nav className="chart-toolbar" aria-label="学习计划分页"><button disabled={busy || plans.loading || page <= 1} onClick={() => setPage(value => value - 1)}>上一页</button><span>第 {page} 页 · 共 {plans.data?.total ?? 0} 条</span><button disabled={busy || plans.loading || !plans.data || page * 20 >= plans.data.total} onClick={() => setPage(value => value + 1)}>下一页</button></nav>
    </>}
  </section></>;
}
