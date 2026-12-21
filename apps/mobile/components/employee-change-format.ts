type UiLocale = 'pt-BR' | 'zh-CN';
const localized = (locale: UiLocale, zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
/** [zh-CN, pt-BR] */
type Labels = Record<string, [string, string]>;
const pick = (labels: Labels, key: string, locale: UiLocale): string => labels[key]?.[locale === 'pt-BR' ? 1 : 0] ?? key;
const changeStatuses: Labels = { PENDING: ['待审批', 'Pendente'], APPROVED: ['已批准并生效', 'Aprovado e efetivado'], REJECTED: ['已驳回', 'Rejeitado'], WITHDRAWN: ['已撤回', 'Retirado'], ACTIVE: ['在职', 'Ativo'], SUSPENDED: ['停职', 'Suspenso'], PENDING_EXIT: ['待离职', 'Desligamento pendente'], SEPARATED: ['已离职', 'Desligado'] };
const separationLabels: Labels = { VOLUNTARY: ['主动离职', 'Desligamento voluntário'], INVOLUNTARY: ['被动离职', 'Desligamento involuntário'], OTHER: ['其他', 'Outro'] };
export const changeStatusLabel = (status: string, locale: UiLocale = 'zh-CN'): string => pick(changeStatuses, status, locale);
export const separationLabel = (value: string, locale: UiLocale = 'zh-CN'): string => pick(separationLabels, value, locale);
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
const changeFieldLabels: Labels = { type: ['异动类型', 'Tipo de alteração'], separationType: ['离职类型', 'Tipo de desligamento'], reason: ['申请原因', 'Motivo'], effectiveOn: ['生效时间', 'Data de vigência'], before: ['变更前', 'Antes'], after: ['变更后', 'Depois'], employee: ['员工', 'Colaborador'], targetPosition: ['目标岗位', 'Cargo de destino'] };
export const changeFieldLabel = (key: string, locale: UiLocale = 'zh-CN'): string => pick(changeFieldLabels, key, locale);
export function formatChangeBusinessField(key: string, value: unknown, locale: UiLocale = 'zh-CN'): string {
  if (value == null) return key === 'effectiveOn' ? localized(locale, '审批通过后立即生效', 'Entra em vigor após a aprovação') : '—';
  if (key === 'before' || key === 'after') return formatChangeState(value, locale);
  if (key === 'type') return value === 'TRANSFER' ? localized(locale, '调岗', 'Transferência') : value === 'SEPARATION' ? localized(locale, '离职', 'Desligamento') : String(value);
  if (key === 'separationType') return separationLabel(String(value), locale);
  if (typeof value === 'object') { const row = value as Record<string, unknown>; return key === 'employee' ? [row.fullName, row.employeeNo].filter(Boolean).join(' · ') : String(row.title ?? row.name ?? '—'); }
  return String(value);
}
