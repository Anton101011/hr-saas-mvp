type Period = { validFrom: Date; validTo: Date | null };
export type PositionLoad = Period & { hc: number; fteUnits: number; holders: number };
type Capacity = Period & { approvedHc: number; approvedFteUnits: number };
type Definition = Period & { active: boolean; allowMultipleHolders: boolean };
type ReportingEdge = Period & { sourcePositionId: string; targetPositionId: string };
type ReportingTarget = { type: string; targetPositionId: string; contextLabel?: string | null };

function includes(period: Period, time: number) {
  return period.validFrom.getTime() <= time && (period.validTo === null || time < period.validTo.getTime());
}

export function capacityViolation(loads: PositionLoad[], capacities: Capacity[], versions: Definition[], from: Date, to: Date | null): string | null {
  const end = to?.getTime() ?? Infinity;
  const boundaries = new Set<number>([from.getTime()]);
  for (const period of [...loads, ...capacities, ...versions]) {
    for (const boundary of [period.validFrom.getTime(), period.validTo?.getTime() ?? Infinity]) {
      if (boundary >= from.getTime() && boundary < end) boundaries.add(boundary);
    }
  }
  for (const time of [...boundaries].sort((a, b) => a - b)) {
    const active = loads.filter(load => includes(load, time));
    if (!active.length) continue;
    const version = versions.find(item => includes(item, time));
    if (!version) return 'VERSION_GAP';
    if (!version.active) return 'POSITION_INACTIVE';
    const capacity = capacities.find(item => includes(item, time));
    if (!capacity) return 'CAPACITY_GAP';
    if (!version.allowMultipleHolders && active.reduce((sum, load) => sum + load.holders, 0) > 1) return 'MULTIPLE_HOLDERS';
    if (active.reduce((sum, load) => sum + load.hc, 0) > capacity.approvedHc) return 'HC_EXCEEDED';
    if (active.reduce((sum, load) => sum + load.fteUnits, 0) > capacity.approvedFteUnits) return 'FTE_EXCEEDED';
  }
  return null;
}

export function createsTimedCycle(edges: ReportingEdge[], added: ReportingEdge): boolean {
  const pending = [{ id: added.targetPositionId, from: added.validFrom.getTime(), to: added.validTo?.getTime() ?? Infinity }];
  const visited = new Set<string>();
  while (pending.length) {
    const current = pending.pop()!;
    if (current.id === added.sourcePositionId) return true;
    const key = `${current.id}:${current.from}:${current.to}`;
    if (visited.has(key)) continue;
    visited.add(key);
    for (const edge of edges.filter(edge => edge.sourcePositionId === current.id)) {
      const from = Math.max(current.from, edge.validFrom.getTime());
      const to = Math.min(current.to, edge.validTo?.getTime() ?? Infinity);
      if (from < to) pending.push({ id: edge.targetPositionId, from, to });
    }
  }
  return false;
}

export function resolveReporting(defaults: ReportingTarget[], overrides: (ReportingTarget & { mode: string })[]) {
  const replaced = new Set(overrides.filter(item => item.mode === 'REPLACE').map(item => item.type));
  const result = new Map<string, ReportingTarget & { source: 'POSITION' | 'ASSIGNMENT' }>();
  for (const item of defaults.filter(item => !replaced.has(item.type))) result.set(`${item.type}:${item.targetPositionId}`, { ...item, source: 'POSITION' });
  for (const item of overrides) result.set(`${item.type}:${item.targetPositionId}`, { ...item, source: 'ASSIGNMENT' });
  return [...result.values()];
}

export function peakHeadcount(loads: Pick<PositionLoad, 'validFrom' | 'validTo' | 'hc'>[], from: Date, to: Date | null): number {
  const events: [number, number][] = [];
  for (const load of loads) {
    const start = Math.max(from.getTime(), load.validFrom.getTime());
    const end = Math.min(to?.getTime() ?? Infinity, load.validTo?.getTime() ?? Infinity);
    if (start < end) events.push([start, load.hc], [end, -load.hc]);
  }
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let used = 0, peak = 0;
  for (const [, delta] of events) { used += delta; peak = Math.max(peak, used); }
  return peak;
}
