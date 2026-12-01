'use client';
import { useState } from 'react';
import type { WorkspaceApi } from './workspace-api';
import { useWorkspaceData } from './workspace-api';
import { useLocale } from './i18n/LocaleProvider';

type Issue = { id: string; type: string; issuedAt: string; templateVersion: number; snapshot: { text?: string } };
type Request = { id: string; type: 'EMPLOYMENT' | 'PAYROLL'; status: string; version: number; createdAt: string; sourcePayslipId: string | null; issue?: Issue | null; employee?: { employeeNo: string; fullName: string; status: string } };
type PayslipList = { items: { id: string; period: string; currency: string }[] };
export function Certificates({ api, canRead, canRequest, canManage }: { api: WorkspaceApi; canRead: boolean; canRequest: boolean; canManage: boolean }) {
  const { locale } = useLocale();
  const label = (zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
  const typeName = (type: string) => type === 'PAYROLL' ? label('工资证明', 'Comprovante salarial') : label('在职证明', 'Comprovante de vínculo empregatício');
  const statusName = (status: string) => ({ PENDING: label('待审核', 'Pendente'), ISSUED: label('已出具', 'Emitido'), REJECTED: label('已拒绝', 'Rejeitado'), CANCELLED: label('已取消', 'Cancelado') } as Record<string, string>)[status] ?? status;
  const [revision, setRevision] = useState(0), [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const [kind, setKind] = useState<'EMPLOYMENT' | 'PAYROLL'>('EMPLOYMENT'), [payslipId, setPayslipId] = useState('');
  const mine = useWorkspaceData<{ linked: boolean; items: Request[] }>(api, canRead ? '/certificate-requests/mine' : null, revision);
  const slips = useWorkspaceData<PayslipList>(api, kind === 'PAYROLL' && canRequest ? '/me/payslips?page=1&pageSize=100' : null, revision);
  const queue = useWorkspaceData<Request[]>(api, canManage ? '/certificate-requests' : null, revision);
  const act = async (work: () => Promise<unknown>, success: string) => {
    if (busy) return; setBusy(true); setError(''); setMessage('');
    try { await work(); setRevision(value => value + 1); setMessage(success); }
    catch (failure) { setError(failure instanceof Error ? failure.message : label('操作失败，请刷新后重试。', 'Falha na operação. Atualize e tente novamente.')); }
    finally { setBusy(false); }
  };
  const request = () => void act(() => api('/certificate-requests', 'POST', { type: kind, ...(kind === 'PAYROLL' ? { sourcePayslipId: payslipId } : {}) }), label('证明申请已提交。', 'Solicitação de comprovante enviada.'));
  const download = (issue: Issue) => void act(async () => {
    const data = await api<Issue>(`/me/certificates/${issue.id}/download`);
    const url = URL.createObjectURL(new Blob([data.snapshot.text ?? JSON.stringify(data.snapshot, null, 2)], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `certificado-${data.type.toLowerCase()}-${data.issuedAt.slice(0, 10)}.txt`; link.click(); URL.revokeObjectURL(url);
  }, label('证明文件已下载。', 'Arquivo de comprovante baixado.'));
  return <section className="panel" aria-label={label('证明申请工作区', 'Área de solicitações de comprovantes')}>
    <div className="panel-heading"><h2>{label('工资及在职证明', 'Comprovantes salariais e de vínculo')}</h2><button disabled={busy} onClick={() => setRevision(value => value + 1)}>{label('刷新', 'Atualizar')}</button></div>
    <p className="muted">{label('证明内容只取自已发布工资结果、员工档案和有效组织法定主体；缺少必要档案时 HR 无法出具。', 'Os comprovantes usam resultados salariais publicados, o cadastro do colaborador e a entidade legal vigente. O RH não pode emitir documentos sem os dados obrigatórios.')}</p>
    {error && <p role="alert" className="notice">{error}</p>}{message && <p role="status">{message}</p>}
    {canRequest && <section className="budget-card"><h3>{label('申请证明', 'Solicitar comprovante')}</h3>
      <label>{label('证明类型', 'Tipo de comprovante')}<select value={kind} disabled={busy} onChange={event => { setKind(event.target.value as typeof kind); setPayslipId(''); }}><option value="EMPLOYMENT">{typeName('EMPLOYMENT')}</option><option value="PAYROLL">{typeName('PAYROLL')}</option></select></label>
      {kind === 'PAYROLL' && <label>{label('已发布工资单', 'Demonstrativo publicado')}<select required value={payslipId} disabled={busy || slips.loading} onChange={event => setPayslipId(event.target.value)}><option value="">{label('选择期间', 'Selecione o período')}</option>{slips.data?.items.map(item => <option key={item.id} value={item.id}>{item.period} · {item.currency}</option>)}</select></label>}
      <button disabled={busy || (kind === 'PAYROLL' && !payslipId)} onClick={request}>{label('提交申请', 'Enviar solicitação')}</button>
    </section>}
    {canRead && <section><h3>{label('我的申请', 'Minhas solicitações')}</h3>{mine.error && <p role="alert">{mine.error}</p>}{mine.loading && <p role="status">{label('正在读取申请…', 'Carregando solicitações…')}</p>}
      {mine.data?.linked === false && <p>{label('账号尚未绑定员工档案。', 'Sua conta ainda não está vinculada ao cadastro de colaborador.')}</p>}{mine.data?.items.map(item => <article className="budget-card" key={item.id}><strong>{typeName(item.type)} · {statusName(item.status)}</strong><p>{label('提交于', 'Enviado em')} {new Date(item.createdAt).toLocaleString(locale)}</p>{item.issue && <><pre className="certificate-text">{item.issue.snapshot.text ?? label('证明快照已保存。', 'O comprovante foi salvo.')}</pre><button disabled={busy} onClick={() => download(item.issue!)}>{label('下载证明', 'Baixar comprovante')}</button></>}</article>)}{mine.data?.items.length === 0 && <p>{label('暂无证明申请。', 'Nenhuma solicitação de comprovante.')}</p>}
    </section>}
    {canManage && <section><h3>{label('HR 审核队列', 'Fila de análise do RH')}</h3>{queue.error && <p role="alert">{queue.error}</p>}{queue.loading && <p role="status">{label('正在读取审核队列…', 'Carregando fila de análise…')}</p>}
      {queue.data?.filter(item => item.status === 'PENDING').map(item => <ReviewRequest key={item.id} item={item} busy={busy} act={act} api={api} label={label} />)}{queue.data?.every(item => item.status !== 'PENDING') && <p>{label('暂无待审核申请。', 'Nenhuma solicitação pendente.')}</p>}
    </section>}
    {!canRequest && !canRead && !canManage && <p>{label('当前账号没有证明访问权限。', 'Esta conta não tem permissão para acessar comprovantes.')}</p>}
  </section>;
}

function ReviewRequest({ item, busy, act, api, label }: { item: Request; busy: boolean; act: (work: () => Promise<unknown>, success: string) => Promise<void>; api: WorkspaceApi; label: (zh: string, pt: string) => string }) {
  const [note, setNote] = useState('');
  const type = item.type === 'PAYROLL' ? label('工资证明', 'Comprovante salarial') : label('在职证明', 'Comprovante de vínculo empregatício');
  return <article className="budget-card"><strong>{item.employee?.employeeNo} · {item.employee?.fullName} · {type}</strong><p>{label('申请状态：待审核', 'Status da solicitação: pendente')}</p><label>{label('审核备注', 'Comentário da análise')}<textarea value={note} maxLength={1000} onChange={event => setNote(event.target.value)} /></label>
    <button disabled={busy} onClick={() => void act(() => api(`/certificate-requests/${item.id}/issue`, 'POST', { expectedVersion: item.version, note }), label('证明已出具。', 'Comprovante emitido.'))}>{label('核验并出具', 'Validar e emitir')}</button>
    <button disabled={busy} onClick={() => void act(() => api(`/certificate-requests/${item.id}/reject`, 'POST', { expectedVersion: item.version, note }), label('申请已拒绝。', 'Solicitação rejeitada.'))}>{label('拒绝申请', 'Rejeitar solicitação')}</button>
  </article>;
}
