'use client';
import { useState } from 'react';
import type { MyEmployeeProfileView as MyProfileView } from '@northstar/contracts';
import { useWorkspaceData, type WorkspaceApi } from './workspace-api';
import { useLocale } from './i18n/LocaleProvider';
const statuses: Record<string, readonly [string, string]> = { PRE_ONBOARDING: ['待入职', 'Admissão pendente'], ACTIVE: ['在职', 'Ativo'], SUSPENDED: ['停职', 'Suspenso'], PENDING_EXIT: ['待离职', 'Desligamento pendente'], SEPARATED: ['已离职', 'Desligado'], CANCELLED: ['已取消', 'Cancelado'] };
export function MyProfile({ api }: { api: WorkspaceApi }) {
  const { locale } = useLocale(), pt = locale === 'pt-BR', l = (zh: string, br: string) => pt ? br : zh;
  const [revision, setRevision] = useState(0), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const result = useWorkspaceData<MyProfileView>(api, '/me/profile', revision);
  const profile = result.data?.profile;
  return <section className="panel" aria-label={l('我的个人信息', 'Meus dados pessoais')}>
    <div className="panel-heading"><h3>{l('我的个人信息', 'Meus dados pessoais')}</h3><button disabled={result.loading || busy} onClick={() => { setError(''); setRevision(value => value + 1); }}>{l('刷新个人信息', 'Atualizar meus dados')}</button></div>
    {[error, result.error].filter(Boolean).map((text, index) => <p role="alert" className="notice" key={index}>{text}</p>)}{result.loading && <p role="status">{l('正在读取个人信息…', 'Carregando seus dados…')}</p>}
    {result.data && <><p className="muted">{l('查询时间：', 'Consultado em: ')}{new Date(result.data.asOf).toLocaleString(locale)}</p>{!result.data.linked || !profile ? <p className="empty">{l('账号尚未绑定员工档案。', 'Sua conta ainda não está vinculada a um cadastro de colaborador.')}</p> : <>
      <p>{profile.employeeNo} · {profile.fullName} · {statuses[profile.status]?.[pt ? 1 : 0] ?? profile.status}</p><p>{l('邮箱：', 'E-mail: ')}{profile.email ?? l('未提供', 'Não informado')} · {l('电话：', 'Telefone: ')}{profile.phone ?? l('未提供', 'Não informado')}</p>
      <p>{l('入职日期：', 'Data de admissão: ')}{profile.hireDate ?? l('未设置', 'Não definida')}</p><p>{l('当前组织：', 'Unidade atual: ')}{profile.organization?.name ?? l('无有效组织定义', 'Sem unidade vigente')} · {l('当前岗位：', 'Cargo atual: ')}{profile.position?.title ?? l('无有效岗位定义', 'Sem cargo vigente')} · {l('职级：', 'Nível: ')}{profile.position?.grade?.name ?? l('未设置', 'Não definido')}</p>
      <button disabled={busy} onClick={async () => {
        if (busy) return; setBusy(true); setError('');
        try {
          const data = await api<MyProfileView>('/me/profile/download');
          if (!data.linked || !data.profile) throw Error(l('当前账号尚未绑定可下载的员工档案。', 'Sua conta não tem um cadastro de colaborador para baixar.'));
          const p = data.profile;
          const exportPayload = { linked: data.linked, asOf: data.asOf, profile: { id: p.id, employeeNo: p.employeeNo, fullName: p.fullName, email: p.email, phone: p.phone, hireDate: p.hireDate, status: p.status, profileVersion: p.profileVersion, organization: p.organization ? { id: p.organization.id, code: p.organization.code, name: p.organization.name, type: p.organization.type } : null, position: p.position ? { id: p.position.id, code: p.position.code, title: p.position.title, grade: p.position.grade ? { id: p.position.grade.id, code: p.position.grade.code, name: p.position.grade.name } : null } : null } };
          const url = URL.createObjectURL(new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json;charset=utf-8' }));
          const anchor = window.document.createElement('a'); anchor.href = url; anchor.download = 'my-profile.json'; window.document.body.append(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
        } catch (failure) { setError(failure instanceof Error ? failure.message : l('下载失败，请重试', 'Não foi possível baixar. Tente novamente')); }
        finally { setBusy(false); }
      }}>{l('下载本人信息 JSON', 'Baixar meus dados (JSON)')}</button>
    </>}</>}
  </section>;
}
