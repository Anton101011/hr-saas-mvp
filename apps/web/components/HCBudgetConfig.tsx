'use client';
import { useState } from 'react';
import type { OrgUnit, Position } from '@northstar/contracts';
import { formData, useWorkspaceData, WorkspaceApi, WorkspaceMutation } from './workspace-api';
import { useLocale } from './i18n/LocaleProvider';
export function HCBudgetConfig({ api, mutate, units, busy }: { api: WorkspaceApi; mutate: WorkspaceMutation; units: OrgUnit[]; busy: boolean }) {
  const { locale } = useLocale(); const l = (zh:string,pt:string) => locale === 'pt-BR' ? pt : zh;
  const positions = useWorkspaceData<Position[]>(api, '/positions');
  const [id, setId] = useState(''); const position = positions.data?.find(p => p.id === id);
  const currentYear = new Date().getFullYear();
  return <details className="panel"><summary>{l('配置核定年度预算（管理员）','Configurar orçamento anual aprovado (administrador)')}</summary><p className="muted">{l('额度不能超过职位编制，也不能低于实际占用和招聘预留；本模块只配置人数。','O orçamento não pode exceder o quadro do cargo nem ficar abaixo da ocupação e das vagas reservadas para recrutamento. Este módulo configura apenas a quantidade de vagas.')}</p>{positions.error && <p role="alert" className="notice">{positions.error}</p>}<form className="form-grid" onSubmit={event => { const data = formData(event); if (!position) return; mutate(() => api('/hc-budgets', 'PUT', { orgUnitId: position.orgUnitId, positionId: position.id, fiscalYear: Number(data.fiscalYear), plannedCount: Number(data.plannedCount) })); }}><label>{l('组织 / 职位','Organização / cargo')}<select aria-label={l('核定预算职位','Cargo do orçamento aprovado')} value={id} onChange={event => setId(event.target.value)} required><option value="">{l('请选择职位','Selecione um cargo')}</option>{positions.data?.filter(p => p.active).map(p => <option key={p.id} value={p.id}>{units.find(u => u.id === p.orgUnitId)?.name} · {p.title}</option>)}</select></label><label>{l('预算年度','Exercício orçamentário')}<input name="fiscalYear" type="number" min={currentYear} defaultValue={currentYear} required /></label><label>{l('核定人数','Quantidade aprovada')}<input name="plannedCount" type="number" min={0} max={position?.approvedHc ?? 0} required /></label><button disabled={busy || !position || positions.loading} className="primary">{l('保存年度预算','Salvar orçamento anual')}</button></form></details>;
}
