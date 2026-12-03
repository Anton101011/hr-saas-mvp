'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { NotificationPage } from '@northstar/contracts';
import { useWorkspaceData, type WorkspaceApi } from './workspace-api';
import { useLocale } from './i18n/LocaleProvider';

export function Notifications({ api }: { api: WorkspaceApi }) {
  const router = useRouter();
  const { locale } = useLocale();
  const label = (zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const result = useWorkspaceData<NotificationPage>(api, `/notifications?page=${page}&pageSize=20&unreadOnly=${unreadOnly}`, revision);
  const refresh = () => { setError(''); setRevision(value => value + 1); };
  const markRead = async (id: string) => {
    if (busy || result.loading) return;
    setBusy(true); setError('');
    try {
      await api(`/notifications/${id}/read`, 'POST');
      if (unreadOnly && result.data?.items.length === 1 && page > 1) setPage(value => value - 1);
      setRevision(value => value + 1);
    }
    catch (reason) { setError(reason instanceof Error ? reason.message : label('标记已读失败，请重试', 'Não foi possível marcar como lida. Tente novamente.')); }
    finally { setBusy(false); }
  };
  const openRelated = async (item: NotificationPage['items'][number]) => {
    const target = item.businessType === 'LEARNING_ASSIGNMENT' || item.businessType === 'LEARNING_COURSE_VERSION'
      ? item.businessType === 'LEARNING_ASSIGNMENT' && item.businessId ? `/learning?assignmentId=${encodeURIComponent(item.businessId)}` : item.businessType === 'LEARNING_COURSE_VERSION' && item.businessId ? item.eventType === 'LEARNING_COURSE_REVIEW_REQUESTED' ? `/learning?reviewVersionId=${encodeURIComponent(item.businessId)}` : `/learning?courseVersionId=${encodeURIComponent(item.businessId)}` : '/learning'
      : item.businessType === 'LEARNING_SESSION'
        ? item.businessId ? `/training?sessionId=${encodeURIComponent(item.businessId)}` : '/training'
        : item.businessType === 'LEARNING_NOMINATION'
          ? item.eventType === 'APPROVAL_REQUIRED' && item.businessId ? `/approvals?businessId=${encodeURIComponent(item.businessId)}` : '/learning'
          : null;
    if (!target || busy || result.loading) return;
    setBusy(true); setError('');
    try {
      if (!item.readAt) await api(`/notifications/${item.id}/read`, 'POST');
      router.push(target);
    }
    catch (reason) { setError(reason instanceof Error ? reason.message : label('无法打开关联页面，请重试', 'Não foi possível abrir a página relacionada. Tente novamente.')); }
    finally { setBusy(false); }
  };
  const disabled = busy || result.loading;
  const lastPage = result.data ? Math.max(1, Math.ceil(result.data.total / result.data.pageSize)) : page;
  return <section className="panel" aria-label={label('消息中心', 'Central de notificações')} aria-busy={disabled}>
    <div className="panel-heading"><h2>{label('消息中心', 'Central de notificações')}</h2><button disabled={disabled} onClick={refresh}>{label('刷新消息', 'Atualizar notificações')}</button></div>
    <div className="chart-toolbar"><button aria-pressed={unreadOnly} disabled={disabled} onClick={() => { setPage(1); setUnreadOnly(value => !value); setError(''); }}>{unreadOnly ? label('查看全部消息', 'Ver todas') : label('仅看未读', 'Somente não lidas')}</button></div>
    {result.loading && <p role="status">{label('正在读取消息…', 'Carregando notificações…')}</p>}
    {(error || result.error) && <div role="alert" className="notice"><p>{error || result.error}</p><button disabled={disabled} onClick={refresh}>{label('重新加载消息', 'Carregar notificações novamente')}</button></div>}
    {result.data && <>
      <p className="muted">{label(`未读 ${result.data.unreadCount} 条 · 共 ${result.data.total} 条`, `${result.data.unreadCount} não lidas · ${result.data.total} no total`)}</p>
      {result.data.items.map(item => <article className="budget-card" key={item.id} style={{ overflowWrap: 'anywhere' }}>
        <h3>{item.title}</h3><p>{item.readAt ? label('已读', 'Lida') : label('未读', 'Não lida')} · {new Date(item.createdAt).toLocaleString(locale)}</p>
        <p style={{ whiteSpace: 'pre-wrap' }}>{item.body}</p>
        {['LEARNING_ASSIGNMENT', 'LEARNING_SESSION', 'LEARNING_COURSE_VERSION', 'LEARNING_NOMINATION'].includes(item.businessType ?? '') && <button disabled={disabled} onClick={() => void openRelated(item)}>{item.businessType === 'LEARNING_SESSION' ? label('打开培训场次', 'Abrir sessões de treinamento') : item.businessType === 'LEARNING_NOMINATION' && item.eventType === 'APPROVAL_REQUIRED' ? label('打开审批', 'Abrir aprovações') : label('打开学习计划', 'Abrir aprendizagem')}</button>}
        {!item.readAt && <button disabled={disabled} onClick={() => markRead(item.id)}>{label('标记已读', 'Marcar como lida')}</button>}
      </article>)}
      {!result.data.items.length && <p className="empty">{unreadOnly ? label('暂无未读通知。', 'Nenhuma notificação não lida.') : label('暂无通知。', 'Nenhuma notificação.')}</p>}
    </>}
    <nav className="chart-toolbar" aria-label={label('消息分页', 'Paginação de notificações')}>
      <button disabled={disabled || page <= 1} onClick={() => { setPage(value => value - 1); setError(''); }}>{label('上一页', 'Anterior')}</button>
      <span>{label(`第 ${page} / ${lastPage} 页`, `Página ${page} / ${lastPage}`)}</span>
      <button disabled={disabled || !result.data || page >= lastPage} onClick={() => { setPage(value => value + 1); setError(''); }}>{label('下一页', 'Próxima')}</button>
    </nav>
  </section>;
}
