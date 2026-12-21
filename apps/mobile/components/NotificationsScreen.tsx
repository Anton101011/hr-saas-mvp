import { useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import type { NotificationPage } from '@northstar/contracts';
import { useRemote } from '../src/use-remote';
import { useSession } from '../src/session';
import { Action, RemoteStatus, ui } from '../src/ui';
import { useLocale } from '../src/i18n';

export function NotificationsScreen({ onNavigate }: { onNavigate: (tab: 'learning' | 'training' | 'approvals', target?: { kind: 'assignment' | 'session' | 'approvalBusiness'; id: string } | null) => void }) {
  const { api, context } = useSession();
  const { locale } = useLocale();
  const label = (zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const permitted = !!context?.permissionCodes.includes('notifications.read_self');
  const result = useRemote<NotificationPage>(permitted ? `/notifications?page=${page}&pageSize=20&unreadOnly=${unreadOnly}` : null);
  const refresh = () => { setError(''); result.reload(); };
  const markRead = async (id: string) => {
    if (!api || !permitted || busy || result.loading) return;
    setBusy(true); setError('');
    try {
      await api.request(`/notifications/${id}/read`, { method: 'POST' });
      if (unreadOnly && result.data?.items.length === 1 && page > 1) setPage(value => value - 1);
      result.reload();
    }
    catch (reason) { setError(reason instanceof Error ? reason.message : label('标记已读失败，请重试', 'Não foi possível marcar como lida. Tente novamente.')); }
    finally { setBusy(false); }
  };
  const openRelated = async (item: NotificationPage['items'][number]) => {
    if (!item.businessType) return;
    const target = item.businessType === 'LEARNING_ASSIGNMENT' || item.businessType === 'LEARNING_COURSE_VERSION'
      ? 'learning'
      : item.businessType === 'LEARNING_SESSION'
        ? 'training'
        : item.businessType === 'LEARNING_NOMINATION'
          ? item.eventType === 'APPROVAL_REQUIRED' ? 'approvals' : 'learning'
          : null;
    if (!target) return;
    if (!api || busy || result.loading) return;
    setBusy(true); setError('');
    try {
      if (!item.readAt) await api.request(`/notifications/${item.id}/read`, { method: 'POST' });
      const targetRef = item.businessId && item.businessType === 'LEARNING_ASSIGNMENT' ? { kind: 'assignment' as const, id: item.businessId } : item.businessId && item.businessType === 'LEARNING_SESSION' ? { kind: 'session' as const, id: item.businessId } : item.businessId && item.businessType === 'LEARNING_NOMINATION' && item.eventType === 'APPROVAL_REQUIRED' ? { kind: 'approvalBusiness' as const, id: item.businessId } : null;
      onNavigate(target, targetRef);
    } catch (reason) { setError(reason instanceof Error ? reason.message : label('无法打开关联页面，请重试', 'Não foi possível abrir a página relacionada. Tente novamente.')); }
    finally { setBusy(false); }
  };
  const disabled = busy || result.loading;
  const lastPage = result.data ? Math.max(1, Math.ceil(result.data.total / result.data.pageSize)) : page;
  return <ScrollView style={ui.page} contentContainerStyle={ui.content} refreshControl={<RefreshControl refreshing={result.loading} onRefresh={() => { if (!busy) refresh(); }} />}>
    <Text style={ui.title}>{label('消息中心', 'Central de notificações')}</Text>
    {!permitted ? <Text style={ui.subtitle}>{label('当前账号未开通消息查看权限。', 'Esta conta não tem permissão para consultar notificações.')}</Text> : <>
      <View style={ui.row}><Action title={label('刷新消息', 'Atualizar notificações')} onPress={refresh} disabled={disabled} /><Action title={unreadOnly ? label('查看全部消息', 'Ver todas') : label('仅看未读', 'Somente não lidas')} secondary disabled={disabled} onPress={() => { setPage(1); setUnreadOnly(value => !value); setError(''); }} /></View>
      <RemoteStatus {...result} reload={refresh} />
      {!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
      {result.data && <>
        <Text style={ui.subtitle}>{label(`未读 ${result.data.unreadCount} 条 · 共 ${result.data.total} 条`, `${result.data.unreadCount} não lidas · ${result.data.total} no total`)}</Text>
        {result.data.items.map(item => <View style={ui.card} key={item.id}>
          <Text style={ui.label}>{item.title}</Text><Text style={ui.subtitle}>{item.readAt ? label('已读', 'Lida') : label('未读', 'Não lida')} · {new Date(item.createdAt).toLocaleString(locale)}</Text>
          <Text style={ui.body}>{item.body}</Text>
          {['LEARNING_ASSIGNMENT', 'LEARNING_SESSION', 'LEARNING_COURSE_VERSION', 'LEARNING_NOMINATION'].includes(item.businessType ?? '') && <Action title={item.businessType === 'LEARNING_SESSION' ? label('打开培训场次', 'Abrir sessões de treinamento') : item.businessType === 'LEARNING_NOMINATION' && item.eventType === 'APPROVAL_REQUIRED' ? label('打开审批', 'Abrir aprovações') : label('打开学习计划', 'Abrir aprendizagem')} secondary disabled={disabled} onPress={() => void openRelated(item)} />}
          {!item.readAt && <Action title={label('标记已读', 'Marcar como lida')} secondary disabled={disabled} onPress={() => markRead(item.id)} />}
        </View>)}
        {!result.data.items.length && <Text style={ui.subtitle}>{unreadOnly ? label('暂无未读通知。', 'Nenhuma notificação não lida.') : label('暂无通知。', 'Nenhuma notificação.')}</Text>}
      </>}
      <View style={ui.row}><Action title={label('上一页', 'Anterior')} secondary disabled={disabled || page <= 1} onPress={() => { setPage(value => value - 1); setError(''); }} /><Text style={ui.subtitle}>{label(`第 ${page} / ${lastPage} 页`, `Página ${page} / ${lastPage}`)}</Text><Action title={label('下一页', 'Próxima')} secondary disabled={disabled || !result.data || page >= lastPage} onPress={() => { setPage(value => value + 1); setError(''); }} /></View>
    </>}
  </ScrollView>;
}
