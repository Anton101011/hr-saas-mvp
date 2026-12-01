import { useState } from 'react';
import { RefreshControl, ScrollView, Share, Text, View } from 'react-native';
import { useRemote } from '../src/use-remote';
import { useSession } from '../src/session';
import { Action, RemoteStatus, ui } from '../src/ui';
import { useLocale } from '../src/i18n';

type Issue = { id: string; type: string; issuedAt: string; snapshot: { text?: string } };
type CertificateRequest = { id: string; type: 'EMPLOYMENT' | 'PAYROLL'; status: string; version: number; createdAt: string; issue?: Issue | null };
type Mine = { linked: boolean; items: CertificateRequest[] };
type Payslips = { items: { id: string; period: string; currency: string }[] };

export function CertificatesScreen() {
  const { api, context } = useSession();
  const { locale } = useLocale();
  const label = (zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const canRead = !!context?.permissionCodes.includes('certificates.read_self');
  const canRequest = !!context?.permissionCodes.includes('certificates.request_self');
  const mine = useRemote<Mine>(canRead ? '/certificate-requests/mine' : null);
  const slips = useRemote<Payslips>(canRequest && context?.permissionCodes.includes('payroll.read_self') ? '/me/payslips?page=1&pageSize=50' : null);
  const run = async (work: () => Promise<unknown>) => { if (busy) return; setBusy(true); setError(''); try { await work(); mine.reload(); } catch (failure) { setError(failure instanceof Error ? failure.message : label('操作失败，请重试。', 'Falha na operação. Tente novamente.')); } finally { setBusy(false); } };
  const request = (type: 'EMPLOYMENT' | 'PAYROLL', sourcePayslipId?: string) => void run(async () => { if (!api) return; await api.request('/certificate-requests', { method: 'POST', body: JSON.stringify({ type, ...(sourcePayslipId ? { sourcePayslipId } : {}) }) }); });
  const download = (issue: Issue) => void run(async () => { if (!api) return; const data = await api.request<Issue>(`/me/certificates/${issue.id}/download`); await Share.share({ title: label('员工证明', 'Comprovante do colaborador'), message: data.snapshot.text ?? JSON.stringify(data.snapshot) }); });
  return <ScrollView style={ui.page} contentContainerStyle={ui.content} refreshControl={<RefreshControl refreshing={mine.loading} onRefresh={mine.reload} />}>
    <Text style={ui.title}>{label('我的证明', 'Meus comprovantes')}</Text><Text style={ui.subtitle}>{label('证明由 HR 根据已核验的人事资料和已发布工资结果出具。', 'Os comprovantes são emitidos pelo RH com base em dados pessoais verificados e resultados salariais publicados.')}</Text>
    {!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
    {!canRead && <Text style={ui.subtitle}>{label('当前账号未开通证明查看权限。', 'Esta conta não tem permissão para consultar comprovantes.')}</Text>}
    {canRequest && <View style={ui.card}><Text style={ui.label}>{label('申请在职证明', 'Solicitar comprovante de vínculo')}</Text><Action title={label('提交在职证明申请', 'Enviar solicitação')} disabled={busy} onPress={() => request('EMPLOYMENT')} /></View>}
    {canRequest && canRead && <View style={ui.card}><Text style={ui.label}>{label('工资证明', 'Comprovante salarial')}</Text>{slips.data?.items.map(slip => <Action key={slip.id} title={label(`申请 ${slip.period} 工资证明`, `Solicitar comprovante salarial de ${slip.period}`)} secondary disabled={busy} onPress={() => request('PAYROLL', slip.id)} />)}</View>}
    {canRead && <><RemoteStatus {...mine} reload={mine.reload} />{mine.data?.linked === false && <Text style={ui.subtitle}>{label('账号尚未绑定员工档案。', 'Sua conta ainda não está vinculada ao cadastro de colaborador.')}</Text>}{mine.data?.items.map(item => <View style={ui.card} key={item.id}><Text style={ui.label}>{label(item.type === 'PAYROLL' ? '工资证明' : '在职证明', item.type === 'PAYROLL' ? 'Comprovante salarial' : 'Comprovante de vínculo')} · {label(item.status === 'PENDING' ? '待审核' : item.status === 'ISSUED' ? '已出具' : item.status === 'REJECTED' ? '已拒绝' : item.status === 'CANCELLED' ? '已取消' : item.status, item.status === 'PENDING' ? 'Pendente' : item.status === 'ISSUED' ? 'Emitido' : item.status === 'REJECTED' ? 'Rejeitado' : item.status === 'CANCELLED' ? 'Cancelado' : item.status)}</Text><Text style={ui.subtitle}>{new Date(item.createdAt).toLocaleDateString(locale)}</Text>{item.issue?.snapshot.text && <Text style={ui.body}>{item.issue.snapshot.text}</Text>}{item.issue && <Action title={label('分享证明', 'Compartilhar comprovante')} secondary disabled={busy} onPress={() => download(item.issue!)} />}</View>)}</>}
  </ScrollView>;
}
