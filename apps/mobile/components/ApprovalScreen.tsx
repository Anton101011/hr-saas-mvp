import { useEffect, useRef, useState } from 'react';
import { changeBusinessFields, changeFieldLabel, formatChangeBusinessField } from './employee-change-format';
import { Alert, Modal, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import type { WorkflowTask } from '@northstar/contracts';
import { useSession } from '../src/session';
import { useRemote } from '../src/use-remote';
import { Action, RemoteStatus, ui } from '../src/ui';
import { useLocale } from '../src/i18n';
import { approvalLabel } from '@northstar/i18n';
type TaskDetail = { requesterName: string; business: Record<string, unknown> | null };
export function ApprovalScreen({ initialBusinessId }: { initialBusinessId?: string | null }) {
  const { api, context, refreshContext } = useSession();
  const { locale } = useLocale();
  const label = (zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
  const businessLabel = (type: string) => approvalLabel(locale, `business.${type}`);
  const remote = useRemote<WorkflowTask[]>(context?.permissionCodes.includes('workflows.tasks.read_self') ? '/workflow-tasks?status=PENDING' : null);
  const focusHandled = useRef(false);
  const [selected, setSelected] = useState<WorkflowTask | null>(null); const [comment, setComment] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  useEffect(() => {
    if (!initialBusinessId || focusHandled.current || !remote.data) return;
    focusHandled.current = true;
    const task = remote.data.find(item => item.instance.businessType === 'LEARNING_NOMINATION' && item.instance.businessId === initialBusinessId && item.status === 'PENDING');
    if (task) setSelected(task);
  }, [initialBusinessId, remote.data]);
  const detail = useRemote<TaskDetail>(selected ? `/workflow-tasks/${selected.id}` : null);
  const employeeChange = !!selected && ['EMPLOYEE_TRANSFER', 'EMPLOYEE_SEPARATION'].includes(selected.instance.businessType);
  const decisionPermissions: Record<string, string> = { HC_REQUEST: 'hc.approve', LEAVE_REQUEST: 'leave.approve', ATTENDANCE_CORRECTION: 'attendance.approve_correction', SALARY_CHANGE: 'payroll.salary_change', EMPLOYEE_TRANSFER: 'employees.transfer', EMPLOYEE_SEPARATION: 'employees.separate', LEARNING_NOMINATION: 'learning.assign' };
  const executable = !!selected && selected.status === 'PENDING' && selected.instance.requesterUserId !== context?.user.id && !!context?.permissionCodes.includes('workflows.tasks.decide') && !!context?.permissionCodes.includes(decisionPermissions[selected.instance.businessType] ?? '');
  const submit = (decision: 'APPROVED' | 'REJECTED') => {
    if (!selected || !api || busy || !detail.data?.business || !executable) return;
    const task = selected;
    Alert.alert(decision === 'APPROVED' ? label('确认批准？', 'Confirmar aprovação?') : label('确认驳回？', 'Confirmar rejeição?'), label('提交后将记录到审批日志。', 'A decisão será registrada no histórico de aprovações.'), [{ text: label('取消', 'Cancelar'), style: 'cancel' }, { text: label('确认', 'Confirmar'), onPress: async () => {
      setBusy(true); setError('');
      try { await api.request(`/workflow-tasks/${task.id}/decision`, { method: 'POST', body: JSON.stringify({ decision, comment }) }); setSelected(null); remote.reload(); await refreshContext(); }
      catch (reason) { setError(reason instanceof Error ? reason.message : label('审批提交失败', 'Falha ao enviar a decisão')); remote.reload(); }
      finally { setBusy(false); }
    } }]);
  };
  return <ScrollView style={ui.page} contentContainerStyle={ui.content} refreshControl={<RefreshControl refreshing={remote.loading} onRefresh={remote.reload} />}>
    <Text style={ui.title}>{label('审批中心', 'Central de aprovações')}</Text><Text style={ui.subtitle}>{label('仅显示分配给你的任务，提交时由服务端再次校验资格。', 'Exibe apenas tarefas atribuídas a você. A autorização é verificada novamente pelo servidor no envio.')}</Text><RemoteStatus {...remote} />
    {!context?.permissionCodes.includes('workflows.tasks.read_self') && <Text style={ui.subtitle}>{label('当前账号未开通审批待办权限。', 'Esta conta não tem permissão para consultar tarefas de aprovação.')}</Text>}{remote.data?.length === 0 && <Text style={ui.subtitle}>{label('暂无待处理审批。', 'Nenhuma aprovação pendente.')}</Text>}
    {remote.data?.map(task => <View key={task.id} style={ui.card}><Text style={ui.label}>{businessLabel(task.instance.businessType)}</Text><Text style={ui.body}>{locale === 'pt-BR' ? `Etapa ${task.stepOrder}` : `第 ${task.stepOrder} 步`} · {new Date(task.assignedAt).toLocaleString(locale)}</Text><Text style={ui.subtitle}>{label('业务编号', 'Processo')} {task.instance.businessId}</Text><Action title={label('查看并处理', 'Ver e processar')} disabled={!context?.permissionCodes.includes('workflows.tasks.decide') || task.instance.requesterUserId === context?.user.id} onPress={() => { setSelected(task); setComment(''); setError(''); }} /></View>)}
    <Modal visible={!!selected} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => { if (!busy) setSelected(null); }}><ScrollView contentContainerStyle={[ui.content, { paddingTop: 30 }]} keyboardShouldPersistTaps="handled">
      <Text style={ui.title}>{selected ? businessLabel(selected.instance.businessType) : label('审批', 'Aprovação')}</Text><Text style={ui.subtitle}>{label('业务编号：', 'Processo:')}{selected?.instance.businessId}</Text><Text style={ui.body}>{label('审批意见', 'Comentário da aprovação')}</Text><TextInput accessibilityLabel={label('审批意见', 'Comentário da aprovação')} style={[ui.input, { minHeight: 100 }]} multiline value={comment} maxLength={1000} onChangeText={setComment} editable={!busy} />{!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
      <RemoteStatus {...detail} />
      {detail.data && <View style={ui.card}><Text style={ui.label}>{label('申请人：', 'Solicitante:')}{detail.data.requesterName}</Text>{Object.entries(detail.data.business ?? {}).filter(([key]) => !employeeChange || changeBusinessFields.has(key)).map(([key, value]) => { const fieldLabel = approvalLabel(locale, `field.${key}`); const title = fieldLabel !== `field.${key}` ? fieldLabel : changeFieldLabel(key, locale); return <Text key={key} style={ui.body}>{title}：{employeeChange ? formatChangeBusinessField(key, value, locale) : value === null ? '—' : typeof value === 'object' ? String((value as { name?: string; title?: string }).name || (value as { title?: string }).title || '—') : String(value)}</Text>; })}</View>}
      {employeeChange && <Text style={ui.subtitle}>{label('批准后立即执行异动；申请期间员工任职不变。', 'A aprovação executa a alteração imediatamente; o vínculo não muda durante a solicitação.')}</Text>}{!executable && <Text style={ui.subtitle}>{label('任务已完成或当前账号没有此业务的审批权限。', 'A tarefa foi concluída ou esta conta não tem permissão para aprovar este processo.')}</Text>}
      <Action title={busy ? label('提交中…', 'Enviando…') : label('批准', 'Aprovar')} disabled={busy || detail.loading || !detail.data?.business || !executable} onPress={() => submit('APPROVED')} /><Action title={label('驳回', 'Rejeitar')} disabled={busy || detail.loading || !detail.data?.business || !executable} secondary onPress={() => submit('REJECTED')} /><Action title={label('返回待办', 'Voltar às tarefas')} disabled={busy} secondary onPress={() => setSelected(null)} />
    </ScrollView></Modal>
  </ScrollView>;
}
