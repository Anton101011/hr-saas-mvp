'use client';
import { useState } from 'react';
import type { ApiPage, EmployeeSummary, CostCenter, EmployeeCostAllocationView, CostAllocationRecord } from '@northstar/contracts';
import { formData, useWorkspaceData, type WorkspaceApi } from '../workspace-api';
import { useLocale } from '../i18n/LocaleProvider';

type AllocationRow = { costCenterId: string; percentage: string };
type CostChange = { id: string; kind: string; resourceId: string; status: string; version: number; requestedById: string; reason: string; effectiveAt?: string | null; payload: { items: { costCenterId: string; basisPoints: number }[] } };
type TextLocale = 'pt-BR' | 'zh-CN' | string;
const localized = (locale: TextLocale, zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
const statuses: Record<string, readonly [zh: string, pt: string]> = { DRAFT: ['草稿', 'Rascunho'], PENDING: ['待审批', 'Em aprovação'], PUBLISHED: ['已批准发布', 'Aprovado e publicado'], APPROVED: ['已批准', 'Aprovado'], REJECTED: ['已驳回', 'Rejeitado'], WITHDRAWN: ['已撤回', 'Retirado'] };
const dateText = (value: string | null, locale: TextLocale) => value ? new Date(value).toLocaleString(locale) : localized(locale, '长期有效', 'sem data de término');
export function costAllocationItems(rows: AllocationRow[], locale: TextLocale = 'zh-CN') {
  const l = (zh: string, pt: string) => localized(locale, zh, pt);
  if (!rows.length || rows.length > 20) throw new Error(l('成本分配需配置 1 至 20 个中心。', 'O rateio precisa de 1 a 20 centros de custo.'));
  const seen = new Set<string>();
  const items = rows.map(row => {
    if (!row.costCenterId || seen.has(row.costCenterId)) throw new Error(l('请选择互不重复的成本中心。', 'Escolha centros de custo sem repetição.'));
    seen.add(row.costCenterId);
    if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(row.percentage)) throw new Error(l('比例最多保留两位小数。', 'O percentual aceita no máximo duas casas decimais.'));
    const [whole, fraction = ''] = row.percentage.split('.');
    const basisPoints = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    if (basisPoints < 1 || basisPoints > 10000) throw new Error(l('每项比例须大于 0%，且不超过 100%。', 'Cada percentual deve ser maior que 0% e no máximo 100%.'));
    return { costCenterId: row.costCenterId, basisPoints };
  });
  if (items.reduce((sum, item) => sum + item.basisPoints, 0) !== 10000) throw new Error(l('成本分配比例合计必须为 100%。', 'Os percentuais do rateio devem somar 100%.'));
  return items;
}
function PublishedAllocation({ allocation }: { allocation: CostAllocationRecord }) {
  const { locale } = useLocale(), l = (zh: string, pt: string) => localized(locale, zh, pt), date = (value: string | null) => dateText(value, locale);
  return <article className="budget-card">
    <h4>{l('配置版本', 'Versão')} {allocation.versionNo}{allocation.cancelledAt ? ` · ${l('已取消', 'cancelada')}` : new Date(allocation.validFrom) > new Date() ? ` · ${l('未来生效', 'vigência futura')}` : ''}</h4>
    <p>{date(allocation.validFrom)} {l('至', 'até')} {date(allocation.validTo)}</p>
    {allocation.items.map(item => <p key={item.costCenterId}>{item.code} · {item.name}{l('：', ': ')}{(item.basisPoints / 100).toFixed(2)}%</p>)}
  </article>;
}
export function CostAllocations({ api, userId, canReadEmployees, canManage, canApprove }: {
  api: WorkspaceApi; userId: string; canReadEmployees: boolean; canManage: boolean; canApprove: boolean;
}) {
  const { locale } = useLocale(), l = (zh: string, pt: string) => localized(locale, zh, pt), date = (value: string | null) => dateText(value, locale);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [employeeQuery, setEmployeeQuery] = useState('');
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [selected, setSelected] = useState('');
  const [asOfInput, setAsOfInput] = useState('');
  const [asOf, setAsOf] = useState('');
  const [rows, setRows] = useState<AllocationRow[]>([{ costCenterId: '', percentage: '100' }]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const employees = useWorkspaceData<ApiPage<EmployeeSummary>>(api, canReadEmployees ? `/employees?pageSize=50&q=${encodeURIComponent(employeeSearch)}` : null, revision);
  const centers = useWorkspaceData<CostCenter[]>(api, '/cost-centers', revision);
  const allocation = useWorkspaceData<EmployeeCostAllocationView>(api, selected ? `/organization/employees/${selected}/cost-allocations${asOf ? `?asOf=${encodeURIComponent(asOf)}` : ''}` : null, revision);
  const changes = useWorkspaceData<CostChange[]>(api, selected ? '/organization/changes' : null, revision);
  const act = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await work(); setRevision(value => value + 1); }
    catch (reason) { setError(reason instanceof Error ? reason.message : l('保存失败，请重试', 'Não foi possível salvar. Tente novamente')); }
    finally { setBusy(false); }
  };
  const selectEmployee = (employeeId: string) => {
    setSelected(employeeId);
    setRows([{ costCenterId: '', percentage: '100' }]);
    setError(''); setAsOf(''); setAsOfInput('');
  };
  const employeeChanges = changes.data?.filter(change => change.kind === 'COST_ALLOCATION' && change.resourceId === selected) ?? [];
  return <section className="panel" aria-label={l('员工成本分配管理', 'Gestão do rateio de custos dos colaboradores')}>
    <div className="panel-heading"><h2>{l('员工成本分配', 'Rateio de custos do colaborador')}</h2><button disabled={busy || allocation.loading} onClick={() => setRevision(value => value + 1)}>{l('刷新成本分配', 'Atualizar rateio')}</button></div>
    <p className="muted">{l('整组比例合计 100%，经另一位管理员审批后发布。历史名称使用发布时快照；未配置时不推导默认比例。本页不计算实际薪酬。', 'O conjunto soma 100% e é publicado após aprovação de outro administrador. Nomes históricos usam o retrato da publicação; sem configuração, nenhum percentual padrão é deduzido. Esta página não calcula salários.')}</p>
    {[error, employees.error, centers.error, allocation.error, changes.error].filter(Boolean).map((message, index) => <p role="alert" className="notice" key={index}>{message}</p>)}
    {canReadEmployees ? <>
      <form className="inline-form" onSubmit={event => { event.preventDefault(); selectEmployee(''); setEmployeeSearch(employeeQuery.trim()); }}>
        <label>{l('搜索成本分配员工', 'Buscar colaborador para rateio')}<input value={employeeQuery} onChange={event => setEmployeeQuery(event.target.value)} maxLength={120} /></label><button disabled={employees.loading}>{l('查询成本分配员工', 'Buscar colaboradores')}</button>
      </form>
      <label>{l('成本分配员工', 'Colaborador do rateio')}<select aria-label={l('成本分配员工', 'Colaborador do rateio')} value={selected} onChange={event => selectEmployee(event.target.value)}>
        <option value="">{l('请选择员工', 'Selecione o colaborador')}</option>{employees.data?.items.map(employee => <option value={employee.id} key={employee.id}>{employee.employeeNo} · {employee.fullName}</option>)}
      </select></label>
    </> : <p className="muted">{l('需要员工查看权限才能选择员工。', 'É preciso permissão para ver colaboradores para escolher um.')}</p>}
    {selected && <>
      <form className="inline-form" onSubmit={event => { event.preventDefault(); setAsOf(asOfInput ? new Date(asOfInput).toISOString() : ''); }}>
        <label>{l('成本分配查询时点', 'Data de consulta do rateio')}<input type="datetime-local" value={asOfInput} onChange={event => setAsOfInput(event.target.value)} /></label><button disabled={allocation.loading}>{l('查询成本分配时点', 'Consultar nesta data')}</button>
        <button type="button" onClick={() => { setAsOf(''); setAsOfInput(''); }}>{l('返回当前成本分配', 'Voltar ao rateio atual')}</button>
      </form>
      {allocation.loading && <p role="status">{l('正在读取成本分配…', 'Carregando rateio…')}</p>}
      {allocation.data && <>
        <h3>{asOf ? l('所选时点成本分配', 'Rateio na data escolhida') : l('当前成本分配', 'Rateio atual')}</h3><p className="muted">{l('查询时间：', 'Consultado em: ')}{date(allocation.data.asOf)} · {l('名称取发布时快照', 'nomes conforme a publicação')}</p>
        {allocation.data.state === 'UNCONFIGURED' || !allocation.data.allocation ? <p className="empty">{l('尚未配置成本分配。', 'Rateio ainda não configurado.')}</p> : <PublishedAllocation allocation={allocation.data.allocation} />}
        <details><summary>{l('已发布配置历史', 'Histórico de versões publicadas')}</summary>{allocation.data.history.map(item => <PublishedAllocation allocation={item} key={item.id} />)}{!allocation.data.history.length && <p className="empty">{l('暂无已发布配置。', 'Nenhuma versão publicada.')}</p>}</details>
      </>}
      {canManage && !asOf && <form className="form-grid" aria-label={l('成本分配草稿', 'Rascunho do rateio')} key={selected} onSubmit={event => {
        const data = formData(event);
        void act(async () => {
          const items = costAllocationItems(rows, locale);
          await api('/organization/changes', 'POST', { kind: 'COST_ALLOCATION', resourceId: selected, reason: data.reason, ...(data.effectiveAt ? { effectiveAt: new Date(String(data.effectiveAt)).toISOString() } : {}), payload: { items } });
        });
      }}>
        <h3>{l('起草完整成本分配', 'Rascunho do rateio completo')}</h3>
        {rows.map((row, index) => <div className="inline-form" key={index}>
          <label>{l('成本中心', 'Centro de custo')} {index + 1}<select aria-label={`${l('成本中心', 'Centro de custo')} ${index + 1}`} required value={row.costCenterId} onChange={event => setRows(values => values.map((value, i) => i === index ? { ...value, costCenterId: event.target.value } : value))}>
            <option value="">{l('请选择成本中心', 'Selecione o centro de custo')}</option>{centers.data?.filter(center => center.active !== false).map(center => <option value={center.id} key={center.id}>{center.code} · {center.name}</option>)}
          </select></label>
          <label>{l(`分配比例 ${index + 1}（%）`, `Percentual ${index + 1} (%)`)}<input type="number" required min="0.01" max="100" step="0.01" value={row.percentage} onChange={event => setRows(values => values.map((value, i) => i === index ? { ...value, percentage: event.target.value } : value))} /></label>
          <button type="button" disabled={busy || rows.length === 1} onClick={() => setRows(values => values.filter((_, i) => i !== index))}>{l('移除成本中心', 'Remover centro de custo')} {index + 1}</button>
        </div>)}
        <button type="button" disabled={busy || rows.length >= 20} onClick={() => setRows(values => [...values, { costCenterId: '', percentage: '' }])}>{l('添加分配成本中心', 'Adicionar centro de custo')}</button>
        <label>{l('成本分配生效时间', 'Vigência do rateio')}<input name="effectiveAt" type="datetime-local" /></label>
        <p className="muted">{l('时间留空则审批后立即生效。保存的是完整分配组，须选择每个中心并填写比例。', 'Sem data, vale logo após a aprovação. O conjunto inteiro é salvo: escolha cada centro e informe o percentual.')}</p>
        <label>{l('成本分配原因', 'Motivo do rateio')}<input name="reason" required minLength={3} maxLength={500} /></label>
        <button className="primary" disabled={busy || centers.loading}>{l('保存成本分配草稿', 'Salvar rascunho do rateio')}</button>
      </form>}
      {asOf && canManage && <p className="muted">{l('历史时点仅供查看，请返回当前成本分配后起草变更。', 'Datas passadas são só para consulta; volte ao rateio atual para criar uma alteração.')}</p>}
      <h3>{l('成本分配审批申请', 'Solicitações de rateio')}</h3>
      {employeeChanges.map(change => {
        const own = change.requestedById === userId;
        return <article className="budget-card" key={change.id}>
          <h4>{statuses[change.status]?.[locale === 'pt-BR' ? 1 : 0] ?? change.status} · {l('申请版本', 'versão da solicitação')} {change.version}</h4>
          <p>{l('原因：', 'Motivo: ')}{change.reason}</p><p>{l('生效：', 'Vigência: ')}{change.effectiveAt ? date(change.effectiveAt) : l('审批后立即生效', 'logo após a aprovação')}</p>
          {change.payload.items.map(item => <p key={item.costCenterId}>{centers.data?.find(center => center.id === item.costCenterId)?.name ?? item.costCenterId}{l('：', ': ')}{(item.basisPoints / 100).toFixed(2)}%</p>)}
          {own && canManage && change.status === 'DRAFT' && <button disabled={busy} onClick={() => void act(() => api(`/organization/changes/${change.id}/submit`, 'POST', { expectedVersion: change.version }))}>{l('提交成本分配审批', 'Enviar rateio para aprovação')}</button>}
          {own && canManage && ['DRAFT', 'PENDING'].includes(change.status) && <button disabled={busy} onClick={() => void act(() => api(`/organization/changes/${change.id}/withdraw`, 'POST', { expectedVersion: change.version }))}>{l('撤回成本分配', 'Retirar rateio')}</button>}
          {own && change.status === 'PENDING' && <p className="muted">{l('本人申请不能自审，请由另一位有权限的管理员审批。', 'Você não pode aprovar a própria solicitação; outro administrador autorizado deve aprovar.')}</p>}
          {!own && canApprove && change.status === 'PENDING' && <div className="inline-form">
            <label>{l('成本分配审批意见', 'Comentário da aprovação')}<input value={notes[change.id] ?? ''} onChange={event => setNotes(values => ({ ...values, [change.id]: event.target.value }))} maxLength={500} /></label>
            <button disabled={busy} onClick={() => void act(() => api(`/organization/changes/${change.id}/approve`, 'POST', { expectedVersion: change.version, ...(notes[change.id] ? { note: notes[change.id] } : {}) }))}>{l('批准成本分配', 'Aprovar rateio')}</button>
            <button disabled={busy} onClick={() => void act(() => api(`/organization/changes/${change.id}/reject`, 'POST', { expectedVersion: change.version, ...(notes[change.id] ? { note: notes[change.id] } : {}) }))}>{l('驳回成本分配', 'Rejeitar rateio')}</button>
          </div>}
        </article>;
      })}
      {!employeeChanges.length && <p className="empty">{l('暂无成本分配申请。', 'Nenhuma solicitação de rateio.')}</p>}
    </>}
  </section>;
}
