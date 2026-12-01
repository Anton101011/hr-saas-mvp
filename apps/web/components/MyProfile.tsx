'use client';
import { useState } from 'react';
import type { MyEmployeeProfileView as MyProfileView } from '@northstar/contracts';
import { useWorkspaceData, type WorkspaceApi } from './workspace-api';
const statuses: Record<string, string> = { PRE_ONBOARDING: '待入职', ACTIVE: '在职', SUSPENDED: '停职', PENDING_EXIT: '待离职', SEPARATED: '已离职', CANCELLED: '已取消' };
export function MyProfile({ api }: { api: WorkspaceApi }) {
  const [revision, setRevision] = useState(0), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const result = useWorkspaceData<MyProfileView>(api, '/me/profile', revision);
  const profile = result.data?.profile;
  return <section className="panel" aria-label="我的个人信息">
    <div className="panel-heading"><h3>我的个人信息</h3><button disabled={result.loading || busy} onClick={() => { setError(''); setRevision(value => value + 1); }}>刷新个人信息</button></div>
    {[error, result.error].filter(Boolean).map((text, index) => <p role="alert" className="notice" key={index}>{text}</p>)}{result.loading && <p role="status">正在读取个人信息…</p>}
    {result.data && <><p className="muted">查询时间：{new Date(result.data.asOf).toLocaleString('zh-CN')}</p>{!result.data.linked || !profile ? <p className="empty">账号尚未绑定员工档案。</p> : <>
      <p>{profile.employeeNo} · {profile.fullName} · {statuses[profile.status] ?? profile.status}</p><p>邮箱：{profile.email ?? '未提供'} · 电话：{profile.phone ?? '未提供'}</p>
      <p>入职日期：{profile.hireDate ?? '未设置'}</p><p>当前组织：{profile.organization?.name ?? '无有效组织定义'} · 当前岗位：{profile.position?.title ?? '无有效岗位定义'} · 职级：{profile.position?.grade?.name ?? '未设置'}</p>
      <button disabled={busy} onClick={async () => {
        if (busy) return; setBusy(true); setError('');
        try {
          const data = await api<MyProfileView>('/me/profile/download');
          if (!data.linked || !data.profile) throw Error('当前账号尚未绑定可下载的员工档案。');
          const p = data.profile;
          const exportPayload = { linked: data.linked, asOf: data.asOf, profile: { id: p.id, employeeNo: p.employeeNo, fullName: p.fullName, email: p.email, phone: p.phone, hireDate: p.hireDate, status: p.status, profileVersion: p.profileVersion, organization: p.organization ? { id: p.organization.id, code: p.organization.code, name: p.organization.name, type: p.organization.type } : null, position: p.position ? { id: p.position.id, code: p.position.code, title: p.position.title, grade: p.position.grade ? { id: p.position.grade.id, code: p.position.grade.code, name: p.position.grade.name } : null } : null } };
          const url = URL.createObjectURL(new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json;charset=utf-8' }));
          const anchor = window.document.createElement('a'); anchor.href = url; anchor.download = 'my-profile.json'; window.document.body.append(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
        } catch (failure) { setError(failure instanceof Error ? failure.message : '下载失败，请重试'); }
        finally { setBusy(false); }
      }}>下载本人信息 JSON</button>
    </>}</>}
  </section>;
}
