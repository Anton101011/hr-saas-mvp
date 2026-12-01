'use client';
import { useState } from 'react';
import { useLocale } from './i18n/LocaleProvider';
import type { ServiceRequest, ServiceRequestPage, ServiceMessagePage } from '@northstar/contracts';
import { formData, useWorkspaceData, type WorkspaceApi } from './workspace-api';

const categories: Record<string, [string, string]> = { PEOPLE: ['人事档案', 'Cadastro de pessoal'], PAYROLL: ['工资单', 'Folha de pagamento'], ATTENDANCE: ['考勤假期', 'Ponto e licenças'], BENEFITS: ['福利', 'Benefícios'], OTHER: ['其他', 'Outros'] };
const statuses: Record<string, [string, string]> = { OPEN: ['待接单', 'Aguardando atendimento'], IN_PROGRESS: ['处理中', 'Em andamento'], WAITING_EMPLOYEE: ['等待员工补充', 'Aguardando informações do colaborador'], RESOLVED: ['已解决', 'Resolvido'], CLOSED: ['已关闭', 'Encerrado'] };
const transitions: Record<string, string[]> = { IN_PROGRESS: ['WAITING_EMPLOYEE', 'RESOLVED'], WAITING_EMPLOYEE: ['IN_PROGRESS', 'RESOLVED'], RESOLVED: ['IN_PROGRESS', 'CLOSED'] };
const actionLabels: Record<string, [string, string]> = { IN_PROGRESS: ['继续处理', 'Continuar atendimento'], WAITING_EMPLOYEE: ['等待员工补充', 'Aguardar informações'], RESOLVED: ['标记已解决', 'Marcar como resolvido'], CLOSED: ['确认关闭', 'Confirmar encerramento'] };
const date = (value: string, locale: string) => new Date(value).toLocaleString(locale);
function content(value: unknown, label: string, max: number, locale: string) {
  const text = String(value ?? '').trim();
  if (!text || text.length > max) throw Error(locale === 'pt-BR' ? `${label} deve ter entre 1 e ${max} caracteres.` : `${label}需填写 1 至 ${max} 个字符。`);
  return text;
}
export function Services({ api, userId, canReadSelf, canCreate, canManage }: {
  api: WorkspaceApi; userId: string; canReadSelf: boolean; canCreate: boolean; canManage: boolean;
}) {
  const { locale } = useLocale();
  const L = (zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
  const statusLabel = (key: string) => statuses[key] ? (locale === 'pt-BR' ? statuses[key][1] : statuses[key][0]) : key;
  const [scope, setScope] = useState(canReadSelf ? 'mine' : 'queue');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [selectedId, setSelectedId] = useState('');
  const [messagePage, setMessagePage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const canList = scope === 'mine' ? canReadSelf : canManage;
  const list = useWorkspaceData<ServiceRequestPage>(api, canList ? `/service-requests?page=${page}&pageSize=20&scope=${scope}${status ? `&status=${status}` : ''}` : null, revision);
  const detail = useWorkspaceData<ServiceRequest>(api, selectedId && (canReadSelf || canManage) ? `/service-requests/${selectedId}` : null, revision);
  const current = detail.data?.id === selectedId ? detail.data : null;
  const own = !!current && canReadSelf && current.requester.id === userId;
  const canThread = !!current && (own || canManage);
  const messages = useWorkspaceData<ServiceMessagePage>(api, canThread ? `/service-requests/${selectedId}/messages?page=${messagePage}&pageSize=20` : null, revision);
  const reply = drafts[selectedId] ?? '';
  const act = async (work: () => Promise<unknown>, success: string) => {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try { await work(); setRevision(value => value + 1); setNotice(success); }
    catch (failure) { setError(failure instanceof Error ? failure.message : L("操作失败，请刷新后重试", "Não foi possível concluir. Atualize e tente novamente.")); }
    finally { setBusy(false); }
  };
  const refresh = () => { setError(''); setRevision(value => value + 1); };
  return <section className="panel" aria-label={L("员工服务中心", "Central de atendimento ao colaborador")}>
    <div className="panel-heading"><h2>{L("员工服务中心", "Central de atendimento ao colaborador")}</h2><button disabled={busy || list.loading || detail.loading} onClick={refresh}>{L("刷新服务请求", "Atualizar solicitações")}</button></div>
    <p className="muted">{L("向共享 HR 服务队列提交问题并查看处理进展。无需绑定员工档案。所有时间按设备本地时区", "Envie dúvidas para a fila compartilhada de RH e acompanhe o andamento. Não é necessário ter um cadastro de colaborador. Os horários seguem o fuso local do dispositivo")} {Intl.DateTimeFormat().resolvedOptions().timeZone} {L("展示。", ".")}</p>
    {[error, list.error, detail.error, messages.error].filter(Boolean).map((text, index) => <p role="alert" className="notice" key={index}>{text}</p>)}
    {notice && <p role="status">{notice}</p>}
    {canCreate && <details><summary>{L("提交服务请求", "Enviar solicitação de atendimento")}</summary><form className="form-grid" aria-label={L("提交服务请求", "Enviar solicitação de atendimento")} onSubmit={event => {
      const values = formData(event), form = event.currentTarget;
      void act(async () => {
        if (!Object.hasOwn(categories, String(values.category))) throw Error(L("请选择有效问题类型。", "Selecione um tipo de solicitação válido."));
        const saved = await api<ServiceRequest>('/service-requests', 'POST', { category: values.category, subject: content(values.subject, L("主题", "Assunto"), 200, locale), body: content(values.body, L("问题描述", "Descrição do problema"), 4000, locale) });
        form?.reset(); setPage(1); if (canReadSelf || canManage) { setSelectedId(saved.id); setMessagePage(1); }
      }, L("服务请求已提交。", "Solicitação enviada."));
    }}>
      <label>{L("服务问题类型", "Tipo de solicitação")}<select name="category" aria-label={L("服务问题类型", "Tipo de solicitação")} disabled={busy}>{Object.entries(categories).map(([key, labels]) => <option value={key} key={key}>{locale === 'pt-BR' ? labels[1] : labels[0]}</option>)}</select></label>
      <label>{L("服务主题", "Assunto da solicitação")}<input name="subject" required maxLength={200} disabled={busy} /></label>
      <label>{L("问题描述", "Descrição do problema")}<textarea name="body" required maxLength={4000} rows={4} disabled={busy} style={{ width: '100%', minWidth: 0 }} /></label>
      <button className="primary" disabled={busy}>{L("提交给 HR", "Enviar ao RH")}</button>
    </form></details>}
    {(canReadSelf || canManage) ? <>
      <div className="chart-toolbar">{canReadSelf && <button disabled={busy} aria-pressed={scope === 'mine'} onClick={() => { setScope('mine'); setPage(1); setSelectedId(''); }}>{L("我的服务请求", "Minhas solicitações")}</button>}{canManage && <button disabled={busy} aria-pressed={scope === 'queue'} onClick={() => { setScope('queue'); setPage(1); setSelectedId(''); }}>{L("共享服务队列", "Fila compartilhada de atendimento")}</button>}</div>
      <label>{L("服务请求状态", "Status da solicitação")}<select aria-label={L("服务请求状态", "Status da solicitação")} value={status} disabled={busy} onChange={event => { setStatus(event.target.value); setPage(1); setSelectedId(''); }}><option value="">{L("全部状态", "Todos os status")}</option>{Object.entries(statuses).map(([key, labels]) => <option key={key} value={key}>{locale === 'pt-BR' ? labels[1] : labels[0]}</option>)}</select></label>
      {list.loading && <p role="status">{L("正在读取服务请求…", "Carregando solicitações…")}</p>}
      {list.data?.items.map(item => <article className="budget-card" key={item.id} style={{ overflowWrap: 'anywhere' }}>
        <h3>{item.subject}</h3><p>{item.requestNo} · {statusLabel(item.status)} {L("· 申请人", "· Solicitante")} {item.requester.displayName}</p><p>{L("处理人：", "Responsável:")}{item.assignee?.displayName ?? L("共享队列待接单", "Aguardando atendimento na fila compartilhada")} {L("· 更新于", "· Atualizado em")} {date(item.updatedAt, locale)}</p>
        <button disabled={busy} onClick={() => { setSelectedId(item.id); setMessagePage(1); setError(''); setNotice(''); }}>{L("打开会话", "Abrir conversa")}</button>
      </article>)}
      {list.data?.items.length === 0 && <p className="empty">{L("暂无服务请求。", "Nenhuma solicitação.")}</p>}
      <nav aria-label={L("服务请求分页", "Paginação de solicitações")} className="chart-toolbar"><button disabled={busy || list.loading || page <= 1} onClick={() => setPage(value => value - 1)}>{L("上一页", "Anterior")}</button><span>{L("第", "Página")} {page} {L("页 · 共", "· Total de")} {list.data?.total ?? 0} {L("条", "solicitações")}</span><button disabled={busy || list.loading || !list.data || page * 20 >= list.data.total} onClick={() => setPage(value => value + 1)}>{L("下一页", "Próxima")}</button></nav>
    </> : <p className="muted">{L("当前账号未开通服务请求查看权限；可提交时不读取服务列表。", "Sua conta não tem permissão para consultar solicitações. O sistema não lê a lista quando você só pode enviar.")}</p>}
    {selectedId && detail.loading && <p role="status">{L("正在打开会话…", "Abrindo conversa…")}</p>}
    {canThread && current && <section className="budget-card" aria-label={L("服务请求会话", "Conversa da solicitação")} style={{ overflowWrap: 'anywhere' }}>
      <div className="panel-heading"><h3>{current.subject}</h3><button disabled={busy} onClick={() => setSelectedId('')}>{L("收起会话", "Fechar conversa")}</button></div>
      <p>{current.requestNo} · {statusLabel(current.status)} {L("· 版本", "· Versão")} {current.version}</p><p>{L("申请人：", "Solicitante:")}{current.requester.displayName} {L("· 处理人：", "· Responsável:")}{current.assignee?.displayName ?? L("共享队列待接单", "Aguardando atendimento na fila compartilhada")}</p>
      <div className="chart-toolbar">
        {canManage && current.status === 'OPEN' && !current.assignee && <button disabled={busy} onClick={() => act(() => api(`/service-requests/${current.id}/claim`, 'POST', { expectedVersion: current.version }), L("已接单。", "Solicitação atribuída."))}>{L("接单处理", "Assumir atendimento")}</button>}
        {(canManage ? transitions[current.status] ?? [] : own && current.status === 'RESOLVED' ? ['CLOSED'] : []).map(next => <button key={next} disabled={busy} onClick={() => act(() => api(`/service-requests/${current.id}/status`, 'POST', { expectedVersion: current.version, status: next }), L("服务状态已更新。", "Status atualizado."))}>{locale === 'pt-BR' ? actionLabels[next][1] : actionLabels[next][0]}</button>)}
      </div>
      {messages.loading && <p role="status">{L("正在读取会话消息…", "Carregando mensagens…")}</p>}
      {[...(messages.data?.items ?? [])].reverse().map(item => <article key={item.id} className="budget-card"><p>{item.sender.displayName} · {date(item.createdAt, locale)}</p><p style={{ whiteSpace: 'pre-wrap' }}>{item.body}</p></article>)}
      {messages.data?.items.length === 0 && <p className="empty">{L("暂无会话消息。", "Nenhuma mensagem.")}</p>}
      <nav aria-label={L("服务消息分页", "Paginação de mensagens")} className="chart-toolbar"><button disabled={busy || messages.loading || messagePage <= 1} onClick={() => setMessagePage(value => value - 1)}>{L("更新消息", "Mensagens recentes")}</button><span>{L("消息第", "Página de mensagens")} {messagePage}{L("页", "")}</span><button disabled={busy || messages.loading || !messages.data || messagePage * 20 >= messages.data.total} onClick={() => setMessagePage(value => value + 1)}>{L("更早消息", "Mensagens anteriores")}</button></nav>
      <form aria-label={L("回复服务请求", "Responder à solicitação")} onSubmit={event => {
        event.preventDefault(); if (current.status === 'CLOSED') return;
        void act(async () => {
          await api(`/service-requests/${current.id}/messages`, 'POST', { expectedVersion: current.version, body: content(reply, L("回复", "Resposta"), 4000, locale) });
          setDrafts(values => ({ ...values, [current.id]: '' })); setMessagePage(1);
        }, L("回复已发送。", "Resposta enviada."));
      }}>
        <label>{L("服务回复内容", "Sua resposta")}<textarea aria-label={L("服务回复内容", "Sua resposta")} value={reply} onChange={event => setDrafts(values => ({ ...values, [selectedId]: event.target.value }))} rows={4} maxLength={4000} disabled={busy || current.status === 'CLOSED'} style={{ width: '100%', minWidth: 0 }} /></label>
        {current.status === 'CLOSED' ? <p className="muted">{L("请求已关闭，不能继续回复；未发送草稿仍保留。", "A solicitação foi encerrada e não aceita novas respostas. O rascunho não enviado foi mantido.")}</p> : <p className="muted">{L("申请人补充等待中或已解决的问题后，服务请求会重新进入处理中。", "Quando o solicitante responder a uma solicitação aguardando informações ou já resolvida, ela voltará para Em andamento.")}</p>}
        <button className="primary" disabled={busy || detail.loading || current.status === 'CLOSED'}>{L("发送回复", "Enviar resposta")}</button>
      </form>
    </section>}
  </section>;
}
