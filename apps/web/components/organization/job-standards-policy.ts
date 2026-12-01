export type CompetencyOption = { id: string; name: string; maxLevel: number; active: boolean };
export type CompetencyRequirement = { competencyId: string; targetLevel: number; weight: number; required: boolean };
export type ProfileDraftValues = { code?: string; name: string; jobId?: string | null; title: string; responsibilities: string; qualifications: string; jdVersionId?: string | null; reason: string; requirements?: CompetencyRequirement[] };
export function validateProfileDraft(value: ProfileDraftValues, competencies: CompetencyOption[]) {
  if (![value.name, value.title, value.responsibilities, value.qualifications].every(item => typeof item === 'string' && item.trim()) || !value.reason || value.reason.trim().length < 3) return '请完整填写名称、岗位标题、职责、任职资格和至少 3 字的变更原因。';
  if (value.responsibilities.length > 4000 || value.qualifications.length > 4000) return '岗位职责和任职资格各自最多 4000 字。';
  if (value.name.length > 120 || value.title.length > 120 || value.reason.length > 500) return '名称和标题最多 120 字，变更原因最多 500 字。';
  const requirements = value.requirements ?? [];
  if (requirements.length > 100) return '最多设置 100 项能力要求。';
  if (new Set(requirements.map(item => item.competencyId)).size !== requirements.length) return '同一能力不能重复添加。';
  for (const item of requirements) {
    const competency = competencies.find(option => option.id === item.competencyId);
    if (!competency || !competency.active || !Number.isInteger(item.targetLevel) || item.targetLevel < 1 || item.targetLevel > competency.maxLevel) return '请选择启用的能力，并填写其范围内的目标等级。';
    if (!Number.isInteger(item.weight) || item.weight <= 0 || item.weight > 100) return '能力权重须为 1–100 的整数百分比。';
  }
  if (requirements.length && Math.abs(requirements.reduce((sum, item) => sum + item.weight, 0) - 100) > 0.001) return '能力权重合计必须为 100%；也可以暂不设置能力要求。';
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
