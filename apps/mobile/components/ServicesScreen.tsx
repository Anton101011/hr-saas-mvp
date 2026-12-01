import { useState } from 'react';
import type { ServiceRequest, ServiceRequestPage, ServiceMessagePage } from '@northstar/contracts';
import { RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { useRemote } from '../src/use-remote';
import { useSession } from '../src/session';
import { Action, RemoteStatus, ui } from '../src/ui';
import { useLocale } from '../src/i18n';

const categories = { PEOPLE: ['人事档案', 'Cadastro de pessoal'], PAYROLL: ['工资单', 'Folha de pagamento'], ATTENDANCE: ['考勤假期', 'Ponto e férias'], BENEFITS: ['福利', 'Benefícios'], OTHER: ['其他', 'Outro'] };
const statuses: Record<string, [string, string]> = { OPEN: ['待接单', 'Aguardando atendimento'], IN_PROGRESS: ['处理中', 'Em andamento'], WAITING_EMPLOYEE: ['等待员工补充', 'Aguardando informações do colaborador'], RESOLVED: ['已解决', 'Resolvido'], CLOSED: ['已关闭', 'Encerrado'] };
function content(value: string, fieldLabel: string, max: number, locale: string) {
  const text = value.trim(); if (!text || text.length > max) throw Error(locale === 'pt-BR' ? `${fieldLabel} deve ter de 1 a ${max} caracteres.` : `${fieldLabel}需填写 1 至 ${max} 个字符。`); return text;
}
export function ServicesScreen() {
  const { api, context } = useSession();
  const { locale } = useLocale();
  const portuguese = locale === 'pt-BR';
  const label = (zh: string, pt: string) => portuguese ? pt : zh;
  const categoryLabel = (key: keyof typeof categories) => categories[key][portuguese ? 1 : 0];
  const statusLabel = (key: string) => statuses[key]?.[portuguese ? 1 : 0] ?? key;
  const canRead = !!context?.permissionCodes.includes('services.read_self');
  const canCreate = !!context?.permissionCodes.includes('services.create_self');
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [messagePage, setMessagePage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [input, setInput] = useState({ category: 'PEOPLE', subject: '', body: '' });
  const list = useRemote<ServiceRequestPage>(canRead ? `/service-requests?page=${page}&pageSize=20&scope=mine${status ? `&status=${status}` : ''}` : null);
  const detail = useRemote<ServiceRequest>(canRead && selectedId ? `/service-requests/${selectedId}` : null);
  const current = detail.data?.id === selectedId && detail.data.requester.id === context?.user.id && canRead ? detail.data : null;
  const messages = useRemote<ServiceMessagePage>(current ? `/service-requests/${selectedId}/messages?page=${messagePage}&pageSize=20` : null);
  const reply = drafts[selectedId] ?? '';
  const reload = () => { list.reload(); detail.reload(); messages.reload(); };
  const refresh = () => { setError(''); reload(); };
  const act = async (work: () => Promise<unknown>, success: string) => {
    if (!api || busy) return;
    setBusy(true); setError(''); setNotice('');
    try { await work(); reload(); setNotice(success); }
    catch (failure) { setError(failure instanceof Error ? failure.message : label('操作失败，请刷新后重试', 'Falha na operação. Atualize e tente novamente.')); }
    finally { setBusy(false); }
  };
  return <ScrollView style={ui.page} contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={list.loading} onRefresh={() => { if (!busy) refresh(); }} />}>
    <Text style={ui.title}>{label('员工服务中心', 'Central de atendimento ao colaborador')}</Text><Text style={ui.subtitle}>{label(`向 HR 服务队列提交问题，无需绑定员工档案。所有时间按设备本地时区 ${Intl.DateTimeFormat().resolvedOptions().timeZone} 展示。`, `Envie solicitações à fila de RH sem vincular um cadastro de colaborador. Horários no fuso local do dispositivo: ${Intl.DateTimeFormat().resolvedOptions().timeZone}.`)}</Text>
    <Action title={label('刷新服务请求', 'Atualizar solicitações')} secondary disabled={busy || list.loading || detail.loading} onPress={refresh} />
    {!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}{!!notice && <Text accessibilityLiveRegion="polite" style={ui.subtitle}>{notice}</Text>}
    {canCreate && <View style={ui.card}><Text style={ui.section}>{label('提交服务请求', 'Criar solicitação')}</Text><Text style={ui.label}>{label('问题类型：', 'Categoria: ')}{categoryLabel(input.category as keyof typeof categories)}</Text>
      <View style={ui.row}>{Object.keys(categories).map(key => <Action key={key} title={categoryLabel(key as keyof typeof categories)} secondary={input.category !== key} disabled={busy} onPress={() => setInput(values => ({ ...values, category: key }))} />)}</View>
      <Text style={ui.label}>{label('服务主题', 'Assunto')}</Text><TextInput accessibilityLabel={label('服务主题', 'Assunto')} style={ui.input} value={input.subject} maxLength={200} editable={!busy} onChangeText={subject => setInput(values => ({ ...values, subject }))} />
      <Text style={ui.label}>{label('问题描述', 'Descrição')}</Text><TextInput accessibilityLabel={label('问题描述', 'Descrição')} style={[ui.input, { minHeight: 110 }]} multiline value={input.body} maxLength={4000} editable={!busy} onChangeText={body => setInput(values => ({ ...values, body }))} />
      <Action title={label('提交给 HR', 'Enviar ao RH')} disabled={busy} onPress={() => act(async () => {
        const saved = await api!.request<ServiceRequest>('/service-requests', { method: 'POST', body: JSON.stringify({ category: input.category, subject: content(input.subject, label('主题', 'Assunto'), 200, locale), body: content(input.body, label('问题描述', 'Descrição'), 4000, locale) }) });
        setInput({ category: 'PEOPLE', subject: '', body: '' }); setPage(1); if (canRead) { setSelectedId(saved.id); setMessagePage(1); }
      }, label('服务请求已提交。', 'Solicitação enviada.'))} />
    </View>}
    {!canRead ? <Text style={ui.subtitle}>{label('当前账号未开通服务请求查看权限；可提交时不读取服务列表。', 'Esta conta não tem permissão para consultar solicitações; quando permitido, o envio não consulta a lista.')}</Text> : <>
      <Text style={ui.section}>{label('我的服务请求', 'Minhas solicitações')}</Text>
      <View style={ui.row}><Action title={label('全部状态', 'Todos os status')} secondary={!status} disabled={busy} onPress={() => { setStatus(''); setPage(1); setSelectedId(''); }} />{Object.keys(statuses).map(key => <Action title={statusLabel(key)} key={key} secondary={status !== key} disabled={busy} onPress={() => { setStatus(key); setPage(1); setSelectedId(''); }} />)}</View>
      <RemoteStatus {...list} />
      {list.data?.items.map(item => <View style={ui.card} key={item.id}><Text style={ui.label}>{item.subject}</Text><Text style={ui.body}>{item.requestNo} · {statusLabel(item.status)}</Text><Text style={ui.subtitle}>{label('处理人：', 'Responsável: ')}{item.assignee?.displayName ?? label('共享队列待接单', 'Aguardando a fila compartilhada')} · {label('更新于', 'Atualizado em')} {new Date(item.updatedAt).toLocaleString(locale)}</Text><Action title={label('打开会话', 'Abrir conversa')} secondary disabled={busy} onPress={() => { setSelectedId(item.id); setMessagePage(1); setError(''); }} /></View>)}
      {list.data?.items.length === 0 && <Text style={ui.subtitle}>{label('暂无服务请求。', 'Nenhuma solicitação.')}</Text>}
      <View style={ui.row}><Action title={label('上一页', 'Anterior')} secondary disabled={busy || list.loading || page <= 1} onPress={() => setPage(value => value - 1)} /><Text style={ui.subtitle}>{label(`第 ${page} 页 · 共 ${list.data?.total ?? 0} 条`, `Página ${page} · ${list.data?.total ?? 0} itens`)}</Text><Action title={label('下一页', 'Próxima')} secondary disabled={busy || list.loading || !list.data || page * 20 >= list.data.total} onPress={() => setPage(value => value + 1)} /></View>
    </>}
    <RemoteStatus {...detail} />
    {current && <View style={ui.card}>
      <Text style={ui.section}>{current.subject}</Text><Text style={ui.body}>{current.requestNo} · {statusLabel(current.status)} · {label('版本', 'Versão')} {current.version}</Text><Text style={ui.subtitle}>{label('处理人：', 'Responsável: ')}{current.assignee?.displayName ?? label('共享队列待接单', 'Aguardando a fila compartilhada')}</Text>
      <Action title={label('收起会话', 'Fechar conversa')} secondary disabled={busy} onPress={() => setSelectedId('')} />
      {current.status === 'RESOLVED' && <Action title={label('确认关闭', 'Confirmar encerramento')} disabled={busy} onPress={() => act(() => api!.request(`/service-requests/${current.id}/status`, { method: 'POST', body: JSON.stringify({ expectedVersion: current.version, status: 'CLOSED' }) }), label('服务请求已关闭。', 'Solicitação encerrada.'))} />}
      <RemoteStatus {...messages} />
      {[...(messages.data?.items ?? [])].reverse().map(item => <View key={item.id} style={ui.card}><Text style={ui.label}>{item.sender.displayName}</Text><Text style={ui.subtitle}>{new Date(item.createdAt).toLocaleString(locale)}</Text><Text style={ui.body}>{item.body}</Text></View>)}
      {messages.data?.items.length === 0 && <Text style={ui.subtitle}>{label('暂无会话消息。', 'Nenhuma mensagem.')}</Text>}
      <View style={ui.row}><Action title={label('更新消息', 'Mensagens recentes')} secondary disabled={busy || messages.loading || messagePage <= 1} onPress={() => setMessagePage(value => value - 1)} /><Text style={ui.subtitle}>{label(`消息第 ${messagePage} 页`, `Página de mensagens ${messagePage}`)}</Text><Action title={label('更早消息', 'Mensagens anteriores')} secondary disabled={busy || messages.loading || !messages.data || messagePage * 20 >= messages.data.total} onPress={() => setMessagePage(value => value + 1)} /></View>
      <Text style={ui.label}>{label('服务回复内容', 'Sua resposta')}</Text><TextInput accessibilityLabel={label('服务回复内容', 'Sua resposta')} style={[ui.input, { minHeight: 110 }]} multiline maxLength={4000} value={reply} editable={!busy && current.status !== 'CLOSED'} onChangeText={value => setDrafts(values => ({ ...values, [selectedId]: value }))} />
      {current.status === 'CLOSED' ? <Text style={ui.subtitle}>{label('请求已关闭，不能继续回复；未发送草稿仍保留。', 'A solicitação está encerrada e não aceita respostas; o rascunho não enviado foi mantido.')}</Text> : <Text style={ui.subtitle}>{label('补充等待中或已解决的问题后，请求会重新进入处理中。', 'Ao complementar uma solicitação aguardando informações ou já resolvida, ela volta para Em andamento.')}</Text>}
      <Action title={label('发送回复', 'Enviar resposta')} disabled={busy || detail.loading || current.status === 'CLOSED'} onPress={() => { if (current.status === 'CLOSED') return; return act(async () => {
        await api!.request(`/service-requests/${current.id}/messages`, { method: 'POST', body: JSON.stringify({ expectedVersion: current.version, body: content(reply, label('回复', 'Resposta'), 4000, locale) }) }); setDrafts(values => ({ ...values, [current.id]: '' })); setMessagePage(1);
      }, label('回复已发送。', 'Resposta enviada.')); }} />
    </View>}
  </ScrollView>;
}
