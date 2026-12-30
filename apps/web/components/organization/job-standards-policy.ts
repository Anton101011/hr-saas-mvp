export type CompetencyOption = { id: string; name: string; maxLevel: number; active: boolean };
export type CompetencyRequirement = { competencyId: string; targetLevel: number; weight: number; required: boolean };
export type ProfileDraftValues = { code?: string; name: string; jobId?: string | null; title: string; responsibilities: string; qualifications: string; jdVersionId?: string | null; reason: string; requirements?: CompetencyRequirement[] };
const l = (locale: string, zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
export function validateProfileDraft(value: ProfileDraftValues, competencies: CompetencyOption[], locale = 'zh-CN') {
  if (![value.name, value.title, value.responsibilities, value.qualifications].every(item => typeof item === 'string' && item.trim()) || !value.reason || value.reason.trim().length < 3) return l(locale, '请完整填写名称、岗位标题、职责、任职资格和至少 3 字的变更原因。', 'Preencha nome, título do cargo, responsabilidades, requisitos e um motivo com ao menos 3 caracteres.');
  if (value.responsibilities.length > 4000 || value.qualifications.length > 4000) return l(locale, '岗位职责和任职资格各自最多 4000 字。', 'Responsabilidades e requisitos têm no máximo 4000 caracteres cada.');
  if (value.name.length > 120 || value.title.length > 120 || value.reason.length > 500) return l(locale, '名称和标题最多 120 字，变更原因最多 500 字。', 'Nome e título têm no máximo 120 caracteres; o motivo, no máximo 500.');
  const requirements = value.requirements ?? [];
  if (requirements.length > 100) return l(locale, '最多设置 100 项能力要求。', 'Defina no máximo 100 competências.');
  if (new Set(requirements.map(item => item.competencyId)).size !== requirements.length) return l(locale, '同一能力不能重复添加。', 'A mesma competência não pode ser adicionada duas vezes.');
  for (const item of requirements) {
    const competency = competencies.find(option => option.id === item.competencyId);
    if (!competency || !competency.active || !Number.isInteger(item.targetLevel) || item.targetLevel < 1 || item.targetLevel > competency.maxLevel) return l(locale, '请选择启用的能力，并填写其范围内的目标等级。', 'Escolha uma competência ativa e um nível-alvo dentro da escala dela.');
    if (!Number.isInteger(item.weight) || item.weight <= 0 || item.weight > 100) return l(locale, '能力权重须为 1–100 的整数百分比。', 'O peso deve ser um percentual inteiro de 1 a 100.');
  }
  if (requirements.length && Math.abs(requirements.reduce((sum, item) => sum + item.weight, 0) - 100) > 0.001) return l(locale, '能力权重合计必须为 100%；也可以暂不设置能力要求。', 'Os pesos devem somar 100%; também é possível não definir competências por enquanto.');
  return null;
}
export function canReviewStandard(row: { state: string; requestedById?: string | null }, userId: string, canManage: boolean) {
  return canManage && row.state === 'PENDING' && !!row.requestedById && row.requestedById !== userId;
}
export function publishedJDVersions<T extends { publishedAt?: string | null; state?: string }>(rows: T[]) {
  return rows.filter(row => !!row.publishedAt && row.state === 'PUBLISHED');
}
export function profileRequestBody(value: ProfileDraftValues, version?: number) {
  return { ...(value.code && version === undefined ? { code: value.code } : {}), name: value.name.trim(), ...(value.jobId !== undefined ? { jobId: value.jobId || null } : {}), title: value.title.trim(), responsibilities: value.responsibilities.trim(), qualifications: value.qualifications.trim(), ...(value.jdVersionId !== undefined ? { jdVersionId: value.jdVersionId || null } : {}), reason: value.reason.trim(), requirements: (value.requirements ?? []).map(item => ({ competencyId: item.competencyId, targetLevel: item.targetLevel, weight: item.weight, required: !!item.required })), ...(version !== undefined ? { expectedVersion: version } : {}) };
}
