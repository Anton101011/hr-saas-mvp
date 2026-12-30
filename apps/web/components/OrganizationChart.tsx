'use client';
import { useEffect, useRef } from 'react';
import type { OrgUnit } from '@northstar/contracts';
import { leaderKindText, type SnapshotUnit } from './organization/types';
import { useLocale } from './i18n/LocaleProvider';
import { mountOrganizationChart } from '../lib/organization-chart.js';
export function OrganizationChart({ units }: { units: (OrgUnit | SnapshotUnit)[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const { locale } = useLocale(), l = (zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
  useEffect(() => {
    if (!ref.current) return;
    return mountOrganizationChart(ref.current, units.map(unit => ({ id: unit.id, parentId: unit.parentId ?? null, name: unit.name, code: unit.code, type: unit.type, costCenter: unit.costCenter ? `${unit.costCenter.code} · ${unit.costCenter.name}` : '', leaders: (unit.leadership ?? []).map(item => `${leaderKindText(item.kind, locale)} ${item.positionTitle || l('负责人岗位', 'Cargo de liderança')} · ${item.vacant ? l('空缺', 'Vago') : (item.holders ?? []).map(holder => holder.fullName).join(l('、', ', ')) || l('待任职', 'Aguardando ocupante')}`).join(' / '), directCount: unit.directCount ?? 0, subtreeCount: unit.subtreeCount ?? 0 })));
  }, [units, locale]);
  return <div ref={ref} />;
}
