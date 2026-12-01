import type { CostCenter } from '@northstar/contracts';
import type { Snapshot, SnapshotUnit } from '../organization/types';
export function overviewMetrics(snapshot: Snapshot) {
  return {
    activeUnits: snapshot.units.filter(unit => unit.active && !unit.contextOnly).length,
    headcount: snapshot.units.reduce((sum, unit) => sum + (unit.activeCount ?? 0), 0),
    costCenters: new Set([...snapshot.units, ...snapshot.positions].map(item => item.costCenterId).filter(Boolean)).size,
    actingLeaders: snapshot.units.reduce((sum, unit) => sum + unit.leadership.filter(leader => leader.kind === 'ACTING').length, 0),
  };
}
export function searchUnits(units: SnapshotUnit[], centers: CostCenter[], query: string) {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return units;
  const byId = new Map(units.map(unit => [unit.id, unit]));
  const kept = new Set<string>();
  for (const unit of units) {
    const center = centers.find(item => item.id === unit.costCenterId) ?? unit.costCenter;
    if (![unit.name, center?.code, center?.name].some(value => value?.toLocaleLowerCase().includes(needle))) continue;
    let current: SnapshotUnit | undefined = unit;
    while (current && !kept.has(current.id)) { kept.add(current.id); current = current.parentId ? byId.get(current.parentId) : undefined; }
  }
  return units.filter(unit => kept.has(unit.id));
}
