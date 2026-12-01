import type { OrganizationChart, CostCenter } from '@northstar/contracts';
import type { Snapshot, SnapshotUnit, Capacity } from '../organization/types';
import type { WorkspaceApi } from '../workspace-api';
import { overviewMetrics } from './overview-model';
const centers: CostCenter[] = [{ id: 'cc-rd', code: 'RD-001', name: '研发成本中心', active: true }, { id: 'cc-sales', code: 'SALES-001', name: '销售成本中心', active: true }];
const capacity: Capacity = { approvedHc: 20, approvedFte: 20, actualCount: 6, occupancyHc: 6, occupancyFte: 6, reservedHc: 0, pendingHc: 0, availableHc: 14, vacancyHc: 14, overHc: 0, overPeople: 0, budgetOverHc: 0, staffingStatus: 'VACANT' };
function unit(id: string, name: string, parentId: string | null, activeCount: number, subtreeCount: number, center: CostCenter | null, leader: string): SnapshotUnit {
  return { id, code: id.toUpperCase(), name, type: parentId ? 'DEPARTMENT' : 'GROUP', parentId, active: true, level: parentId ? 1 : 0, costCenterId: center?.id ?? null, costCenter: center, directCount: activeCount, subtreeCount, activeCount, suspendedCount: 0, pendingExitCount: 0, leadership: [{ id: `leader-${id}`, kind: id === 'sales' ? 'ACTING' : 'PRIMARY', positionId: `position-${id}`, positionTitle: `${name}负责人`, selection: 'MANUAL', validTo: null, holders: [{ id: `person-${id}`, fullName: leader, employeeNo: `E-${id}` }], vacant: false }], capacity: { direct: capacity, subtree: capacity } };
}
/** Independent preview fixture. No production fallback, database writes, or global fetch patching. */
export const organizationOverviewMock = {
  snapshot: {
    asOf: '2026-10-28T00:00:00.000Z', historyStartsAt: '2026-01-01T00:00:00.000Z',
    units: [unit('group', '星河科技集团', null, 2, 18, null, '张宁'), unit('engineering', '研发中心', 'group', 6, 11, centers[0], '李明'), unit('platform', '平台研发部', 'engineering', 5, 5, centers[0], '王琳'), unit('sales', '销售中心', 'group', 5, 5, centers[1], '陈晨')],
    positions: [], migrationIssues: [],
  } satisfies Snapshot,
  costCenters: centers,
};
export const organizationOverviewMockCards = overviewMetrics(organizationOverviewMock.snapshot);
/** Read-only chart fixture kept outside runtime routes; statistics are computed before pruning. */
export function organizationChartMock(params: URLSearchParams): OrganizationChart {
  const mode = params.get('capacityMode') === 'POSITION_ROLLUP' ? 'POSITION_ROLLUP' : 'ORG_APPROVED_SUBTREE';
  const rootId = params.get('rootId');
  const limit = Number(params.get('maxDepartmentDepth')) || Infinity;
  const units = organizationOverviewMock.snapshot.units;
  const byId = new Map(units.map(item => [item.id, item]));
  const level = (id: string): number => { const item = byId.get(id)!; return item.parentId ? level(item.parentId) + 1 : 0; };
  const inside = (id: string, root: string): boolean => id === root || Boolean(byId.get(id)?.parentId && inside(byId.get(id)!.parentId!, root));
  if (rootId && !byId.has(rootId)) throw new Error('组织范围不存在');
  const context = new Set<string>();
  let ancestor = rootId ? byId.get(rootId)?.parentId : null;
  while (ancestor) { context.add(ancestor); ancestor = byId.get(ancestor)?.parentId; }
  const stats = (id: string | null) => ({ approvedHc: mode === 'POSITION_ROLLUP' ? 0 : id ? byId.get(id)!.capacity.subtree?.approvedHc ?? null : 20, onPostCount: units.filter(item => !id || inside(item.id,id)).reduce((sum,item) => sum + (item.activeCount ?? 0) + (item.pendingExitCount ?? 0),0), occupiedHc: units.filter(item => !id || inside(item.id,id)).reduce((sum,item) => sum + (item.directCount ?? 0),0) });
  return {
    asOf: params.get('asOf') ?? '2026-10-28T00:00:00.000Z', historyStartsAt: '2026-01-01T00:00:00.000Z', capacityMode: mode, scopeRootId: rootId,
    nodes: units.filter(item => context.has(item.id) || ((!rootId || inside(item.id,rootId)) && (level(item.id) <= limit || item.id === rootId))).map(item => ({
      id:item.id,parentId:item.parentId,name:item.name,code:item.code,orgType:item.type,costCenterId:item.costCenterId,costCenterCode:item.costCenter?.code??null,costCenterName:item.costCenter?.name??null,treeDepth:level(item.id)+1,departmentDepth:item.type === 'DEPARTMENT' ? level(item.id) : null,departmentBandDepth:level(item.id),hierarchyLabel:item.type === 'GROUP' ? '集团' : level(item.id) === 1 ? '一级部门' : '二级部门',
      ...(context.has(item.id) ? {approvedHc:null,onPostCount:null,occupiedHc:null} : stats(item.id)),hasChildren:units.some(child=>child.parentId===item.id),contextOnly:context.has(item.id),
    })), warnings: [], summary: stats(rootId),
  };
}
/** Unsupported routes reject; fixtures never import into the database or replace production calls. */
export function createOrganizationMockApi(): WorkspaceApi {
  return async <T,>(path: string, method = 'GET'): Promise<T> => {
    if (method.toUpperCase() !== 'GET') throw new Error('组织预览仅支持读取');
    const url = new URL(path, 'http://mock.local');
    const value = url.pathname === '/organization/chart' ? organizationChartMock(url.searchParams) : url.pathname === '/organization/snapshot' ? organizationOverviewMock.snapshot : url.pathname === '/cost-centers' ? organizationOverviewMock.costCenters : undefined;
    if (value === undefined) throw new Error(`未定义的组织预览接口: ${url.pathname}`);
    return structuredClone(value) as T;
  };
}
