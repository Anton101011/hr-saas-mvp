import { formData } from '../workspace-api';
import type { Write } from './OrganizationChanges';

export function ProjectAllocationEditor({ member, write, busy }: {
  member: { id: string; version: number; plannedFte?: number | null };
  write: Write;
  busy: boolean;
}) {
  return <form className="form-grid" aria-label="维护项目计划投入" onSubmit={event => {
    const data = formData(event);
    void write(`/organization/virtual-memberships/${member.id}/allocation`, {
      expectedVersion: member.version,
      plannedFte: data.plannedFte === '' ? null : Number(data.plannedFte),
      ...(data.effectiveAt ? { effectiveAt: new Date(String(data.effectiveAt)).toISOString() } : {}),
      reason: data.reason,
    });
  }}>
    <label>计划投入 FTE<input name="plannedFte" type="number" min={0} max={1} step="0.001" defaultValue={member.plannedFte ?? ''} /></label>
    <label>投入生效时间<input name="effectiveAt" type="datetime-local" /></label>
    <p className="muted">投入留空表示未知，0 表示明确零投入；生效时间留空则立即生效，未来成员从开始时间生效。</p>
    <label>投入调整原因<input name="reason" required minLength={3} maxLength={500} /></label>
    <button className="primary" disabled={busy}>保存计划投入</button>
  </form>;
}
