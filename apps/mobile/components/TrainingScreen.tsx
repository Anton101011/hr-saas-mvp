import { useState } from 'react';
import { RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { useRemote } from '../src/use-remote';
import { useSession } from '../src/session';
import { Action, RemoteStatus, ui } from '../src/ui';
import { useLocale } from '../src/i18n';

type Session = { id: string; startsAt: string; endsAt: string; location: string | null; capacity: number | null; status: string; course: { title: string; description: string | null }; _count: { participants: number }; myParticipation: { id: string; status: string; version: number; feedback: { id: string } | null } | null };
export function TrainingScreen() {
  const { api, context } = useSession();
  const { locale } = useLocale();
  const label = (zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [rating, setRating] = useState(5), [comments, setComments] = useState('');
  const enabled = !!context?.permissionCodes.includes('training.read');
  const sessions = useRemote<Session[]>(enabled ? '/training/sessions' : null);
  const run = async (work: () => Promise<unknown>) => { if (busy) return; setBusy(true); setError(''); try { await work(); sessions.reload(); } catch (failure) { setError(failure instanceof Error ? failure.message : label('操作失败，请重试。', 'Falha na operação. Tente novamente.')); } finally { setBusy(false); } };
  const enroll = (id: string) => void run(async () => { if (!api) return; await api.request(`/training/sessions/${id}/enroll`, { method: 'POST' }); });
  const feedback = (id: string) => void run(async () => { if (!api) return; await api.request(`/training/sessions/${id}/feedback`, { method: 'POST', body: JSON.stringify({ rating, comments }) }); setComments(''); });
  return <ScrollView style={ui.page} contentContainerStyle={ui.content} refreshControl={<RefreshControl refreshing={sessions.loading} onRefresh={sessions.reload} />}>
    <Text style={ui.title}>{label('培训课程', 'Treinamentos')}</Text><Text style={ui.subtitle}>{label('查看开放场次、本人报名情况并在培训结束后提交反馈。', 'Consulte turmas abertas, sua inscrição e envie feedback após o treinamento.')}</Text>
    {!enabled ? <Text style={ui.subtitle}>{label('当前账号未开通培训查看权限。', 'Esta conta não tem permissão para consultar treinamentos.')}</Text> : <><Action title={label('刷新培训场次', 'Atualizar turmas')} secondary disabled={busy || sessions.loading} onPress={sessions.reload} /><RemoteStatus {...sessions} reload={sessions.reload} />{!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
      {sessions.data?.map(session => <View style={ui.card} key={session.id}><Text style={ui.label}>{session.course.title}</Text><Text style={ui.body}>{new Date(session.startsAt).toLocaleString(locale)} {label('至', 'a')} {new Date(session.endsAt).toLocaleString(locale)}</Text><Text style={ui.subtitle}>{session.location ?? label('未指定地点', 'Local não informado')} · {label('报名', 'Inscritos')} {session._count.participants}{session.capacity ? ` / ${session.capacity}` : ''} · {session.status}</Text>{!!session.course.description && <Text style={ui.body}>{session.course.description}</Text>}
        {context?.permissionCodes.includes('training.enroll_self') && session.status === 'SCHEDULED' && !session.myParticipation && <Action title={label('报名参加', 'Inscrever-se')} disabled={busy} onPress={() => enroll(session.id)} />}
        {!!session.myParticipation && <Text style={ui.subtitle}>{label('我的状态：', 'Meu status: ')}{session.myParticipation.status}</Text>}
        {context?.permissionCodes.includes('training.feedback_self') && session.status === 'COMPLETED' && session.myParticipation?.status === 'ATTENDED' && !session.myParticipation.feedback && <View><Text style={ui.subtitle}>{label('培训评分：', 'Avaliação: ')}{rating}</Text><View style={ui.row}>{[1, 2, 3, 4, 5].map(value => <Action key={value} title={label(`${value}分`, `${value} estrelas`)} secondary={value !== rating} disabled={busy} onPress={() => setRating(value)} />)}</View><TextInput value={comments} onChangeText={setComments} maxLength={2000} multiline placeholder={label('培训反馈（选填）', 'Feedback do treinamento (opcional)')} style={ui.input} /><Action title={label('提交反馈', 'Enviar feedback')} disabled={busy} onPress={() => feedback(session.id)} /></View>}
      </View>)}{sessions.data?.length === 0 && <Text style={ui.subtitle}>{label('暂无开放培训场次。', 'Não há turmas abertas no momento.')}</Text>}</>}
  </ScrollView>;
}
