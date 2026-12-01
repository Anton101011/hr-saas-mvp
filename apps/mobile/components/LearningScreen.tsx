import { useMemo, useState } from 'react';
import { Linking, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { useRemote } from '../src/use-remote';
import { useSession } from '../src/session';
import { Action, RemoteStatus, ui } from '../src/ui';
import { useLocale } from '../src/i18n';
import { mobileApiBase } from '../src/config';

type Activity = { id: string; title: string; type?: string; required?: boolean; assetId?: string; assetVersion?: number; externalUrl?: string; assessmentId?: string; surveyId?: string; questions?: Question[] };
type Question = { id: string; prompt: string; type: string; options?: string[]; scaleMin?: number; scaleMax?: number };
type Assignment = { id: string; title: string; summary: string | null; dueDate: string | null; estimatedMinutes: number | null; status: 'ASSIGNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'; completedAt: string | null; assignedAt: string | null; version: number; progress?: { completedActivityIds?: string[]; lastActivityId?: string | null }; courseVersion?: { id?: string; courseId?: string; version: number; activities: Activity[] } | null };
type AssignmentPage = { linked: boolean; items: Assignment[]; total: number };
type Course = { id: string; title: string; summary: string | null; category: string | null; status: string; versions: { id: string; version: number; activities: Activity[]; estimatedMinutes: number | null }[] };
type Path = { id: string; title: string; summary: string | null; versions: { courses: { courseVersionId: string; required?: boolean }[] }[] };
type Assessment = { id: string; title: string; passPercent: number; questions: Question[] };
type Survey = { id: string; title: string; anonymous: boolean; questions: Question[] };
type CoursewareAccessLink = { externalUrl?: string; contentUrl?: string; contentPath?: string };

const statuses = { ASSIGNED: ['待开始', 'A iniciar'], IN_PROGRESS: ['学习中', 'Em andamento'], COMPLETED: ['已完成', 'Concluído'], CANCELLED: ['已取消', 'Cancelado'] };
export function LearningScreen() {
  const { api, context } = useSession();
  const { locale } = useLocale();
  const pt = locale === 'pt-BR';
  const label = (zh: string, br: string) => pt ? br : zh;
  const [page, setPage] = useState<'mine' | 'catalog'>('mine');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const [assessmentId, setAssessmentId] = useState(''), [surveyTarget, setSurveyTarget] = useState<Activity | null>(null), [answers, setAnswers] = useState<Record<string, unknown>>({});
  const canRead = !!context?.permissionCodes.includes('learning.read');
  const canUpdate = !!context?.permissionCodes.includes('learning.update_self');
  const assignments = useRemote<AssignmentPage>(canRead ? '/learning-assignments/mine?page=1&pageSize=50' : null);
  const courses = useRemote<Course[]>(canRead && page === 'catalog' ? '/learning/courses' : null);
  const paths = useRemote<Path[]>(canRead && page === 'catalog' ? '/learning/paths' : null);
  const assessment = useRemote<Assessment>(assessmentId ? `/learning/assessments/${assessmentId}` : null);
  const survey = useRemote<Survey>(surveyTarget?.surveyId ? `/learning/surveys/${surveyTarget.surveyId}` : null);
  const labelStatus = (status: Assignment['status']) => statuses[status][pt ? 1 : 0];
  const reload = () => { setError(''); assignments.reload(); if (page === 'catalog') { courses.reload(); paths.reload(); } };
  const completedIds = (item: Assignment) => item.progress?.completedActivityIds ?? [];
  const activityRows = useMemo(() => assignments.data?.items.map(item => ({ item, activities: item.courseVersion?.activities ?? [] })) ?? [], [assignments.data]);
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
  const isAssigned = (course: Course) => assignments.data?.items.some(item => item.courseVersion?.courseId ? item.courseVersion.courseId === course.id : item.title === course.title && item.courseVersion?.version === course.versions[0]?.version) ?? false;
  const enrollCourse = (course: Course) => void run(async () => {
    await api!.request(`/learning/courses/${course.id}/enroll`, { method: 'POST' });
    setPage('mine');
    assignments.reload();
    courses.reload();
  }, label('课程已加入我的学习计划。', 'Curso adicionado ao meu plano de aprendizagem.'));
  const openCourseware = async (activity: Activity) => {
    if (!api || !activity.assetId) return;
    setError(''); setMessage('');
    try {
      const access = await api.request<CoursewareAccessLink>(`/learning/courseware/${activity.assetId}/access-link${activity.assetVersion ? `?version=${activity.assetVersion}` : ''}`);
      if (access?.externalUrl) await Linking.openURL(access.externalUrl);
      else if (access?.contentUrl) await Linking.openURL(access.contentUrl);
      else if (access?.contentPath) await Linking.openURL(new URL(access.contentPath, new URL(mobileApiBase).origin).toString());
      else setError(label('暂时无法打开此课件，请刷新后重试。', 'Não foi possível abrir este material. Atualize e tente novamente.'));
    } catch (failure) { setError(failure instanceof Error ? failure.message : label('无法打开课件。', 'Não foi possível abrir o material.')); }
  };
  const updateAnswer = (id: string, value: unknown, multiple = false) => setAnswers(current => {
    if (!multiple) return { ...current, [id]: value };
    const values = Array.isArray(current[id]) ? current[id] as string[] : [];
    return { ...current, [id]: values.includes(String(value)) ? values.filter(item => item !== value) : [...values, String(value)] };
  });
  const submitAssessment = () => void run(async () => { await api!.request(`/learning/assessments/${assessmentId}/attempts`, { method: 'POST', body: JSON.stringify({ answers }) }); setAssessmentId(''); setAnswers({}); }, label('测评已提交。', 'Avaliação enviada.'));
  const submitSurvey = (activity: Activity) => void run(async () => { if (!activity.surveyId) throw new Error(label('问卷尚未关联。', 'A pesquisa ainda não está vinculada.')); await api!.request(`/learning/surveys/${activity.surveyId}/responses`, { method: 'POST', body: JSON.stringify({ answers }) }); setSurveyTarget(null); setAnswers({}); }, label('问卷已提交。', 'Pesquisa enviada.'));
  const questionForm = (questions: Question[], survey = false) => <View style={ui.card}>{questions.map(question => <View key={question.id} style={{ gap: 8 }}><Text style={ui.label}>{question.prompt}</Text>{['single_choice', 'choice', 'true_false'].includes(question.type) && (question.options ?? (question.type === 'true_false' ? ['true', 'false'] : [])).map(option => <Action key={option} title={String(option)} secondary={answers[question.id] !== option} disabled={busy} onPress={() => updateAnswer(question.id, option)} />)}{['multiple_choice', 'multi_choice'].includes(question.type) && (question.options ?? []).map(option => <Action key={option} title={`${Array.isArray(answers[question.id]) && (answers[question.id] as string[]).includes(option) ? '✓ ' : ''}${option}`} secondary disabled={busy} onPress={() => updateAnswer(question.id, option, true)} />)}{question.type === 'scale' && <View style={ui.row}>{Array.from({ length: Math.min(10, Math.max(2, Number(question.scaleMax ?? 5) - Number(question.scaleMin ?? 1) + 1)) }, (_, i) => Number(question.scaleMin ?? 1) + i).map(value => <Action key={value} title={String(value)} secondary={answers[question.id] !== value} disabled={busy} onPress={() => updateAnswer(question.id, value)} />)}</View>}{['fill_blank', 'written', 'text'].includes(question.type) && <TextInput accessibilityLabel={question.prompt} value={String(answers[question.id] ?? '')} onChangeText={value => updateAnswer(question.id, value)} multiline={question.type !== 'fill_blank'} style={ui.input} placeholder={label('填写答案', 'Digite sua resposta')} />}</View>)}<Action title={label(survey ? '提交问卷' : '提交测评', survey ? 'Enviar pesquisa' : 'Enviar avaliação')} disabled={busy} onPress={survey && surveyTarget ? () => submitSurvey(surveyTarget) : submitAssessment} /></View>;

  return <ScrollView style={ui.page} contentContainerStyle={ui.content} refreshControl={<RefreshControl refreshing={assignments.loading || courses.loading} onRefresh={reload} />}>
    <Text style={ui.title}>{label('学习计划', 'Aprendizagem')}</Text>
    <Text style={ui.subtitle}>{label('查看必修课程、学习路径与进度。完成的活动会保存到个人学习记录。', 'Consulte cursos, trilhas e progresso. As atividades concluídas ficam salvas no seu histórico.')}</Text>
    {!canRead ? <Text style={ui.subtitle}>{label('当前账号未开通学习权限。', 'Esta conta não tem permissão de aprendizagem.')}</Text> : <>
      <View style={ui.row}><Action title={label('我的计划', 'Meu plano')} secondary={page !== 'mine'} disabled={busy} onPress={() => setPage('mine')} /><Action title={label('课程目录', 'Catálogo')} secondary={page !== 'catalog'} disabled={busy} onPress={() => setPage('catalog')} /><Action title={label('刷新', 'Atualizar')} secondary disabled={busy} onPress={reload} /></View>
      {!!message && <Text accessibilityRole="alert" style={ui.body}>{message}</Text>}{!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
      {page === 'mine' ? <><RemoteStatus {...assignments} reload={reload} />{assignments.data?.linked === false && <Text style={ui.subtitle}>{label('账号尚未绑定员工档案。', 'A conta ainda não está vinculada a um cadastro de colaborador.')}</Text>}{activityRows.map(({ item, activities }) => <View style={ui.card} key={item.id}>
        <Text style={ui.label}>{item.title}</Text><Text style={ui.body}>{labelStatus(item.status)}{item.courseVersion ? ` · v${item.courseVersion.version}` : ''}</Text>{!!item.summary && <Text style={ui.body}>{item.summary}</Text>}
        <Text style={ui.subtitle}>{label('截止日期：', 'Prazo: ')}{item.dueDate ?? label('未设置', 'Não definido')} · {label('预计时长：', 'Duração estimada: ')}{item.estimatedMinutes ?? '—'} {label('分钟', 'min')}</Text>
        {!!activities.length && <Text style={ui.subtitle}>{label('必修活动进度：', 'Progresso obrigatório: ')}{activities.filter(activity => activity.required !== false && completedIds(item).includes(activity.id)).length}/{activities.filter(activity => activity.required !== false).length}</Text>}
        {activities.map(activity => { const done = completedIds(item).includes(activity.id); return <View key={activity.id} style={{ borderTopWidth: 1, borderColor: '#e5e9f2', paddingTop: 10, gap: 6 }}><Text style={ui.label}>{done ? '✓ ' : ''}{activity.title}</Text><Text style={ui.subtitle}>{activity.type ?? label('学习活动', 'Atividade')}{activity.required === false ? ` · ${label('选修', 'Opcional')}` : ''}</Text>
          {activity.assetId && <Action title={label('打开课件', 'Abrir material')} secondary disabled={busy} onPress={() => void openCourseware(activity)} />}
          {!!activity.externalUrl && <Action title={label('打开视频', 'Abrir vídeo')} secondary onPress={() => void Linking.openURL(activity.externalUrl!)} />}
          {activity.assessmentId && <Action title={label('开始测评', 'Iniciar avaliação')} secondary onPress={() => { setAssessmentId(activity.assessmentId!); setAnswers({}); }} />}
          {activity.surveyId && <Action title={label('填写问卷', 'Responder pesquisa')} secondary onPress={() => { setSurveyTarget(activity); setAnswers({}); }} />}
          {canUpdate && !done && ['ASSIGNED', 'IN_PROGRESS'].includes(item.status) && <Action title={label('标记此活动完成', 'Marcar atividade concluída')} disabled={busy} onPress={() => markActivity(item, activity)} />}
        </View>; })}
        {activities.length === 0 && canUpdate && item.status === 'ASSIGNED' && <Action title={label('开始学习', 'Iniciar aprendizagem')} disabled={busy} onPress={() => void run(() => api!.request(`/learning-assignments/${item.id}`, { method: 'PATCH', body: JSON.stringify({ expectedVersion: item.version, status: 'IN_PROGRESS' }) }))} />}
        {activities.length === 0 && canUpdate && item.status === 'IN_PROGRESS' && <Action title={label('标记完成', 'Marcar como concluído')} disabled={busy} onPress={() => void run(() => api!.request(`/learning-assignments/${item.id}`, { method: 'PATCH', body: JSON.stringify({ expectedVersion: item.version, status: 'COMPLETED' }) }))} />}
        {item.status === 'COMPLETED' && <Text style={ui.subtitle}>{label('完成时间：', 'Concluído em: ')}{item.completedAt ? new Date(item.completedAt).toLocaleDateString(locale) : '—'}</Text>}
      </View>)}{assignments.data?.items.length === 0 && <Text style={ui.subtitle}>{label('暂无学习计划。', 'Nenhum plano de aprendizagem.')}</Text>}</> : <>
        <RemoteStatus {...courses} reload={reload} />{courses.data?.map(course => { const assigned = isAssigned(course); return <View style={ui.card} key={course.id}><Text style={ui.label}>{course.title}</Text><Text style={ui.subtitle}>{course.category ?? label('课程', 'Curso')} · v{course.versions[0]?.version ?? course.status}</Text>{!!course.summary && <Text style={ui.body}>{course.summary}</Text>}<Text style={ui.subtitle}>{label('课件活动：', 'Atividades: ')}{course.versions[0]?.activities?.length ?? 0}</Text><Action title={assigned ? label('已加入我的计划', 'Já está no meu plano') : label('加入学习计划', 'Adicionar ao plano')} secondary={assigned} disabled={busy || assignments.loading || assigned} onPress={() => enrollCourse(course)} /></View>; })}
        <Text style={ui.section}>{label('学习路径', 'Trilhas')}</Text><RemoteStatus {...paths} reload={reload} />{paths.data?.map(path => <View style={ui.card} key={path.id}><Text style={ui.label}>{path.title}</Text>{!!path.summary && <Text style={ui.body}>{path.summary}</Text>}<Text style={ui.subtitle}>{label('课程数：', 'Cursos: ')}{path.versions[0]?.courses?.length ?? 0}</Text></View>)}
        {courses.data?.length === 0 && paths.data?.length === 0 && <Text style={ui.subtitle}>{label('当前没有开放的课程或学习路径。', 'Não há cursos ou trilhas abertos.')}</Text>}
      </>}
      {!!assessmentId && <View style={ui.card}><Text style={ui.section}>{assessment.data?.title ?? label('测评', 'Avaliação')}</Text><RemoteStatus {...assessment} reload={assessment.reload} />{assessment.data && questionForm(assessment.data.questions)}<Action title={label('关闭测评', 'Fechar avaliação')} secondary onPress={() => setAssessmentId('')} /></View>}
      {!!surveyTarget && <View style={ui.card}><Text style={ui.section}>{survey.data?.title ?? surveyTarget.title}</Text>{survey.data?.anonymous && <Text style={ui.subtitle}>{label('此问卷匿名提交。', 'Esta pesquisa é anônima.')}</Text>}<RemoteStatus {...survey} reload={survey.reload} />{survey.data && questionForm(survey.data.questions, true)}<Action title={label('关闭问卷', 'Fechar pesquisa')} secondary onPress={() => setSurveyTarget(null)} /></View>}
    </>}
  </ScrollView>;
}
