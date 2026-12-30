import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Linking, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { useRemote } from '../src/use-remote';
import { useSession } from '../src/session';
import { Action, RemoteStatus, ui } from '../src/ui';
import { useLocale } from '../src/i18n';
import { mobileApiBase } from '../src/config';

type Activity = { id: string; title: string; type?: string; required?: boolean; assetId?: string; assetVersion?: number; assetMediaKind?: string; externalUrl?: string; assessmentId?: string; surveyId?: string; questions?: Question[] };
type Question = { id: string; prompt: string; type: string; options?: string[]; scaleMin?: number; scaleMax?: number };
type Assignment = { employee: { id: string; employeeNo: string; fullName: string }; id: string; title: string; summary: string | null; dueDate: string | null; estimatedMinutes: number | null; status: 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'; completedAt: string | null; assignedAt: string | null; version: number; feedbackSubmitted?: boolean; progress?: { completedActivityIds?: string[]; lastActivityId?: string | null }; courseVersion?: { id?: string; courseId?: string; version: number; activities: Activity[] } | null };
type AssignmentPage = { linked?: boolean; items: Assignment[]; total: number };
type TeamLearningOverview = { businessDate: string; assignments: Record<string, number>; overdueAssignments: number; dueSoonAssignments: number; overdueItems: Array<{ id: string; title: string; dueDate: string | null; status: string; employee: { id: string; employeeNo: string; fullName: string }; courseVersion: { title: string } | null }> };
type CredentialList = { linked: boolean; businessTimeZone: string; items: Array<{ id: string; issuedAt: string; expiresAt: string | null; revokedAt: string | null; revokeReason: string | null; snapshot: { courseTitle?: string; courseVersion?: number }; courseVersion: { title: string; version: number } }> };
type NominationList = { linked: boolean; items: Array<{ id: string; status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED'; dueDate: string | null; rationale: string; reviewNote: string | null; createdAt: string; reviewedAt: string | null; courseVersion: { title: string; version: number } }> };
type CompetencyEvidenceList = { linked: boolean; items: Array<{ id: string; targetLevel: number; status: string; reviewNote: string | null; createdAt: string; reviewedAt: string | null; courseVersion: { title: string; version: number }; competency: { code: string; name: string }; assessment: { level: number } | null }> };
type CompetencyRecommendations = { linked: boolean; profileMapped: boolean; gaps: Array<{ competencyId: string; name: string; currentLevel: number; targetLevel: number; required: boolean }>; items: Array<{ courseId: string; courseVersionId: string; title: string; version: number; status: string | null; competencies: Array<{ name: string; currentLevel: number; targetLevel: number }> }> };
type Course = { id: string; title: string; summary: string | null; category: string | null; status: string; selfLearningStatus?: Assignment['status'] | null; versions: { id: string; version: number; activities: Activity[]; estimatedMinutes: number | null }[] };
type Path = { id: string; title: string; summary: string | null; versions: { courses: { courseVersionId: string; required?: boolean; prerequisiteCourseVersionIds?: string[] }[] }[] };
type Assessment = { id: string; title: string; passPercent: number; questions: Question[] };
type Survey = { id: string; title: string; anonymous: boolean; questions: Question[] };
type CoursewareAccessLink = { externalUrl?: string; contentUrl?: string; contentPath?: string; fileName?: string; mimeType?: string };

const statuses = { ASSIGNED: ['待开始', 'A iniciar'], IN_PROGRESS: ['学习中', 'Em andamento'], COMPLETED: ['已完成', 'Concluído'], CANCELLED: ['已取消', 'Cancelado'] };
export function LearningScreen({ assignmentId }: { assignmentId?: string | null }) {
  const { api, context } = useSession();
  const { locale } = useLocale();
  const pt = locale === 'pt-BR';
  const label = (zh: string, br: string) => pt ? br : zh;
  const [page, setPage] = useState<'mine' | 'catalog'>('mine');
  const [assignmentPage, setAssignmentPage] = useState(1);
  const [status, setStatus] = useState('');
  const [dueState, setDueState] = useState('');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCategory, setCatalogCategory] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const [assessmentId, setAssessmentId] = useState(''), [assessmentAssignmentId, setAssessmentAssignmentId] = useState(''), [surveyTarget, setSurveyTarget] = useState<Activity | null>(null), [surveyAssignmentId, setSurveyAssignmentId] = useState(''), [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [feedbackDrafts, setFeedbackDrafts] = useState<Record<string, { rating: number; comments: string }>>({});
  const canRead = !!context?.permissionCodes.includes('learning.read');
  const canUpdate = !!context?.permissionCodes.includes('learning.update_self');
  const canViewScope = !!context?.grants.some(grant => grant.permissionCodes.includes('learning.read') && ['TENANT', 'ORG_SUBTREE', 'SELECTED_ORGS'].includes(grant.dataScope));
  const assignments = useRemote<AssignmentPage>(canRead ? `/learning-assignments/mine?page=${assignmentPage}&pageSize=50${status ? `&status=${status}` : ''}${dueState ? `&dueState=${dueState}` : ''}` : null);
  const focusedAssignment = useRemote<Assignment>(canRead && assignmentId ? `/learning-assignments/mine/${encodeURIComponent(assignmentId)}` : null);
  const teamOverview = useRemote<TeamLearningOverview>(canRead && canViewScope ? '/learning-assignments/team-overview' : null);
  const credentials = useRemote<CredentialList>(canRead ? '/learning/credentials/mine' : null);
  const nominations = useRemote<NominationList>(canRead ? '/learning/nominations/mine' : null);
  const competencyEvidence = useRemote<CompetencyEvidenceList>(canRead ? '/learning/competency-evidence/mine' : null);
  const recommendations = useRemote<CompetencyRecommendations>(canRead ? '/learning/recommendations/mine' : null);
  const courses = useRemote<Course[]>(canRead && page === 'catalog' ? '/learning/courses' : null);
  const paths = useRemote<Path[]>(canRead && page === 'catalog' ? '/learning/paths' : null);
  const assessment = useRemote<Assessment>(assessmentId ? `/learning/assessments/${assessmentId}` : null);
  const survey = useRemote<Survey>(surveyTarget?.surveyId ? `/learning/surveys/${surveyTarget.surveyId}` : null);
  const labelStatus = (status: Assignment['status']) => statuses[status][pt ? 1 : 0];
  const reload = useCallback(() => { setError(''); assignments.reload(); focusedAssignment.reload(); teamOverview.reload(); credentials.reload(); nominations.reload(); competencyEvidence.reload(); recommendations.reload(); if (page === 'catalog') { courses.reload(); paths.reload(); } }, [page, assignments.reload, focusedAssignment.reload, teamOverview.reload, credentials.reload, nominations.reload, competencyEvidence.reload, recommendations.reload, courses.reload, paths.reload]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') reload(); });
    return () => subscription.remove();
  }, [reload]);
  const catalogCategories = useMemo(() => [...new Set((courses.data ?? []).map(course => course.category).filter((value): value is string => !!value))].sort(), [courses.data]);
  const visibleCourses = useMemo(() => (courses.data ?? []).filter(course => (!catalogCategory || course.category === catalogCategory) && (!catalogSearch || `${course.title} ${course.summary ?? ''} ${course.category ?? ''}`.toLowerCase().includes(catalogSearch.toLowerCase()))), [courses.data, catalogCategory, catalogSearch]);
  const completedIds = (item: Assignment) => item.progress?.completedActivityIds ?? [];
  const activityRows = useMemo(() => {
    const items = assignments.data?.items ?? [];
    const ordered = focusedAssignment.data ? [focusedAssignment.data, ...items.filter(item => item.id !== focusedAssignment.data!.id)] : items;
    return ordered.map(item => ({ item, activities: item.courseVersion?.activities ?? [] }));
  }, [assignments.data, focusedAssignment.data]);
  const run = async (work: () => Promise<unknown>, success?: string) => {
    if (!api || busy) return;
    setBusy(true); setError(''); setMessage('');
    try { await work(); setMessage(success ?? label('已保存。', 'Salvo.')); reload(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : label('操作失败，请刷新后重试。', 'Falha na operação. Atualize e tente novamente.')); }
    finally { setBusy(false); }
  };
  const markActivity = (item: Assignment, activity: Activity) => {
    const done = new Set(completedIds(item)); done.add(activity.id);
    void run(() => api!.request(`/learning-assignments/${item.id}/progress`, { method: 'PATCH', body: JSON.stringify({ expectedVersion: item.version, completedActivityIds: [...done], lastActivityId: activity.id }) }), label('学习进度已更新。', 'Progresso atualizado.'));
  };
  const completeActivity = async (assignmentId: string, activityId: string) => {
    const item = assignments.data?.items.find(value => value.id === assignmentId) ?? (focusedAssignment.data?.id === assignmentId ? focusedAssignment.data : undefined);
    if (!item || completedIds(item).includes(activityId)) return;
    await api!.request(`/learning-assignments/${item.id}/progress`, { method: 'PATCH', body: JSON.stringify({ expectedVersion: item.version, completedActivityIds: [...completedIds(item), activityId], lastActivityId: activityId }) });
  };
  const isAssigned = (course: Course) => course.selfLearningStatus != null || (assignments.data?.items.some(item => item.courseVersion?.courseId ? item.courseVersion.courseId === course.id : item.title === course.title && item.courseVersion?.version === course.versions[0]?.version) ?? false);
  const enrollCourse = (course: Course) => void run(async () => {
    await api!.request(`/learning/courses/${course.id}/enroll`, { method: 'POST' });
    setPage('mine');
    setAssignmentPage(1);
    assignments.reload();
    courses.reload();
  }, label('课程已加入我的学习计划。', 'Curso adicionado ao meu plano de aprendizagem.'));
  const enrollPath = (pathId: string) => void run(async () => {
    await api!.request(`/learning/paths/${pathId}/enroll`, { method: 'POST' });
    setPage('mine');
    setAssignmentPage(1);
    assignments.reload();
    courses.reload();
  }, label('学习路径已加入计划。', 'Trilha adicionada ao plano.'));
  const openCourseware = async (activity: Activity) => {
    if (!api || !activity.assetId || busy) return;
    setError(''); setMessage('');
    setBusy(true);
    try {
      const access = await api.request<CoursewareAccessLink>(`/learning/courseware/${activity.assetId}/access-link${activity.assetVersion ? `?version=${activity.assetVersion}` : ''}`);
      if (access?.externalUrl) await Linking.openURL(access.externalUrl);
      else if (access?.contentUrl || access?.contentPath) {
        const url = access.contentUrl ?? new URL(access.contentPath!, new URL(mobileApiBase).origin).toString();
        const originalName = access.fileName?.split(/[\\/]/).pop()?.replace(/[^\p{L}\p{N}._-]/gu, '_') || `courseware-${activity.assetId}`;
        const extension = originalName.match(/\.[\p{L}\p{N}]{1,12}$/u)?.[0] ?? '';
        const stem = extension ? originalName.slice(0, -extension.length) : originalName;
        const file = await File.downloadFileAsync(url, new File(Paths.cache, `${stem}-${Date.now()}${extension}`));
        const previewOptions = access.mimeType ? { mimeType: access.mimeType } : undefined;
        if (await File.canPreview(file, previewOptions)) await file.preview({ ...previewOptions, title: activity.title });
        else await Linking.openURL(url);
      } else setError(label('暂时无法打开此课件，请刷新后重试。', 'Não foi possível abrir este material. Atualize e tente novamente.'));
    } catch (failure) { setError(failure instanceof Error ? failure.message : label('无法打开课件。', 'Não foi possível abrir o material.')); }
    finally { setBusy(false); }
  };
  const updateAnswer = (id: string, value: unknown, multiple = false) => setAnswers(current => {
    if (!multiple) return { ...current, [id]: value };
    const values = Array.isArray(current[id]) ? current[id] as string[] : [];
    return { ...current, [id]: values.includes(String(value)) ? values.filter(item => item !== value) : [...values, String(value)] };
  });
  const submitAssessment = () => void run(async () => {
    const attempt = await api!.request<{ passed: boolean | null }>(`/learning/assessments/${assessmentId}/attempts`, { method: 'POST', body: JSON.stringify({ answers, assignmentId: assessmentAssignmentId }) });
    const submittedAssessmentId = assessmentId, submittedAssignmentId = assessmentAssignmentId;
    setAssessmentId(''); setAssessmentAssignmentId(''); setAnswers({});
    if (attempt.passed === true) {
      const item = assignments.data?.items.find(value => value.id === submittedAssignmentId) ?? (focusedAssignment.data?.id === submittedAssignmentId ? focusedAssignment.data : undefined);
      const activity = item?.courseVersion?.activities.find(value => value.assessmentId === submittedAssessmentId);
      if (activity) await completeActivity(submittedAssignmentId, activity.id);
    }
  }, label('测评已提交。', 'Avaliação enviada.'));
  const submitSurvey = (activity: Activity) => void run(async () => { if (!activity.surveyId) throw new Error(label('问卷尚未关联。', 'A pesquisa ainda não está vinculada.')); const submittedAssignmentId = surveyAssignmentId; await api!.request(`/learning/surveys/${activity.surveyId}/responses`, { method: 'POST', body: JSON.stringify({ answers, ...(survey.data?.anonymous || !submittedAssignmentId ? {} : { assignmentId: submittedAssignmentId }) }) }); setSurveyTarget(null); setSurveyAssignmentId(''); setAnswers({}); if (submittedAssignmentId) await completeActivity(submittedAssignmentId, activity.id); }, label('问卷已提交。', 'Pesquisa enviada.'));
  const questionForm = (questions: Question[], survey = false) => <View style={ui.card}>{questions.map(question => <View key={question.id} style={{ gap: 8 }}><Text style={ui.label}>{question.prompt}</Text>{['single_choice', 'choice', 'true_false'].includes(question.type) && (question.options ?? (question.type === 'true_false' ? ['true', 'false'] : [])).map(option => <Action key={option} title={String(option)} secondary={answers[question.id] !== option} disabled={busy} onPress={() => updateAnswer(question.id, option)} />)}{['multiple_choice', 'multi_choice'].includes(question.type) && (question.options ?? []).map(option => <Action key={option} title={`${Array.isArray(answers[question.id]) && (answers[question.id] as string[]).includes(option) ? '✓ ' : ''}${option}`} secondary disabled={busy} onPress={() => updateAnswer(question.id, option, true)} />)}{question.type === 'scale' && <View style={ui.row}>{Array.from({ length: Math.min(10, Math.max(2, Number(question.scaleMax ?? 5) - Number(question.scaleMin ?? 1) + 1)) }, (_, i) => Number(question.scaleMin ?? 1) + i).map(value => <Action key={value} title={String(value)} secondary={answers[question.id] !== value} disabled={busy} onPress={() => updateAnswer(question.id, value)} />)}</View>}{['fill_blank', 'written', 'text'].includes(question.type) && <TextInput accessibilityLabel={question.prompt} value={String(answers[question.id] ?? '')} onChangeText={value => updateAnswer(question.id, value)} multiline={question.type !== 'fill_blank'} style={ui.input} placeholder={label('填写答案', 'Digite sua resposta')} />}</View>)}<Action title={label(survey ? '提交问卷' : '提交测评', survey ? 'Enviar pesquisa' : 'Enviar avaliação')} disabled={busy} onPress={survey && surveyTarget ? () => submitSurvey(surveyTarget) : submitAssessment} /></View>;

  const refreshing = assignments.loading || (canViewScope && teamOverview.loading) || credentials.loading || nominations.loading || competencyEvidence.loading || recommendations.loading || (page === 'catalog' && (courses.loading || paths.loading));
  return <ScrollView style={ui.page} contentContainerStyle={ui.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} />}>
    <Text style={ui.title}>{label('学习计划', 'Aprendizagem')}</Text>
    <Text style={ui.subtitle}>{label('查看必修课程、学习路径与进度。完成的活动会保存到个人学习记录。', 'Consulte cursos, trilhas e progresso. As atividades concluídas ficam salvas no seu histórico.')}</Text>
    {!canRead ? <Text style={ui.subtitle}>{label('当前账号未开通学习权限。', 'Esta conta não tem permissão de aprendizagem.')}</Text> : <>
      <View style={ui.row}><Action title={label('我的计划', 'Meu plano')} secondary={page !== 'mine'} disabled={busy} onPress={() => { setPage('mine'); setAssignmentPage(1); }} /><Action title={label('课程目录', 'Catálogo')} secondary={page !== 'catalog'} disabled={busy} onPress={() => setPage('catalog')} /><Action title={label('刷新', 'Atualizar')} secondary disabled={busy} onPress={reload} /></View>
      {page === 'mine' && <><View style={ui.row}><Action title={label('全部状态', 'Todos os status')} secondary={status !== ''} disabled={busy} onPress={() => { setStatus(''); setAssignmentPage(1); }} />{(Object.keys(statuses) as Array<keyof typeof statuses>).map(value => <Action key={value} title={statuses[value][pt ? 1 : 0]} secondary={status !== value} disabled={busy} onPress={() => { setStatus(value); setAssignmentPage(1); }} />)}</View><View style={ui.row}><Action title={label('所有截止日期', 'Todos os prazos')} secondary={dueState !== ''} disabled={busy} onPress={() => { setDueState(''); setAssignmentPage(1); }} /><Action title={label('已逾期', 'Atrasadas')} secondary={dueState !== 'OVERDUE'} disabled={busy} onPress={() => { setDueState('OVERDUE'); setAssignmentPage(1); }} /><Action title={label('7 天内到期', 'Vencem em 7 dias')} secondary={dueState !== 'DUE_SOON'} disabled={busy} onPress={() => { setDueState('DUE_SOON'); setAssignmentPage(1); }} /></View></>}
      {!!message && <Text accessibilityRole="alert" style={ui.body}>{message}</Text>}{!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
      {page === 'mine' && canViewScope && <View style={ui.card}><Text style={ui.section}>{label('授权范围学习概览', 'Resumo do escopo autorizado')}</Text><Text style={ui.subtitle}>{label('按当前 learning.read 员工数据范围统计 · 业务日期 ', 'Dentro do escopo de colaboradores learning.read · data do negócio ')}{teamOverview.data?.businessDate ?? '—'}</Text><RemoteStatus {...teamOverview} reload={reload} /><Text style={ui.body}>{label('待开始', 'A iniciar')} {teamOverview.data?.assignments.ASSIGNED ?? 0} · {label('学习中', 'Em andamento')} {teamOverview.data?.assignments.IN_PROGRESS ?? 0} · {label('已完成', 'Concluído')} {teamOverview.data?.assignments.COMPLETED ?? 0}</Text><Text style={ui.body}>{label('已逾期', 'Atrasados')} {teamOverview.data?.overdueAssignments ?? 0} · {label('7 天内到期', 'Vencem em 7 dias')} {teamOverview.data?.dueSoonAssignments ?? 0}</Text>{teamOverview.data?.overdueItems.map(item => <View key={item.id} style={{ borderTopWidth: 1, borderColor: '#e5e9f2', paddingTop: 8 }}><Text style={ui.label}>{item.employee.employeeNo} · {item.employee.fullName}</Text><Text style={ui.subtitle}>{item.courseVersion?.title ?? item.title} · {item.dueDate ?? label('无截止日', 'Sem prazo')} · {labelStatus(item.status as Assignment['status'])}</Text></View>)}</View>}
      {page === 'mine' ? <><RemoteStatus {...assignments} reload={reload} />{assignmentId && <View style={ui.card}><Text style={ui.section}>{label('通知关联的学习任务', 'Tarefa vinculada à notificação')}</Text><RemoteStatus {...focusedAssignment} reload={reload} /><Text style={ui.subtitle}>{focusedAssignment.data?.title ?? ''}</Text></View>}<Text style={ui.section}>{label('主管课程提名', 'Indicações do gestor')}</Text><RemoteStatus {...nominations} reload={reload} />{nominations.data?.items.map(item => <View style={ui.card} key={item.id}><Text style={ui.label}>{item.courseVersion.title} · v{item.courseVersion.version}</Text><Text style={ui.subtitle}>{item.status === 'PENDING' ? label('审批中', 'Pendente') : item.status === 'APPROVED' ? label('已批准', 'Aprovada') : item.status === 'REJECTED' ? label('已拒绝', 'Rejeitada') : label('已撤回', 'Cancelada')} · {item.dueDate ? `${label('建议截止：', 'Prazo sugerido: ')}${new Date(`${item.dueDate}T12:00:00`).toLocaleDateString(locale)}` : label('未设置建议截止日期', 'Sem prazo sugerido')}</Text><Text style={ui.body}>{label('提名理由：', 'Motivo: ')}{item.rationale}</Text>{!!item.reviewNote && <Text style={ui.subtitle}>{label('审批备注：', 'Nota: ')}{item.reviewNote}</Text>}</View>)}{nominations.data?.items.length === 0 && <Text style={ui.subtitle}>{label('暂无主管课程提名。', 'Nenhuma indicação do gestor.')}</Text>}<Text style={ui.section}>{label('我的学习证书', 'Meus certificados')}</Text><RemoteStatus {...credentials} reload={reload} />{credentials.data?.items.map(item => <View style={ui.card} key={item.id}><Text style={ui.label}>{item.snapshot.courseTitle ?? item.courseVersion.title} · v{item.snapshot.courseVersion ?? item.courseVersion.version}</Text><Text style={ui.subtitle}>{item.revokedAt ? `${label('已撤销：', 'Revogado: ')}${new Date(item.revokedAt).toLocaleDateString(locale, { timeZone: credentials.data?.businessTimeZone })} · ${item.revokeReason ?? ''}` : `${label('签发：', 'Emitido: ')}${new Date(item.issuedAt).toLocaleDateString(locale, { timeZone: credentials.data?.businessTimeZone })} · ${item.expiresAt ? `${label('有效至：', 'Válido até: ')}${new Date(item.expiresAt).toLocaleDateString(locale, { timeZone: credentials.data?.businessTimeZone })}` : label('长期有效', 'Permanente')}`}</Text><Text style={ui.subtitle}>{label('证书编号：', 'Certificado: ')}{item.id}</Text></View>)}{credentials.data?.items.length === 0 && <Text style={ui.subtitle}>{label('完成已启用证书的课程后，证书会显示在这里。', 'Os certificados aparecem aqui após concluir um curso certificado.')}</Text>}
        <Text style={ui.section}>{label('岗位能力证据状态', 'Status das evidências de competência')}</Text>
        {competencyEvidence.loading && <Text style={ui.subtitle}>{label('正在读取能力证据…', 'Carregando evidências…')}</Text>}
        {competencyEvidence.error && <Text accessibilityRole="alert" style={ui.error}>{competencyEvidence.error}</Text>}
        {competencyEvidence.data?.items.map(item => <View style={ui.card} key={item.id}>
          <Text style={ui.label}>{item.competency.code} · {item.competency.name}</Text>
          <Text style={ui.subtitle}>{item.courseVersion.title} · v{item.courseVersion.version} · {label('课程目标 ', 'Meta do curso ')}{item.targetLevel}</Text>
          <Text style={ui.subtitle}>{item.status === 'PENDING' ? label('待审核', 'Pendente') : item.status === 'APPROVED' ? `${label('已确认：正式评估 ', 'Aprovado: avaliação formal ')}${item.assessment?.level ?? '—'}` : label('已驳回', 'Rejeitado')}{item.reviewedAt ? ` · ${new Date(item.reviewedAt).toLocaleDateString(locale)}` : ''}</Text>
          {!!item.reviewNote && <Text style={ui.subtitle}>{label('审核说明：', 'Nota: ')}{item.reviewNote}</Text>}
        </View>)}
        {competencyEvidence.data?.items.length === 0 && <Text style={ui.subtitle}>{label('课程完成后，映射的岗位能力证据会显示在这里。', 'As evidências mapeadas aparecerão após concluir um curso.')}</Text>}
        {recommendations.data?.profileMapped && <><Text style={ui.section}>{label('岗位能力与课程建议', 'Competências e cursos recomendados')}</Text><RemoteStatus {...recommendations} reload={reload} />{recommendations.data.gaps.map(gap => <Text style={ui.subtitle} key={gap.competencyId}>{gap.name} · {gap.currentLevel}/{gap.targetLevel}{gap.required ? ` · ${label('必需', 'Obrigatório')}` : ''}</Text>)}{recommendations.data.items.map(item => <View style={ui.card} key={item.courseVersionId}><Text style={ui.label}>{item.title} · v{item.version}</Text><Text style={ui.subtitle}>{item.competencies.map(value => `${value.name} ${value.currentLevel}→${value.targetLevel}`).join(' · ')}</Text><Action title={item.status ? label('已在学习计划中', 'Já está no plano') : label('前往课程目录', 'Abrir catálogo')} secondary disabled={busy} onPress={() => setPage('catalog')} /></View>)}</>}{assignments.data?.linked === false && <Text style={ui.subtitle}>{label('账号尚未绑定员工档案。', 'A conta ainda não está vinculada a um cadastro de colaborador.')}</Text>}{activityRows.map(({ item, activities }) => <View style={item.id === assignmentId ? [ui.card, { borderWidth: 2, borderColor: '#4f46e5' }] : ui.card} key={item.id}>
        <Text style={ui.label}>{item.title}</Text><Text style={ui.body}>{labelStatus(item.status)}{item.courseVersion ? ` · v${item.courseVersion.version}` : ''}</Text>{!!item.summary && <Text style={ui.body}>{item.summary}</Text>}
        <Text style={ui.subtitle}>{label('截止日期：', 'Prazo: ')}{item.dueDate ?? label('未设置', 'Não definido')} · {label('预计时长：', 'Duração estimada: ')}{item.estimatedMinutes == null ? label('未设置', 'Não definida') : `${item.estimatedMinutes} ${label('分钟', 'min')}`}</Text>
        <Text style={ui.subtitle}>{label('分配时间：', 'Atribuído em: ')}{item.assignedAt ? new Date(item.assignedAt).toLocaleString(locale) : label('未知', 'Desconhecido')}</Text>
        {!!activities.length && <Text style={ui.subtitle}>{label('必修活动进度：', 'Progresso obrigatório: ')}{activities.filter(activity => activity.required !== false && completedIds(item).includes(activity.id)).length}/{activities.filter(activity => activity.required !== false).length}</Text>}
        {activities.map(activity => { const done = completedIds(item).includes(activity.id), scorm = activity.assetMediaKind === 'scorm12'; return <View key={activity.id} style={{ borderTopWidth: 1, borderColor: '#e5e9f2', paddingTop: 10, gap: 6 }}><Text style={ui.label}>{done ? '✓ ' : ''}{activity.title}</Text><Text style={ui.subtitle}>{activity.type ?? label('学习活动', 'Atividade')}{activity.required === false ? ` · ${label('选修', 'Opcional')}` : ''}</Text>
          {activity.assetId && !scorm && <Action title={label('打开课件', 'Abrir material')} secondary disabled={busy} onPress={() => void openCourseware(activity)} />}
          {scorm && item.employee.id === context?.user.employeeId && !done && ['ASSIGNED', 'IN_PROGRESS'].includes(item.status) && <Action title={label('开始 SCORM 课程', 'Iniciar curso SCORM')} secondary disabled={busy} onPress={() => void run(async () => { const launch = await api!.request<{ launchUrl: string }>(`/learning/assignments/${item.id}/scorm/${encodeURIComponent(activity.id)}/launch`, { method: 'POST' }); await Linking.openURL(launch.launchUrl); }, label('课程已启动。', 'Curso iniciado.'))} />}
          {!!activity.externalUrl && <Action title={label('打开视频', 'Abrir vídeo')} secondary onPress={() => void Linking.openURL(activity.externalUrl!)} />}
          {item.employee.id === context?.user.employeeId && activity.assessmentId && <Action title={label('开始测评', 'Iniciar avaliação')} secondary onPress={() => { setAssessmentId(activity.assessmentId!); setAssessmentAssignmentId(item.id); setAnswers({}); }} />}
          {item.employee.id === context?.user.employeeId && activity.surveyId && <Action title={label('填写问卷', 'Responder pesquisa')} secondary onPress={() => { setSurveyTarget(activity); setSurveyAssignmentId(item.id); setAnswers({}); }} />}
          {canUpdate && item.employee.id === context?.user.employeeId && !done && !scorm && ['ASSIGNED', 'IN_PROGRESS'].includes(item.status) && <Action title={label('标记此活动完成', 'Marcar atividade concluída')} disabled={busy} onPress={() => markActivity(item, activity)} />}
        </View>; })}
        {activities.length === 0 && canUpdate && item.employee.id === context?.user.employeeId && item.status === 'ASSIGNED' && <Action title={label('开始学习', 'Iniciar aprendizagem')} disabled={busy} onPress={() => void run(() => api!.request(`/learning-assignments/${item.id}`, { method: 'PATCH', body: JSON.stringify({ expectedVersion: item.version, status: 'IN_PROGRESS' }) }))} />}
        {activities.length === 0 && canUpdate && item.employee.id === context?.user.employeeId && item.status === 'IN_PROGRESS' && <Action title={label('标记完成', 'Marcar como concluído')} disabled={busy} onPress={() => void run(() => api!.request(`/learning-assignments/${item.id}`, { method: 'PATCH', body: JSON.stringify({ expectedVersion: item.version, status: 'COMPLETED' }) }))} />}
        {item.status === 'COMPLETED' && <Text style={ui.subtitle}>{label('完成时间：', 'Concluído em: ')}{item.completedAt ? new Date(item.completedAt).toLocaleDateString(locale) : '—'}</Text>}
        {item.status === 'COMPLETED' && item.employee.id === context?.user.employeeId && item.courseVersion && canUpdate && <View style={ui.card}><Text style={ui.label}>{label('课程评价', 'Avaliação do curso')}</Text>{item.feedbackSubmitted ? <Text style={ui.subtitle}>{label('已提交评价，感谢反馈。', 'Avaliação enviada. Obrigado pelo feedback.')}</Text> : <><View style={ui.row}>{[1, 2, 3, 4, 5].map(rating => <Action key={rating} title={`${rating} ★`} secondary={feedbackDrafts[item.id]?.rating !== rating} disabled={busy} onPress={() => setFeedbackDrafts(value => ({ ...value, [item.id]: { rating, comments: value[item.id]?.comments ?? '' } }))} />)}</View><TextInput accessibilityLabel={label('改进建议（选填）', 'Sugestões (opcional)')} value={feedbackDrafts[item.id]?.comments ?? ''} onChangeText={comments => setFeedbackDrafts(value => ({ ...value, [item.id]: { rating: value[item.id]?.rating ?? 0, comments } }))} maxLength={2000} multiline style={ui.input} placeholder={label('哪些内容有帮助？还可以改进什么？', 'O que ajudou? O que pode melhorar?')} /><Action title={label('提交课程评价', 'Enviar avaliação do curso')} disabled={busy || !feedbackDrafts[item.id]?.rating} onPress={() => void run(async () => { await api!.request(`/learning-assignments/${item.id}/feedback`, { method: 'POST', body: JSON.stringify(feedbackDrafts[item.id]) }); }, label('评价已提交。', 'Avaliação enviada.'))} /><Text style={ui.subtitle}>{label('后台只在至少 5 位不同学员参与后显示群体汇总，不展示提交人或个人评论。', 'O resumo do grupo só aparece após 5 alunos distintos; nomes e comentários individuais não são exibidos.')}</Text></>}</View>}
      </View>)}{assignments.data?.items.length === 0 && <Text style={ui.subtitle}>{label('暂无学习计划。', 'Nenhum plano de aprendizagem.')}</Text>}{(assignments.data?.total ?? 0) > 50 && <View style={ui.row}><Action title={label('上一页', 'Anterior')} secondary disabled={busy || assignments.loading || assignmentPage <= 1} onPress={() => setAssignmentPage(value => value - 1)} /><Text style={ui.subtitle}>{label(`第 ${assignmentPage} / ${Math.ceil((assignments.data?.total ?? 0) / 50)} 页 · 共 ${assignments.data?.total ?? 0} 条`, `Página ${assignmentPage} / ${Math.ceil((assignments.data?.total ?? 0) / 50)} · ${assignments.data?.total ?? 0} itens`)}</Text><Action title={label('下一页', 'Próxima')} secondary disabled={busy || assignments.loading || !assignments.data || assignmentPage * 50 >= assignments.data.total} onPress={() => setAssignmentPage(value => value + 1)} /></View>}</> : <>
        <Text style={ui.section}>{label('发现课程与学习路径', 'Cursos e trilhas')}</Text><TextInput accessibilityLabel={label('搜索课程', 'Pesquisar cursos')} value={catalogSearch} onChangeText={setCatalogSearch} maxLength={100} style={ui.input} placeholder={label('按课程名称、说明或分类搜索', 'Pesquisar por título, descrição ou categoria')} /><View style={ui.row}><Action title={label('全部分类', 'Todas as categorias')} secondary={catalogCategory !== ''} disabled={busy} onPress={() => setCatalogCategory('')} />{catalogCategories.map(category => <Action key={category} title={category} secondary={catalogCategory !== category} disabled={busy} onPress={() => setCatalogCategory(category)} />)}</View>
        <RemoteStatus {...courses} reload={reload} />{visibleCourses.map(course => { const assigned = isAssigned(course); return <View style={ui.card} key={course.id}><Text style={ui.label}>{course.title}</Text><Text style={ui.subtitle}>{course.category ?? label('课程', 'Curso')} · v{course.versions[0]?.version ?? course.status}</Text>{!!course.summary && <Text style={ui.body}>{course.summary}</Text>}<Text style={ui.subtitle}>{label('课件活动：', 'Atividades: ')}{course.versions[0]?.activities?.length ?? 0}</Text><Action title={assigned ? label('已加入我的计划', 'Já está no meu plano') : label('加入学习计划', 'Adicionar ao plano')} secondary={assigned} disabled={busy || assignments.loading || assigned} onPress={() => enrollCourse(course)} /></View>; })}{(courses.data?.length ?? 0) > 0 && visibleCourses.length === 0 && <Text style={ui.subtitle}>{label('没有符合搜索和分类条件的课程。', 'Nenhum curso corresponde à pesquisa e categoria.')}</Text>}
        <Text style={ui.section}>{label('学习路径', 'Trilhas')}</Text><RemoteStatus {...paths} reload={reload} />{paths.data?.map(path => { const required = path.versions[0]?.courses?.filter(step => step.required !== false) ?? []; const enrolled = required.length > 0 && required.every(step => assignments.data?.items.some(item => item.courseVersion?.id === step.courseVersionId && item.status !== 'CANCELLED')); return <View style={ui.card} key={path.id}><Text style={ui.label}>{path.title}</Text>{!!path.summary && <Text style={ui.body}>{path.summary}</Text>}<Action title={enrolled ? label('必修课程已加入计划', 'Cursos obrigatórios já estão no plano') : label('加入整条学习路径（必修课程）', 'Adicionar trilha completa (obrigatórios)')} secondary={enrolled} disabled={busy || assignments.loading || required.length === 0 || enrolled} onPress={() => enrollPath(path.id)} />{path.versions[0]?.courses?.map((step, index) => { const course = courses.data?.find(item => item.versions.some(version => version.id === step.courseVersionId)); const version = course?.versions.find(item => item.id === step.courseVersionId); const assignment = assignments.data?.items.find(item => item.courseVersion?.id === step.courseVersionId); const blocked = (step.prerequisiteCourseVersionIds ?? []).some(id => !assignments.data?.items.some(item => item.courseVersion?.id === id && item.status === 'COMPLETED')); return <View key={step.courseVersionId} style={{ borderTopWidth: 1, borderColor: '#e5e9f2', paddingTop: 10, gap: 5 }}><Text style={ui.label}>{index + 1}. {course?.title ?? step.courseVersionId}{step.required === false ? ` · ${label('选修', 'Opcional')}` : ''}</Text><Text style={ui.subtitle}>{assignment ? labelStatus(assignment.status) : blocked ? label('完成前置课程后解锁', 'Conclua os pré-requisitos para liberar') : label('尚未加入学习计划', 'Ainda não está no plano')}</Text>{course && version && !assignment && <Action title={label('加入此课程', 'Adicionar curso')} secondary disabled={busy || blocked} onPress={() => enrollCourse(course)} />}</View>; })}</View>; })}
        {courses.data?.length === 0 && paths.data?.length === 0 && <Text style={ui.subtitle}>{label('当前没有开放的课程或学习路径。', 'Não há cursos ou trilhas abertos.')}</Text>}
      </>}
      {!!assessmentId && <View style={ui.card}><Text style={ui.section}>{assessment.data?.title ?? label('测评', 'Avaliação')}</Text><RemoteStatus {...assessment} reload={assessment.reload} />{assessment.data && questionForm(assessment.data.questions)}<Action title={label('关闭测评', 'Fechar avaliação')} secondary onPress={() => { setAssessmentId(''); setAssessmentAssignmentId(''); }} /></View>}
      {!!surveyTarget && <View style={ui.card}><Text style={ui.section}>{survey.data?.title ?? surveyTarget.title}</Text>{survey.data?.anonymous && <Text style={ui.subtitle}>{label('此问卷匿名提交。', 'Esta pesquisa é anônima.')}</Text>}<RemoteStatus {...survey} reload={survey.reload} />{survey.data && questionForm(survey.data.questions, true)}<Action title={label('关闭问卷', 'Fechar pesquisa')} secondary onPress={() => { setSurveyTarget(null); setSurveyAssignmentId(''); }} /></View>}
    </>}
  </ScrollView>;
}
