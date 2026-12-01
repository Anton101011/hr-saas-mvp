import { organizationIdentityPatch, type OrganizationIdentityFields } from './organization-identity-policy';
import type { OrganizationIdentityBrief } from '../organization/types';
const localized = (locale: string, zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
export const planningKinds = { ORG_CREATE: ['新增组织', 'Criar organização'], ORG_UPDATE: ['调整组织', 'Alterar organização'], POSITION_CREATE: ['新增岗位', 'Criar cargo'], POSITION_UPDATE: ['调整岗位', 'Alterar cargo'], POSITION_CAPACITY: ['岗位编制调整', 'Ajustar quadro do cargo'], ORG_CAPACITY: ['组织编制调整', 'Ajustar quadro da organização'] } as const;
export type PlanningKind = keyof typeof planningKinds;
export function planningKindText(kind: PlanningKind, locale: string) { const [zh, pt] = planningKinds[kind]; return localized(locale, zh, pt); }
export type PlanningOperation = { kind: PlanningKind; resourceId?: string; clientKey?: string; payload: Record<string, unknown> };
export type PlanningUnit = OrganizationIdentityFields & { contextOnly?:boolean; legalEntity?:OrganizationIdentityBrief|null; operatingUnit?:OrganizationIdentityBrief|null; id: string; code: string; name: string; parentId: string | null; type?: string; active?: boolean; capacity?: { direct?: { approvedHc?: number | null; approvedFte?: number | null } | null; subtree?: { approvedHc?: number | null; approvedFte?: number | null } | null } };
const allowedFields: Record<PlanningKind, string[]> = { ORG_CREATE: ['code', 'name', 'type', 'parentOrgUnitId', 'active'], ORG_UPDATE: ['name', 'type', 'parentOrgUnitId', 'active'], POSITION_CREATE: ['code', 'title', 'orgUnitId', 'jobId', 'gradeId', 'active', 'allowMultipleHolders', 'approvedHc', 'approvedFte'], POSITION_UPDATE: ['title', 'orgUnitId', 'jobId', 'gradeId', 'active', 'allowMultipleHolders'], POSITION_CAPACITY: ['approvedHc', 'approvedFte'], ORG_CAPACITY: ['scope', 'approvedHc', 'approvedFte'] };
export function planningOperationPayload(kind: PlanningKind, values: Record<string, unknown>, current:OrganizationIdentityFields = {}, canManageIdentities = true) {
  const payload = Object.fromEntries(allowedFields[kind].filter(key => values[key] !== undefined).map(key => [key, ['parentOrgUnitId', 'jobId', 'gradeId'].includes(key) && values[key] === '' ? null : typeof values[key] === 'string' ? values[key].trim() : values[key]]));
  return kind==='ORG_CREATE'||kind==='ORG_UPDATE'?{...payload,...organizationIdentityPatch(current,values as OrganizationIdentityFields,canManageIdentities)}:payload;
}
export function plannedOrganizationOptions(units: PlanningUnit[], operations: PlanningOperation[], locale = 'zh-CN') {
  return [...units.map(unit => ({ value: unit.id, label: `${unit.code} · ${unit.name}` })), ...operations.filter(operation => operation.kind === 'ORG_CREATE' && operation.clientKey).map(operation => ({ value: operation.resourceId ?? `$${operation.clientKey}`, label: `${operation.payload.code} · ${operation.payload.name}${localized(locale, '（拟新增）', ' (planejada)' )}` }))];
}
export function validatePlanningOperations(operations: PlanningOperation[], locale = 'zh-CN') {
  if (!operations.length) return localized(locale, '请至少添加一项规划调整。', 'Adicione ao menos uma alteração ao planejamento.');
  if (operations.length > 100) return localized(locale, '单个规划最多包含 100 项调整。', 'Cada planejamento pode conter no máximo 100 alterações.');
  const seen = new Set<string>();
  const keys = new Set(operations.filter(operation => operation.kind.endsWith('_CREATE')).map(operation => operation.clientKey));
  for (const operation of operations) {
    if (!planningKinds[operation.kind]) return localized(locale, '请选择受支持的调整类型。', 'Selecione um tipo de alteração compatível.');
    if (!operation.kind.endsWith('_CREATE') && !operation.resourceId) return localized(locale, '请选择需要调整的组织或岗位。', 'Selecione a organização ou o cargo que deseja alterar.');
    for (const value of [operation.resourceId, operation.payload.parentOrgUnitId, operation.payload.orgUnitId]) if (typeof value === 'string' && value.startsWith('$') && !keys.has(value.slice(1))) return localized(locale, '被引用的拟新增组织或岗位已移除，请重新选择。', 'A organização ou o cargo planejado foi removido. Selecione novamente.');
    const category = operation.kind === 'ORG_CREATE' || operation.kind === 'ORG_UPDATE' ? 'ORG' : operation.kind === 'POSITION_CREATE' || operation.kind === 'POSITION_UPDATE' ? 'POSITION' : operation.kind;
    const identity = `${category}:${operation.resourceId ?? operation.clientKey}:${operation.kind === 'ORG_CAPACITY' ? operation.payload.scope : ''}`;
    if (seen.has(identity)) return localized(locale, '同一组织或岗位的定义、同一范围的编制只需设置一次，请编辑已有调整。', 'Defina cada organização, cargo ou escopo de quadro uma única vez. Edite a alteração existente.'); seen.add(identity);
    if (['POSITION_CREATE', 'POSITION_CAPACITY', 'ORG_CAPACITY'].includes(operation.kind)) {
      const hc = operation.payload.approvedHc, fte = operation.payload.approvedFte;
      if (typeof hc !== 'number' || !Number.isInteger(hc) || hc < 0 || hc > 10000) return localized(locale, '核定 HC 须为 0–10000 的整数。', 'O HC aprovado deve ser um número inteiro entre 0 e 10.000.');
      if (typeof fte !== 'number' || !Number.isFinite(fte) || fte < 0 || fte > 10000 || Math.abs(fte * 1000 - Math.round(fte * 1000)) > 0.000001) return localized(locale, '核定 FTE 须为 0–10000 的数值，最多 3 位小数。', 'O FTE aprovado deve estar entre 0 e 10.000, com até 3 casas decimais.');
    }
  }
  return null;
}
export function planningMetricText(value: number | null | undefined, unit: 'HC' | 'FTE', locale = 'zh-CN') { return value == null ? localized(locale, '未核定', 'Não definido') : `${value} ${unit}`; }
export type PlanningTreeNode = { key: string; title: string; children: PlanningTreeNode[] };
export function planningTreeNodes(units: PlanningUnit[], locale = 'zh-CN'): PlanningTreeNode[] {
  const seen = new Set<string>();
  const visit = (unit: PlanningUnit): PlanningTreeNode => {
    seen.add(unit.id);
    const direct = unit.capacity?.direct, subtree = unit.capacity?.subtree;
    const capacity = [direct ? `${localized(locale, '直属', 'Direto')} ${planningMetricText(direct.approvedHc, 'HC', locale)} / ${planningMetricText(direct.approvedFte, 'FTE', locale)}` : '', subtree ? `${localized(locale, '含下级', 'Subordinados')} ${planningMetricText(subtree.approvedHc, 'HC', locale)} / ${planningMetricText(subtree.approvedFte, 'FTE', locale)}` : ''].filter(Boolean).join(locale === 'pt-BR' ? '; ' : '；');
    return { key: unit.id, title: `${unit.name}（${unit.code}）${unit.active === false ? localized(locale, ' · 停用', ' · Desativada') : ''}${capacity ? ` · ${capacity}` : ''}`, children: units.filter(child => child.parentId === unit.id && !seen.has(child.id)).map(visit) };
  };
  const roots = units.filter(unit => !unit.parentId || !units.some(parent => parent.id === unit.parentId)).map(visit);
  for (const unit of units) if (!seen.has(unit.id)) roots.push(visit(unit));
  return roots;
}
export function canSubmitPlan(plan: { id: string; version: number; status: string; requestedById: string; preview?: { valid: boolean } | null }, userId: string, canManage: boolean, viewed: { id: string; version: number } | null) {
  return canManage && plan.requestedById === userId && plan.status === 'DRAFT' && plan.preview?.valid === true && viewed?.id === plan.id && viewed.version === plan.version;
}
