import { useState } from 'react';
import type { LearningAssignment, MyLearningAssignmentPage } from '@northstar/contracts';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { useRemote } from '../src/use-remote';
import { useSession } from '../src/session';
import { Action, RemoteStatus, ui } from '../src/ui';
import { useLocale } from '../src/i18n';

const statuses = { ASSIGNED: ['待开始', 'A iniciar'], IN_PROGRESS: ['学习中', 'Em andamento'], COMPLETED: ['已完成', 'Concluído'], CANCELLED: ['已取消', 'Cancelado'] };
export function LearningScreen() {
  const { api, context } = useSession();
  const { locale } = useLocale();
  const portuguese = locale === 'pt-BR';
  const label = (zh: string, pt: string) => portuguese ? pt : zh;
  const statusLabel = (value: keyof typeof statuses) => statuses[value][portuguese ? 1 : 0];
  const date = (value: string | null) => value ? new Date(value).toLocaleString(locale) : label('未知', 'Desconhecido');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canRead = !!context?.permissionCodes.includes('learning.read');
  const canUpdate = !!context?.permissionCodes.includes('learning.update_self');
  const result = useRemote<MyLearningAssignmentPage>(canRead ? `/learning-assignments/mine?page=${page}&pageSize=20${status ? `&status=${status}` : ''}` : null);
  const refresh = () => { setError(''); result.reload(); };
  const update = async (item: LearningAssignment) => {
    if (!api || !canUpdate || item.employee.id !== context?.user.employeeId || busy || !['ASSIGNED', 'IN_PROGRESS'].includes(item.status)) return;
    setBusy(true); setError('');
    try {
      await api.request(`/learning-assignments/${item.id}`, { method: 'PATCH', body: JSON.stringify({ expectedVersion: item.version, status: item.status === 'ASSIGNED' ? 'IN_PROGRESS' : 'COMPLETED' }) });
      if (status) setPage(1); result.reload();
    } catch (failure) { setError(failure instanceof Error ? failure.message : label('保存失败，请刷新后重试', 'Falha ao salvar. Atualize e tente novamente.')); }
    finally { setBusy(false); }
  };
  return <ScrollView style={ui.page} contentContainerStyle={ui.content} refreshControl={<RefreshControl refreshing={result.loading} onRefresh={() => { if (!busy) refresh(); }} />}>
    <Text style={ui.title}>{label('我的学习计划', 'Meu plano de aprendizagem')}</Text><Text style={ui.subtitle}>{label('查看学习任务并记录开始、完成状态。预计分钟仅供安排，不计算工时或薪酬。', 'Consulte as tarefas e registre início e conclusão. A duração estimada serve apenas para planejamento; não calcula jornada nem remuneração.')}</Text>
    {!canRead ? <Text style={ui.subtitle}>{label('当前账号未开通学习计划查看权限。', 'Esta conta não tem permissão para consultar o plano de aprendizagem.')}</Text> : <>
      <Action title={label('刷新学习计划', 'Atualizar plano')} secondary disabled={busy || result.loading} onPress={refresh} />
      <Text style={ui.label}>{label('学习状态：', 'Status: ')}{status ? statusLabel(status as keyof typeof statuses) : label('全部状态', 'Todos os status')}</Text>
      <View style={ui.row}><Action title={label('全部状态', 'Todos')} secondary={!!status} disabled={busy} onPress={() => { setStatus(''); setPage(1); }} />{Object.entries(statuses).map(([key]) => <Action title={statusLabel(key as keyof typeof statuses)} key={key} secondary={status !== key} disabled={busy} onPress={() => { setStatus(key); setPage(1); }} />)}</View>
      <RemoteStatus {...result} reload={refresh} />{!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
      {result.data?.linked === false ? <Text style={ui.subtitle}>{label('账号尚未绑定员工档案，暂无法查询本人学习计划。', 'A conta ainda não está vinculada a um cadastro de colaborador; não é possível consultar o plano.')}</Text> : <>
        {result.data?.items.map(item => <View style={ui.card} key={item.id}>
          <Text style={ui.label}>{item.title}</Text><Text style={ui.body}>{statusLabel(item.status as keyof typeof statuses)}</Text>
          {!!item.summary && <Text style={ui.body}>{item.summary}</Text>}
          <Text style={ui.subtitle}>{label('截止日期：', 'Prazo: ')}{item.dueDate ?? label('未设置', 'Não definido')}</Text><Text style={ui.subtitle}>{label('预计时长：', 'Duração estimada: ')}{item.estimatedMinutes == null ? label('未设置', 'Não definido') : `${item.estimatedMinutes} ${label('分钟', 'min')}`}</Text>
          <Text style={ui.subtitle}>{label('分配时间：', 'Atribuído em: ')}{date(item.assignedAt)}</Text>{item.status === 'COMPLETED' && <Text style={ui.subtitle}>{label('完成时间：', 'Concluído em: ')}{date(item.completedAt)}</Text>}
          {canUpdate && item.employee.id === context?.user.employeeId && ['ASSIGNED', 'IN_PROGRESS'].includes(item.status) && <Action title={item.status === 'ASSIGNED' ? label('开始学习', 'Iniciar') : label('标记完成', 'Marcar como concluído')} disabled={busy || result.loading} onPress={() => update(item)} />}
        </View>)}
        {result.data?.items.length === 0 && <Text style={ui.subtitle}>{label('暂无学习计划。', 'Nenhum plano de aprendizagem.')}</Text>}
      </>}
      <View style={ui.row}><Action title={label('上一页', 'Anterior')} secondary disabled={busy || result.loading || page <= 1} onPress={() => setPage(value => value - 1)} /><Text style={ui.subtitle}>{label(`第 ${page} 页 · 共 ${result.data?.total ?? 0} 条`, `Página ${page} · ${result.data?.total ?? 0} itens`)}</Text><Action title={label('下一页', 'Próxima')} secondary disabled={busy || result.loading || !result.data || page * 20 >= result.data.total} onPress={() => setPage(value => value + 1)} /></View>
    </>}
  </ScrollView>;
}
