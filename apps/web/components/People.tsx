'use client';
import { useState } from 'react';
import type { ApiPage, EmployeeSummary, EmployeeDetail as Detail, EmployeeFormMetadata as Metadata, EmployeeFormOptions as Options } from '@northstar/contracts';
import { formData, useWorkspaceData, type WorkspaceApi } from './workspace-api';
import { AccountAdminPanel } from './AccountAdminPanel';
import { EmployeeChangeRequests } from './EmployeeChangeRequests';
import { useLocale } from './i18n/LocaleProvider';

const localized = (locale: 'pt-BR' | 'zh-CN', zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
const employeeStatus = (locale: 'pt-BR' | 'zh-CN', status: string) => ({ PRE_ONBOARDING: localized(locale, '待入职', 'Pré-admissão'), ACTIVE: localized(locale, '在职', 'Ativo'), SUSPENDED: localized(locale, '停职', 'Suspenso'), PENDING_EXIT: localized(locale, '待离职', 'Desligamento pendente'), SEPARATED: localized(locale, '已离职', 'Desligado'), CANCELLED: localized(locale, '已取消', 'Cancelado') } as Record<string, string>)[status] ?? status;
export function employeeProfilePatch(detail: Detail, values: Record<string, unknown>, locale: 'pt-BR' | 'zh-CN' = 'zh-CN') {
  if (!detail.canEditProfile) throw Error(localized(locale, '当前资料不允许修改。', 'Este cadastro não pode ser editado.'));
  const reason = String(values.reason ?? '').trim(); if (!reason || reason.length > 500) throw Error(localized(locale, '修改原因需填写 1 至 500 个字符。', 'Informe o motivo da alteração (de 1 a 500 caracteres).'));
  const body: Record<string, unknown> = { expectedVersion: detail.profileVersion, reason };
  const enteredName = String(values.fullName ?? detail.fullName);
  if (enteredName !== detail.fullName) {
    const fullName = enteredName.trim();
    if (!fullName || fullName.length > 160) throw Error(localized(locale, '姓名需填写 1 至 160 个字符。', 'O nome deve ter de 1 a 160 caracteres.'));
    if (fullName !== detail.fullName) body.fullName = fullName;
  }
  for (const field of ['email', 'phone'] as const) {
    if (detail.fieldAccess[field].readMode !== 'FULL' || !detail.fieldAccess[field].editable) continue;
    const clear = values[field === 'email' ? 'clearEmail' : 'clearPhone'] === 'on';
    if (clear) { body[field] = null; continue; }
    if (values[field] === undefined) continue;
    const entered = String(values[field]), original = detail[field] ?? '';
    if (entered === original) continue;
    const value = entered.trim();
    if (value === original) continue;
    if (!value) throw Error(localized(locale, '如需清空联系方式，请明确勾选清空操作。', 'Para remover um contato, marque explicitamente a opção de limpeza.'));
    body[field] = value;
  }
  if (Object.keys(body).length === 2) throw Error(localized(locale, '尚未修改任何可编辑字段。', 'Nenhum campo editável foi alterado.'));
  return body;
}
export function People({ api, permissionCodes }: { api: WorkspaceApi; permissionCodes: string[] }) {
  const { locale } = useLocale();
  const label = (zh: string, pt: string) => localized(locale, zh, pt);
  const [query, setQuery] = useState(''), [search, setSearch] = useState(''), [status, setStatus] = useState(''), [page, setPage] = useState(1);
  const [hireRange, setHireRange] = useState({ from: '', to: '' });
  const [appliedHireRange, applyHireRange] = useState({ from: '', to: '' });
  const [selectedId, setSelectedId] = useState(''), [revision, setRevision] = useState(0), [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const [hireDate, setHireDate] = useState(''), [orgId, setOrgId] = useState(''), [positionId, setPositionId] = useState('');
  const can = (permission: string) => permissionCodes.includes(permission);
  const employees = useWorkspaceData<ApiPage<EmployeeSummary>>(api, can('employees.read') ? `/employees?page=${page}&pageSize=20&q=${encodeURIComponent(search)}${status ? `&status=${status}` : ''}${appliedHireRange.from ? `&hireFrom=${encodeURIComponent(appliedHireRange.from)}` : ''}${appliedHireRange.to ? `&hireTo=${encodeURIComponent(appliedHireRange.to)}` : ''}` : null, revision);
  const detail = useWorkspaceData<Detail>(api, can('employees.read') && selectedId ? `/employees/${selectedId}` : null, revision);
  const metadata = useWorkspaceData<Metadata>(api, can('employees.create') ? '/employees/form-metadata' : null, revision);
  const planned = hireDate ? new Date(`${hireDate}T00:00:00Z`) : null;
  const asOf = planned && Number.isFinite(planned.getTime()) && planned > new Date() ? planned.toISOString() : '';
  const options = useWorkspaceData<Options>(api, metadata.data?.canCreate ? `/employees/form-options${asOf ? `?asOf=${encodeURIComponent(asOf)}` : ''}` : null, revision);
  const current = detail.data?.id === selectedId ? detail.data : null;
  const openProfileDialog = (dialog: HTMLDialogElement | null) => {
    if (dialog && !dialog.open) dialog.showModal();
  };

  const act = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try { await work(); setRevision(value => value + 1); setMessage(label('已保存，员工资料已刷新。', 'Salvo. O cadastro do colaborador foi atualizado.')); }
    catch (failure) { setError(failure instanceof Error ? failure.message : label('操作失败，请刷新后重试', 'Falha na operação. Atualize e tente novamente.')); }
    finally { setBusy(false); }
  };
  return <section className="panel" aria-label={label('员工档案管理', 'Cadastro de colaboradores')}>
    <div className="panel-heading"><h2>{label('员工档案', 'Colaboradores')}</h2><button disabled={busy || employees.loading || detail.loading} onClick={() => { setError(''); setRevision(value => value + 1); }}>{label('刷新员工档案', 'Atualizar colaboradores')}</button></div>
    <p className="muted">{label('工号保持不变，组织任职和状态通过相应生命周期操作维护。联系方式遵循逐字段授权。', 'O número do colaborador é permanente. Cargo, organização e status são alterados pelo fluxo de ciclo de vida; cada contato segue sua própria permissão de campo.')}</p>
    {[error, employees.error, detail.error, metadata.error, options.error].filter(Boolean).map((text, index) => <p role="alert" className="notice" key={index}>{text}</p>)}{message && <p role="status">{message}</p>}
    {can('employees.read') ? <>
      <form className="inline-form" aria-label={label('员工档案搜索', 'Buscar colaboradores')} onSubmit={event => { event.preventDefault(); setSearch(query.trim()); applyHireRange(hireRange); setPage(1); setSelectedId(''); }}>
        <label>{label('搜索姓名或工号', 'Buscar por nome ou matrícula')}<input value={query} onChange={event => setQuery(event.target.value)} maxLength={100} /></label>
        <label>{label('员工状态', 'Status do colaborador')}<select aria-label={label('员工状态', 'Status do colaborador')} value={status} onChange={event => { setStatus(event.target.value); setPage(1); setSelectedId(''); }}><option value="">{label('全部状态', 'Todos os status')}</option>{['PRE_ONBOARDING', 'ACTIVE', 'SUSPENDED', 'PENDING_EXIT', 'SEPARATED', 'CANCELLED'].map(key => <option key={key} value={key}>{employeeStatus(locale, key)}</option>)}</select></label>
        <details><summary>{label('高级筛选', 'Filtros avançados')}</summary>
          <label>{label('入职日期从', 'Admissão a partir de')}<input type="date" value={hireRange.from} max={hireRange.to || undefined} onChange={event => setHireRange({ ...hireRange, from: event.target.value })} /></label>
          <label>{label('入职日期至', 'Admissão até')}<input type="date" value={hireRange.to} min={hireRange.from || undefined} onChange={event => setHireRange({ ...hireRange, to: event.target.value })} /></label>
        </details>
        <button disabled={busy}>{label('查询员工档案', 'Buscar')}</button>
        <button type="button" onClick={() => { setQuery(''); setSearch(''); setStatus(''); setHireRange({ from: '', to: '' }); applyHireRange({ from: '', to: '' }); setPage(1); setSelectedId(''); }}>{label('清空筛选', 'Limpar filtros')}</button>
      </form>
      {employees.loading && <p role="status">{label('正在读取员工…', 'Carregando colaboradores…')}</p>}
      {!!employees.data?.items.length && <div style={{ overflowX: 'auto' }}>
        <table>
          <caption>{label('员工档案列表', 'Lista de colaboradores')}</caption>
          <thead><tr>{[label('工号与姓名', 'Matrícula e nome'), label('状态', 'Status'), label('组织', 'Unidade'), label('岗位', 'Cargo'), label('操作', 'Ações')].map(title => <th key={title} scope="col">{title}</th>)}</tr></thead>
          <tbody>{employees.data.items.map(item => <tr key={item.id}>
            <th scope="row">{item.employeeNo} · {item.fullName}</th>
            <td>{employeeStatus(locale, item.status)}</td>
            <td>{item.orgUnit?.name ?? '—'}</td>
            <td>{item.position?.title ?? '—'}</td>
            <td><button type="button" aria-expanded={selectedId === item.id} disabled={busy} onClick={() => { setSelectedId(selectedId === item.id ? '' : item.id); setError(''); }}>{selectedId === item.id ? label('收起员工档案', 'Fechar cadastro') : label('查看员工档案', 'Ver cadastro')}</button></td>
          </tr>)}</tbody>
        </table>
      </div>}
      {employees.data?.items.length === 0 && <p className="empty">{label('暂无匹配员工。', 'Nenhum colaborador encontrado.')}</p>}
      <nav className="chart-toolbar" aria-label={label('员工分页', 'Paginação de colaboradores')}><button disabled={busy || employees.loading || page <= 1} onClick={() => { setPage(value => value - 1); setSelectedId(''); }}>{label('上一页', 'Anterior')}</button><span>{label(`第 ${page} 页 · 共 ${employees.data?.total ?? 0} 人`, `Página ${page} · ${employees.data?.total ?? 0} colaborador(es)`)}</span><button disabled={busy || employees.loading || !employees.data || page * 20 >= employees.data.total} onClick={() => { setPage(value => value + 1); setSelectedId(''); }}>{label('下一页', 'Próxima')}</button></nav>
    </> : <p className="muted">{label('当前账号未开通员工档案查看权限。', 'Esta conta não tem permissão para consultar cadastros de colaboradores.')}</p>}
    {selectedId && <dialog ref={openProfileDialog} aria-labelledby="employee-profile-title"
      onClose={() => setSelectedId('')} onCancel={event => { if (busy) event.preventDefault(); }}
      style={{ width: 'min(760px, calc(100% - 32px))', maxHeight: 'calc(100dvh - 32px)', overflow: 'auto', overflowWrap: 'anywhere' }}>
      <header className="panel-heading">
        <h2 id="employee-profile-title">{label('员工档案详情', 'Detalhes do cadastro')}</h2>
        <button type="button" autoFocus disabled={busy} onClick={event => event.currentTarget.closest('dialog')?.close()}>{label('关闭档案', 'Fechar detalhes')}</button>
      </header>
      {detail.error && <p role="alert">{detail.error}</p>}
      {error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}
      {!current && !detail.error && <p role="status">{label('正在读取档案详情…', 'Carregando detalhes do cadastro…')}</p>}
      {current && <>
      <h3>{current.employeeNo} · {current.fullName}</h3><p>{employeeStatus(locale, current.status)} · {label('入职日期', 'Data de admissão')} {current.hireDate?.slice(0, 10) ?? label('未设置', 'Não definida')} · {label('资料版本', 'Versão do cadastro')} {current.profileVersion}</p><p>{current.orgUnit?.name ?? label('当前组织定义不可用', 'Definição atual da organização indisponível')} · {current.position?.title ?? label('当前岗位定义不可用', 'Definição atual do cargo indisponível')}</p>
      <p>{label('直线上级', 'Gestor direto')} · {current.supervisor?.displayName ?? label('未指定', 'Não definido')}</p>
      {(['email', 'phone'] as const).map(field => <p key={field}>{field === 'email' ? label('邮箱', 'E-mail') : label('电话', 'Telefone')}：{current.fieldAccess[field].readMode === 'HIDDEN' ? label('不可查看', 'Sem permissão de consulta') : current.fieldAccess[field].readMode === 'MASKED' ? field === 'email' ? label('***@***（脱敏，只读）', '***@*** (mascarado, somente leitura)') : label('***（脱敏，只读）', '*** (mascarado, somente leitura)') : current[field] ?? label('未提供', 'Não informado')}</p>)}
      {current.canEditProfile && <form className="form-grid" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }} aria-label={label('修改员工资料', 'Editar cadastro')} key={`${current.id}:${current.profileVersion}`} onSubmit={event => { const values = formData(event); void act(() => api(`/employees/${current.id}/profile`, 'PATCH', employeeProfilePatch(current, values, locale))); }}>
        <label>{label('员工姓名', 'Nome do colaborador')}<input name="fullName" defaultValue={current.fullName} required maxLength={160} disabled={busy} /></label>
        {(['email', 'phone'] as const).filter(field => current.fieldAccess[field].readMode === 'FULL' && current.fieldAccess[field].editable).map(field => <div key={field}><label>{field === 'email' ? label('员工邮箱', 'E-mail do colaborador') : label('员工电话', 'Telefone do colaborador')}<input name={field} type={field === 'email' ? 'email' : 'text'} defaultValue={current[field] ?? ''} disabled={busy} {...(field === 'email' ? { maxLength: 254 } : {})} /></label><label><input name={field === 'email' ? 'clearEmail' : 'clearPhone'} type="checkbox" disabled={busy} />{label('明确清空', 'Remover')} {field === 'email' ? label('邮箱', 'e-mail') : label('电话', 'telefone')}</label></div>)}
        <label>{label('资料修改原因', 'Motivo da alteração')}<textarea name="reason" required maxLength={500} rows={3} disabled={busy} style={{ width: '100%', minWidth: 0 }} /></label><button className="primary" disabled={busy}>{label('保存资料修改', 'Salvar alterações')}</button>
      </form>}
      {current.canConfirmArrival && current.status === 'PRE_ONBOARDING' && <button disabled={busy} onClick={() => act(() => api(`/employees/${current.id}/confirm-arrival`, 'POST'))}>{label('确认到岗', 'Confirmar admissão')}</button>}
      {current.canManageAccount && <AccountAdminPanel api={api} employeeId={current.id} key={current.id} />}
      </>}
    </dialog>}
    {metadata.data?.canCreate && <details><summary>{label('新增待入职档案', 'Criar cadastro em pré-admissão')}</summary><form className="form-grid" aria-label={label('新增员工档案', 'Novo cadastro de colaborador')} onSubmit={event => {
      const values = formData(event), form = event.currentTarget;
      void act(async () => {
        if (!options.data?.positions.some(position => position.id === positionId && position.orgUnitId === orgId) || !options.data.orgUnits.some(unit => unit.id === orgId)) throw Error(label('请重新选择有效组织与岗位。', 'Selecione novamente uma organização e um cargo válidos.'));
        const body: Record<string, unknown> = { employeeNo: String(values.employeeNo ?? '').trim(), fullName: String(values.fullName ?? '').trim(), orgUnitId: orgId, positionId, workloadFte: Number(values.workloadFte), hcUnits: Number(values.hcUnits), ...(hireDate ? { hireDate } : {}) };
        if (!body.employeeNo || String(body.employeeNo).length > 40 || !body.fullName || String(body.fullName).length > 160) throw Error(label('请填写有效工号（最多 40 字符）和姓名（最多 160 字符）。', 'Informe uma matrícula válida (até 40 caracteres) e um nome (até 160 caracteres).'));
        const fte = Number(body.workloadFte);
        if (!Number.isFinite(fte) || fte < 0.001 || fte > 1 || Math.abs(fte * 1000 - Math.round(fte * 1000)) > 0.000001 || ![0, 1].includes(Number(body.hcUnits))) throw Error(label('工作量须为 0.001 至 1 FTE（最多三位小数），占编须为 0 或 1 HC。', 'A carga deve ser de 0,001 a 1 FTE (até três casas decimais); o quadro deve ser 0 ou 1 HC.'));
        for (const field of ['email', 'phone'] as const) if (metadata.data!.fields[field].editable && String(values[field] ?? '').trim()) body[field] = String(values[field]).trim();
        const saved = await api<{ id: string }>('/employees', 'POST', body); form?.reset(); setHireDate(''); setOrgId(''); setPositionId(''); if (can('employees.read')) setSelectedId(saved.id);
      });
    }}>
      <label>{label('新员工工号', 'Matrícula')}<input name="employeeNo" required maxLength={40} disabled={busy} /></label><label>{label('新员工姓名', 'Nome do colaborador')}<input name="fullName" required maxLength={160} disabled={busy} /></label>
      <label>{label('计划入职日期', 'Data prevista de admissão')}<input type="date" value={hireDate} disabled={busy} onChange={event => { setHireDate(event.target.value); setOrgId(''); setPositionId(''); }} /></label>
      <label>{label('入职组织', 'Organização de admissão')}<select aria-label={label('入职组织', 'Organização de admissão')} value={orgId} required disabled={busy || options.loading} onChange={event => { setOrgId(event.target.value); setPositionId(''); }}><option value="">{label('请选择组织', 'Selecione uma organização')}</option>{options.data?.orgUnits.map(unit => <option value={unit.id} key={unit.id}>{unit.code} · {unit.name}</option>)}</select></label>
      <label>{label('入职岗位', 'Cargo de admissão')}<select aria-label={label('入职岗位', 'Cargo de admissão')} value={positionId} required disabled={busy || options.loading || !orgId} onChange={event => setPositionId(event.target.value)}><option value="">{label('请选择岗位', 'Selecione um cargo')}</option>{options.data?.positions.filter(position => position.orgUnitId === orgId).map(position => <option value={position.id} key={position.id}>{position.code} · {position.title}</option>)}</select></label>
      {metadata.data.fields.email.editable && <label>{label('新员工邮箱', 'E-mail do colaborador')}<input name="email" type="email" maxLength={254} disabled={busy} /></label>}{metadata.data.fields.phone.editable && <label>{label('新员工电话', 'Telefone do colaborador')}<input name="phone" disabled={busy} /></label>}
      <label>{label('入职工作量 FTE', 'Carga de trabalho FTE')}<input name="workloadFte" type="number" min="0.001" max="1" step="0.001" defaultValue="1" required disabled={busy} /></label><label>{label('入职占编 HC', 'Unidades do quadro (HC)')}<select name="hcUnits" aria-label={label('入职占编 HC', 'Unidades do quadro (HC)')} defaultValue="1" disabled={busy}><option value="1">1 HC</option><option value="0">0 HC</option></select></label>
      <p className="muted">{label('保存后为待入职状态并预留岗位容量；到岗需另外确认。', 'O cadastro ficará em pré-admissão e reservará capacidade do cargo; a admissão deve ser confirmada separadamente.')}</p><button className="primary" disabled={busy || options.loading}>{label('保存待入职档案', 'Salvar cadastro em pré-admissão')}</button>
    </form></details>}
    <EmployeeChangeRequests api={api} mutate={act} busy={busy} can={can} refreshKey={revision} />
  </section>;
}
