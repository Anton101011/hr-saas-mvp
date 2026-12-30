'use client';
import { useState } from 'react';
import type { EmployeeAccount as Account, EmployeeAccountView, AccountCredentialResult, AccountLinkResult } from '@northstar/contracts';
import { formData, useWorkspaceData, type WorkspaceApi } from './workspace-api';
import { useLocale } from './i18n/LocaleProvider';
export function AccountAdminPanel({ api, employeeId }: { api: WorkspaceApi; employeeId: string }) {
  const { locale } = useLocale();
  const label = (zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
  const [revision, setRevision] = useState(0), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [search, setSearch] = useState(''), [selectedId, setSelectedId] = useState('');
  const [temporaryPassword, setTemporaryPassword] = useState(''), [message, setMessage] = useState('');
  const current = useWorkspaceData<EmployeeAccountView>(api, `/employees/${employeeId}/account`, revision);
  const eligible = useWorkspaceData<Account[]>(api, current.data?.linked === false && search ? `/employee-accounts/eligible?employeeId=${encodeURIComponent(employeeId)}&search=${encodeURIComponent(search)}` : null, revision);
  const selected = eligible.data?.find(account => account.id === selectedId);
  const act = async (work: () => Promise<Partial<AccountCredentialResult>>) => {
    if (busy) return;
    setBusy(true); setError(''); setMessage(''); setTemporaryPassword('');
    try { const result = await work(); setTemporaryPassword(result.temporaryPassword ?? ''); setRevision(value => value + 1); setSelectedId(''); setMessage(label('账号操作已保存；既有会话可能需要重新登录。', 'A alteração da conta foi salva; sessões existentes podem exigir novo login.')); }
    catch (failure) { setError(failure instanceof Error ? failure.message : label('账号操作失败，请刷新后重试', 'Falha na operação da conta. Atualize e tente novamente.')); }
    finally { setBusy(false); }
  };
  return <section className="budget-card" aria-label={label('员工账号维护', 'Conta do colaborador')} style={{ padding: 0, border: 0, minWidth: 0 }}>
    <div className="panel-heading"><h3>{label('员工账号维护', 'Conta do colaborador')}</h3><button disabled={busy || current.loading} onClick={() => { setError(''); setTemporaryPassword(''); setRevision(value => value + 1); }}>{label('刷新账号资料', 'Atualizar conta')}</button></div>
    <p className="muted">{label('开通不自动分配直接角色。临时密码仅本次返回，请安全交付；复制或确认交付后会从此处清除。', 'A criação da conta não concede funções diretamente. A senha temporária é exibida uma única vez; entregue-a com segurança e depois copie ou confirme a entrega para removê-la desta tela.')}</p>
    {[error, current.error, eligible.error].filter(Boolean).map((text, index) => <p className="notice" role="alert" key={index}>{text}</p>)}
    {message && <p role="status">{message}</p>}{current.loading && <p role="status">{label('正在读取账号资料…', 'Carregando dados da conta…')}</p>}
    {temporaryPassword && <div className="notice" aria-label={label('一次性临时密码', 'Senha temporária de uso único')} style={{ overflowWrap: 'anywhere' }}><p>{label('临时密码：', 'Senha temporária:')}<code>{temporaryPassword}</code></p><div className="chart-toolbar">
      <button disabled={busy} onClick={async () => { try { await navigator.clipboard.writeText(temporaryPassword); setTemporaryPassword(''); setMessage(label('临时密码已复制，此处已清除。', 'Senha temporária copiada e removida desta tela.')); } catch { setError(label('复制失败，请安全记录后确认清除。', 'Não foi possível copiar. Registre a senha com segurança e confirme a remoção.')); } }}>{label('复制临时密码并清除', 'Copiar e remover senha temporária')}</button>
      <button type="button" onClick={() => setTemporaryPassword('')}>{label('已交付，清除临时密码', 'Senha entregue; remover da tela')}</button>
    </div></div>}
    {current.data?.linked === false && <>
      <p>{label('尚未关联登录账号。', 'Nenhuma conta de login vinculada.')}</p>
      <form className="inline-form" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)' }} aria-label={locale === 'pt-BR' ? 'Criar conta do colaborador' : '开通员工账号'} onSubmit={event => {
        const data = formData(event); void act(() => api<AccountCredentialResult>(`/employees/${employeeId}/account`, 'POST', { email: String(data.email ?? '').trim().toLowerCase() }));
      }}><label>{label('新账号登录邮箱', 'E-mail de login da nova conta')}<input name="email" type="email" required maxLength={254} disabled={busy} autoComplete="off" /></label><button className="primary" disabled={busy}>{label('开通本地账号', 'Criar conta local')}</button></form>
      <form className="inline-form" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)' }} aria-label={locale === 'pt-BR' ? 'Buscar conta para vincular' : '查找可绑定账号'} onSubmit={event => { const data = formData(event); setSelectedId(''); setSearch(String(data.search ?? '').trim()); setError(''); }}>
        <label>{label('查找既有未绑定账号', 'Buscar conta existente sem vínculo')}<input name="search" maxLength={100} disabled={busy} /></label><button disabled={busy || eligible.loading}>{label('查询可绑定账号', 'Buscar contas disponíveis')}</button>
      </form>
      {eligible.loading && <p role="status">{label('正在查找可绑定账号…', 'Buscando contas disponíveis…')}</p>}{search && eligible.data?.length === 0 && <p className="empty">{label('没有可绑定的匹配账号。', 'Nenhuma conta correspondente disponível.')}</p>}
      <label>{label('可绑定账号', 'Conta disponível')}<select aria-label={label('可绑定账号', 'Conta disponível')} value={selectedId} disabled={busy || eligible.loading} onChange={event => setSelectedId(event.target.value)}><option value="">{label('请选择既有账号', 'Selecione uma conta existente')}</option>{eligible.data?.map(account => <option value={account.id} key={account.id}>{account.displayName} · {account.email}</option>)}</select></label>
      <button disabled={busy || eligible.loading || !selected} onClick={() => { if (selected) void act(() => api<AccountLinkResult>(`/employees/${employeeId}/account/link`, 'POST', { userId: selected.id, expectedSessionVersion: selected.sessionVersion })); }}>{label('绑定既有账号', 'Vincular conta existente')}</button>
    </>}
    {current.data?.account && <>
      <p>{current.data.account.displayName} · {current.data.account.email}</p><p>{label('状态：', 'Status: ')}{current.data.account.status === 'ACTIVE' ? label('在用', 'Ativa') : current.data.account.status === 'DISABLED' ? label('已停用', 'Desativada') : current.data.account.status} · {label('会话版本', 'Versão da sessão')} {current.data.account.sessionVersion} · {current.data.account.mustChangePassword ? label('下次登录必须改密', 'Troca de senha obrigatória no próximo login') : label('密码已设置', 'Senha configurada')}</p>
      <p className="muted">{label('已关联账号不能在此替换或解绑。重置密码不会恢复已停用账号。', 'Uma conta vinculada não pode ser substituída nem desvinculada aqui. Redefinir a senha não reativa uma conta desativada.')}</p>
      <form className="inline-form" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)' }} aria-label={locale === 'pt-BR' ? 'Redefinir senha do colaborador' : '重置员工密码'} onSubmit={event => {
        const data = formData(event); void act(async () => {
          const reason = String(data.reason ?? '').trim(); if (!reason || reason.length > 500) throw Error(label('重置原因需填写 1 至 500 个字符。', 'Informe o motivo da redefinição (de 1 a 500 caracteres).'));
          return api<AccountCredentialResult>(`/employees/${employeeId}/account/reset-password`, 'POST', { expectedSessionVersion: current.data!.account!.sessionVersion, reason });
        });
      }}><label>{label('重置密码原因', 'Motivo da redefinição')}<input name="reason" required maxLength={500} disabled={busy} /></label><button disabled={busy}>{label('重置为临时密码', 'Redefinir para senha temporária')}</button></form>
    </>}
  </section>;
}
