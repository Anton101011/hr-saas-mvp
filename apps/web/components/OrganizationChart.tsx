'use client';
import { useEffect, useRef } from 'react';
import type { OrgUnit } from '@northstar/contracts';
import { leaderKinds, type SnapshotUnit } from './organization/types';
import { mountOrganizationChart } from '../../../web/organization-chart.js';
export function OrganizationChart({ units }: { units: (OrgUnit | SnapshotUnit)[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    return mountOrganizationChart(ref.current, units.map(unit => ({ id: unit.id, parentId: unit.parentId ?? null, name: unit.name, code: unit.code, type: unit.type, costCenter: unit.costCenter ? `${unit.costCenter.code} · ${unit.costCenter.name}` : '', leaders: (unit.leadership ?? []).map(item => `${leaderKinds[item.kind] || item.kind} ${item.positionTitle || '负责人岗位'} · ${item.vacant ? '空缺' : (item.holders ?? []).map(holder => holder.fullName).join('、') || '待任职'}`).join(' / '), directCount: unit.directCount ?? 0, subtreeCount: unit.subtreeCount ?? 0 })));
  }, [units]);
  return <div ref={ref} />;
}
