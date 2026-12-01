type UiLocale = 'pt-BR' | 'zh-CN';
const localized = (locale: UiLocale, zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
export const changeStatuses: Record<string, string> = { PENDING: '待审批', APPROVED: '已批准并生效', REJECTED: '已驳回', WITHDRAWN: '已撤回', ACTIVE: '在职', SUSPENDED: '停职', PENDING_EXIT: '待离职', SEPARATED: '已离职' };
export const separationLabels: Record<string, string> = { VOLUNTARY: '主动离职', INVOLUNTARY: '被动离职', OTHER: '其他' };
export function changeStatusLabel(status: string, locale: UiLocale = 'zh-CN') {
  const pt: Record<string, string> = { PENDING: 'Pendente', APPROVED: 'Aprovado e efetivado', REJECTED: 'Rejeitado', WITHDRAWN: 'Retirado', ACTIVE: 'Ativo', SUSPENDED: 'Suspenso', PENDING_EXIT: 'Desligamento pendente', SEPARATED: 'Desligado' };
  return locale === 'pt-BR' ? pt[status] ?? status : changeStatuses[status] ?? status;
}
export function separationLabel(value: string, locale: UiLocale = 'zh-CN') {
  const pt: Record<string, string> = { VOLUNTARY: 'Desligamento voluntário', INVOLUNTARY: 'Desligamento involuntário', OTHER: 'Outro' };
  return locale === 'pt-BR' ? pt[value] ?? value : separationLabels[value] ?? value;
}
/** Only render employment fields; business snapshots may contain private payroll data. */
export function formatChangeState(value: unknown, locale: UiLocale = 'zh-CN'): string {
  if (!value || typeof value !== 'object') return '—';
  const row = value as Record<string, unknown>;
  const position = row.position as { title?: string } | undefined, org = row.orgUnit as { name?: string } | undefined;
  const title = row.positionTitle ?? row.targetPositionTitle ?? position?.title;
  const organization = row.orgUnitName ?? org?.name;
  return [organization ? `${localized(locale, '组织：', 'Organização: ')}${organization}` : '', title ? `${localized(locale, '岗位：', 'Cargo: ')}${title}` : row.targetPositionId || row.positionId ? `${localized(locale, '岗位编号：', 'ID do cargo: ')}${row.targetPositionId ?? row.positionId}` : '', row.workloadFte != null ? `${row.workloadFte} FTE` : '', row.hcUnits != null ? `${row.hcUnits} HC` : '', row.status ? changeStatusLabel(String(row.status), locale) : ''].filter(Boolean).join(' · ') || '—';
}
export const changeBusinessFields = new Set(['type', 'separationType', 'reason', 'effectiveOn', 'before', 'after', 'employee', 'targetPosition']);
export const changeFieldLabels: Record<string, string> = { type: '异动类型', separationType: '离职类型', reason: '申请原因', effectiveOn: '生效时间', before: '变更前', after: '变更后', employee: '员工', targetPosition: '目标岗位' };
export function changeFieldLabel(key: string, locale: UiLocale = 'zh-CN') {
  const pt: Record<string, string> = { type: 'Tipo de alteração', separationType: 'Tipo de desligamento', reason: 'Motivo', effectiveOn: 'Data de vigência', before: 'Antes', after: 'Depois', employee: 'Colaborador', targetPosition: 'Cargo de destino' };
  return locale === 'pt-BR' ? pt[key] ?? key : changeFieldLabels[key] ?? key;
}
export function formatChangeBusinessField(key: string, value: unknown, locale: UiLocale = 'zh-CN'): string {
  if (value == null) return key === 'effectiveOn' ? localized(locale, '审批通过后立即生效', 'Entra em vigor após a aprovação') : '—';
  if (key === 'before' || key === 'after') return formatChangeState(value, locale);
  if (key === 'type') return value === 'TRANSFER' ? localized(locale, '调岗', 'Transferência') : value === 'SEPARATION' ? localized(locale, '离职', 'Desligamento') : String(value);
  if (key === 'separationType') return separationLabel(String(value), locale);
  if (typeof value === 'object') { const row = value as Record<string, unknown>; return key === 'employee' ? [row.fullName, row.employeeNo].filter(Boolean).join(' · ') : String(row.title ?? row.name ?? '—'); }
  return String(value);
}
