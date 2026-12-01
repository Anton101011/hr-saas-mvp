import { useState } from 'react';
import { Linking, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { useRemote } from '../src/use-remote';
import { useSession } from '../src/session';
import { Action, RemoteStatus, ui } from '../src/ui';
import { useLocale } from '../src/i18n';

type LearningSession = { id: string; mode: 'LIVE_ONLINE' | 'IN_PERSON' | 'HYBRID'; startsAt: string; endsAt: string; timeZone: string; location: string | null; meetingUrl: string | null; capacity: number | null; status: string; course: { id: string; title: string }; _count: { enrollments: number }; enrollments: { id: string; status: string; checkedInAt: string | null }[] };
type LegacySession = { id: string; startsAt: string; endsAt: string; location: string | null; capacity: number | null; status: string; course: { title: string; description: string | null }; _count: { participants: number }; myParticipation: { id: string; status: string; version: number; feedback: { id: string } | null } | null };

export function TrainingScreen() {
  const { api, context } = useSession();
  const { locale } = useLocale();
  const label = (zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [rating, setRating] = useState(5), [comments, setComments] = useState(''), [tokens, setTokens] = useState<Record<string, string>>({});
  const canReadTraining = !!context?.permissionCodes.includes('training.read');
  const canReadLearning = !!context?.permissionCodes.includes('learning.read');
  const canEnroll = !!context?.permissionCodes.includes('training.enroll_self') || canReadLearning;
  const legacy = useRemote<LegacySession[]>(canReadTraining ? '/training/sessions' : null);
  const sessions = useRemote<LearningSession[]>(canReadLearning ? '/learning/sessions' : null);
  const reload = () => { setError(''); legacy.reload(); sessions.reload(); };
  const run = async (work: () => Promise<unknown>) => { if (!api || busy) return; setBusy(true); setError(''); try { await work(); reload(); } catch (failure) { setError(failure instanceof Error ? failure.message : label('操作失败，请刷新后重试。', 'Falha na operação. Atualize e tente novamente.')); } finally { setBusy(false); } };
  const enroll = (id: string) => void run(() => api!.request(`/learning/sessions/${id}/enroll`, { method: 'POST' }));
  const checkIn = (id: string) => void run(() => api!.request(`/learning/sessions/${id}/check-in`, { method: 'POST', body: JSON.stringify({ token: tokens[id]?.trim() }) }));
  const feedback = (id: string) => void run(async () => { await api!.request(`/training/sessions/${id}/feedback`, { method: 'POST', body: JSON.stringify({ rating, comments }) }); setComments(''); });
  const mode = (value: LearningSession['mode']) => value === 'LIVE_ONLINE' ? label('线上', 'Online') : value === 'IN_PERSON' ? label('线下', 'Presencial') : label('混合', 'Híbrido');
  return <ScrollView style={ui.page} contentContainerStyle={ui.content} refreshControl={<RefreshControl refreshing={legacy.loading || sessions.loading} onRefresh={reload} />}>
    <Text style={ui.title}>{label('课程与培训', 'Cursos e treinamentos')}</Text><Text style={ui.subtitle}>{label('查看线上、线下场次，报名并在课程开始后使用签到码打卡。视频课程通过课程链接打开。', 'Consulte sessões online e presenciais, inscreva-se e use o código de presença após o início. Vídeos são abertos pelo link do curso.')}</Text>
    {!canReadTraining && !canReadLearning ? <Text style={ui.subtitle}>{label('当前账号未开通培训查看权限。', 'Esta conta não tem permissão para consultar treinamentos.')}</Text> : <>
      <Action title={label('刷新培训场次', 'Atualizar sessões')} secondary disabled={busy || sessions.loading || legacy.loading} onPress={reload} />
      <RemoteStatus loading={sessions.loading || legacy.loading} error={sessions.error || legacy.error} reload={reload} />{!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
      {!!sessions.data?.length && <Text style={ui.section}>{label('学习平台场次', 'Sessões de aprendizagem')}</Text>}
      {sessions.data?.map(session => {
        const enrollment = session.enrollments?.[0];
        return <View style={ui.card} key={session.id}>
          <Text style={ui.label}>{session.course.title}</Text><Text style={ui.body}>{mode(session.mode)} · {new Date(session.startsAt).toLocaleString(locale, { timeZone: session.timeZone })} {label('至', 'a')} {new Date(session.endsAt).toLocaleString(locale, { timeZone: session.timeZone })}</Text>
          <Text style={ui.subtitle}>{session.location ?? label('线上场次', 'Sessão online')} · {label('报名', 'Inscritos')} {session._count.enrollments}{session.capacity ? ` / ${session.capacity}` : ''} · {session.status}</Text>
          {!!session.meetingUrl && <Action title={label('打开线上会议', 'Abrir reunião online')} secondary disabled={busy} onPress={() => void Linking.openURL(session.meetingUrl!)} />}
          {canEnroll && session.status === 'SCHEDULED' && !enrollment && <Action title={label('报名参加', 'Inscrever-se')} disabled={busy} onPress={() => enroll(session.id)} />}
          {!!enrollment && <Text style={ui.subtitle}>{label('我的报名状态：', 'Minha inscrição: ')}{enrollment.status}{enrollment.checkedInAt ? ` · ${label('已签到', 'Presente')}` : ''}</Text>}
          {enrollment && ['ENROLLED', 'WAITLISTED'].includes(enrollment.status) && <><Text style={ui.subtitle}>{label('签到码由培训官提供。请在场次开始后输入。', 'O código é fornecido pelo instrutor. Digite-o após o início da sessão.')}</Text><TextInput accessibilityLabel={label('签到码', 'Código de presença')} value={tokens[session.id] ?? ''} onChangeText={value => setTokens(current => ({ ...current, [session.id]: value }))} autoCapitalize="characters" maxLength={200} style={ui.input} placeholder={label('输入签到码', 'Digite o código')} /><Action title={label('签到打卡', 'Registrar presença')} disabled={busy || !tokens[session.id]?.trim()} onPress={() => checkIn(session.id)} /></>}
        </View>;
      })}
      {sessions.data?.length === 0 && canReadLearning && <Text style={ui.subtitle}>{label('暂无已发布的学习场次。', 'Não há sessões de aprendizagem publicadas.')}</Text>}
      {!!legacy.data?.length && <Text style={ui.section}>{label('历史培训场次', 'Treinamentos anteriores')}</Text>}
      {legacy.data?.map(session => <View style={ui.card} key={session.id}><Text style={ui.label}>{session.course.title}</Text><Text style={ui.body}>{new Date(session.startsAt).toLocaleString(locale)} {label('至', 'a')} {new Date(session.endsAt).toLocaleString(locale)}</Text><Text style={ui.subtitle}>{session.location ?? label('未指定地点', 'Local não informado')} · {label('报名', 'Inscritos')} {session._count.participants}{session.capacity ? ` / ${session.capacity}` : ''} · {session.status}</Text>{!!session.course.description && <Text style={ui.body}>{session.course.description}</Text>}
        {!!session.myParticipation && <Text style={ui.subtitle}>{label('我的状态：', 'Meu status: ')}{session.myParticipation.status}</Text>}
        {context?.permissionCodes.includes('training.enroll_self') && session.status === 'SCHEDULED' && !session.myParticipation && <Action title={label('报名参加', 'Inscrever-se')} disabled={busy} onPress={() => void run(() => api!.request(`/training/sessions/${session.id}/enroll`, { method: 'POST' }))} />}
        {context?.permissionCodes.includes('training.feedback_self') && session.status === 'COMPLETED' && session.myParticipation?.status === 'ATTENDED' && !session.myParticipation.feedback && <View><Text style={ui.subtitle}>{label('培训评分：', 'Avaliação: ')}{rating}</Text><View style={ui.row}>{[1, 2, 3, 4, 5].map(value => <Action key={value} title={label(`${value}分`, `${value} estrelas`)} secondary={value !== rating} disabled={busy} onPress={() => setRating(value)} />)}</View><TextInput value={comments} onChangeText={setComments} maxLength={2000} multiline placeholder={label('培训反馈（选填）', 'Feedback do treinamento (opcional)')} style={ui.input} /><Action title={label('提交反馈', 'Enviar feedback')} disabled={busy} onPress={() => feedback(session.id)} /></View>}
      </View>)}
      {legacy.data?.length === 0 && canReadTraining && <Text style={ui.subtitle}>{label('暂无历史培训场次。', 'Nenhum treinamento anterior.')}</Text>}
    </>}
  </ScrollView>;
}
