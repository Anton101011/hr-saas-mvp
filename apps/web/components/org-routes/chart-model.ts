import type { OrganizationChartNode, OrganizationChart, OrganizationChartCapacityMode } from '@northstar/contracts';
export type CapacityMode = OrganizationChartCapacityMode;
export type ChartNode = OrganizationChartNode;
export type ChartResponse = OrganizationChart;
export type ScopeOption = { value: string; title: string; searchText: string; selectable: boolean; children: ScopeOption[] };
export type ChartTree = { id: string; name: string; children: ChartTree[]; synthetic?: boolean; collapsed?: boolean; itemStyle?: { color: string; borderColor: string }; label?: { color: string } };
export function scopeOptions(nodes: ChartNode[], type = ''): ScopeOption[] {
  const allowed = new Set(nodes.filter(node => !type || node.orgType === type).map(node => node.id));
  const map = new Map(nodes.map(node => [node.id, node]));
  const retained = new Set(allowed);
  for (const id of allowed) {
    let parent = map.get(id)?.parentId;
    const seen = new Set<string>();
    while (parent && !seen.has(parent)) { seen.add(parent); retained.add(parent); parent = map.get(parent)?.parentId; }
  }
  const options = new Map(nodes.filter(node => retained.has(node.id)).map(node => [node.id, { value: node.id, title: `${node.name} · ${node.hierarchyLabel}`, searchText: `${node.name} ${node.code}`, selectable: allowed.has(node.id), children: [] } as ScopeOption]));
  const roots: ScopeOption[] = [];
  for (const node of nodes) { const entry = options.get(node.id); if (!entry) continue; const parent = node.parentId ? options.get(node.parentId) : null; if (parent) parent.children.push(entry); else roots.push(entry); }
  return roots;
}
export function searchChartNodes(nodes: ChartNode[], query: string): ChartNode[] {
  const term = query.trim().toLocaleLowerCase();
  if (!term) return nodes;
  const map = new Map(nodes.map(node => [node.id, node]));
  const matched = new Set(nodes.filter(node => `${node.name} ${node.code} ${node.costCenterCode ?? ''} ${node.costCenterName ?? ''}`.toLocaleLowerCase().includes(term)).map(node => node.id));
  const retained = new Set(matched);
  for (const id of matched) {
    let parent = map.get(id)?.parentId; const seen = new Set<string>();
    while (parent && !seen.has(parent) && map.has(parent)) { seen.add(parent); retained.add(parent); parent = map.get(parent)?.parentId; }
  }
  return nodes.filter(node => retained.has(node.id)).map(node => ({ ...node, contextOnly: node.contextOnly || !matched.has(node.id) }));
}
const localized = (locale: string, zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
export function gradeLabel(node: ChartNode, locale = 'zh-CN'): string {
  const codes = node.gradeSummary?.map(grade => grade.code) ?? [];
  const configured = codes.length ? codes.slice(0, 4).join(' / ') + (codes.length > 4 ? ' …' : '') : localized(locale, '未配置', 'Não configurado');
  return configured + (node.ungradedPositionCount ? ` · ${localized(locale, '未配置', 'Não configurado')} ${node.ungradedPositionCount}` : '');
}
const amount = (value: number | null | undefined, unit: string) => value == null ? '—' : `${value} ${unit}`;
export function nodeLabel(node: ChartNode, locale = 'zh-CN'): string {
  const title = `${node.name}\n${node.hierarchyLabel}`;
  const people = localized(locale, '人', 'pessoas');
  return node.contextOnly ? title : `${title}\n${localized(locale, '职级', 'Nível do cargo')} ${gradeLabel(node, locale)}\n${localized(locale, '核定编制', 'Quadro aprovado')} ${amount(node.approvedHc, people)}\n${localized(locale, '在岗', 'Pessoal ativo')} ${amount(node.onPostCount, people)} · ${localized(locale, '占编', 'HC ocupado')} ${amount(node.occupiedHc, 'HC')}\n${localized(locale, '超编', 'Excesso de quadro')} ${amount(node.overHc, 'HC')} · ${localized(locale, '预算超额', 'Excesso de orçamento')} ${amount(node.budgetOverHc, 'HC')}`;
}
/** ECharts keeps text in screen coordinates, so glyphs must track nodeScaleRatio=1. */
export function chartZoomStyles(percent: number) {
  const ratio = Math.max(30, Math.min(200, percent)) / 100;
  const label = { position: 'inside' as const, fontSize: 13 * ratio, lineHeight: 22 * ratio, width: 246 * ratio };
  return { label, leaves: { label } };
}
export function buildChartTree(nodes: ChartNode[], collapsed = new Set<string>(), locale = 'zh-CN'): ChartTree | null {
  const ids = new Set(nodes.map(node => node.id));
  const byParent = new Map<string, ChartNode[]>();
  for (const node of nodes) if (node.parentId && ids.has(node.parentId)) byParent.set(node.parentId, [...(byParent.get(node.parentId) ?? []), node]);
  const create = (node: ChartNode, path = new Set<string>()): ChartTree => {
    const next = new Set(path).add(node.id);
    const children = (byParent.get(node.id) ?? []).filter(child => !next.has(child.id));
    return { id: node.id, name: `${children.length ? collapsed.has(node.id) ? '＋ ' : '− ' : ''}${nodeLabel(node, locale)}`, collapsed: collapsed.has(node.id) && children.length > 0, children: collapsed.has(node.id) ? [] : children.map(child => create(child, next)), ...(node.contextOnly ? { itemStyle: { color: '#fff', borderColor: '#d9d9d9' }, label: { color: '#737373' } } : {}) };
  };
  const roots = nodes.filter(node => !node.parentId || !ids.has(node.parentId)).map(node => create(node));
  return roots.length === 0 ? null : roots.length === 1 ? roots[0] : { id: '__chart_forest__', name: localized(locale, '组织视图分组', 'Agrupamento do organograma'), synthetic: true, children: roots };
}
export function chartDimensions(tree: ChartTree, direction: 'vertical' | 'horizontal'): { width: number; height: number } {
  const measure = (node: ChartTree): { leaves: number; depth: number } => { const sizes = node.children.map(measure); return { leaves: sizes.reduce((sum, item) => sum + item.leaves, 0) || 1, depth: 1 + Math.max(0, ...sizes.map(item => item.depth)) }; };
  const size = measure(tree);
  return direction === 'vertical' ? { width: Math.max(800, size.leaves * 360 + 380), height: Math.max(500, size.depth * 250 + 180) } : { width: Math.max(800, size.depth * 390 + 380), height: Math.max(500, size.leaves * 240 + 180) };
}

export function countOrganizationLevels(nodes: ChartNode[], hierarchy: ChartNode[]) {
  const byId = new Map(hierarchy.map(node => [node.id, node]));
  const departments = new Map<number, number>([[1, 0], [2, 0]]);
  let companies = 0, businessUnits = 0;
  for (const node of nodes) {
    if (node.contextOnly) continue;
    if (node.orgType === 'COMPANY') companies++;
    if (node.orgType === 'BUSINESS_UNIT') businessUnits++;
    if (node.orgType !== 'DEPARTMENT') continue;
    let level = 1;
    let parentId = node.parentId;
    const visited = new Set([node.id]);
    while (parentId && !visited.has(parentId)) {
      visited.add(parentId);
      const parent = byId.get(parentId);
      if (!parent) break;
      if (parent.orgType === 'DEPARTMENT') level++;
      parentId = parent.parentId;
    }
    departments.set(level, (departments.get(level) ?? 0) + 1);
  }
  return { companies, businessUnits, departments: [...departments].sort(([a], [b]) => a - b) };
}
