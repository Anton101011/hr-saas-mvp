import { formData } from '../workspace-api';
import type { Write } from './OrganizationChanges';
import { useLocale } from '../i18n/LocaleProvider';

export function ProjectAllocationEditor({ member, write, busy }: {
  member: { id: string; version: number; plannedFte?: number | null };
  write: Write;
  busy: boolean;
}) {
  const { locale } = useLocale(), l = (zh: string, pt: string) => locale === 'pt-BR' ? pt : zh;
  return <form className="form-grid" aria-label={l('维护项目计划投入', 'Manter dedicação planejada ao projeto')} onSubmit={event => {
    const data = formData(event);
    void write(`/organization/virtual-memberships/${member.id}/allocation`, {
      expectedVersion: member.version,
      plannedFte: data.plannedFte === '' ? null : Number(data.plannedFte),
      ...(data.effectiveAt ? { effectiveAt: new Date(String(data.effectiveAt)).toISOString() } : {}),
      reason: data.reason,
    });
  }}>
    <label>{l('计划投入 FTE', 'Dedicação planejada (FTE)')}<input name="plannedFte" type="number" min={0} max={1} step="0.001" defaultValue={member.plannedFte ?? ''} /></label>
    <label>{l('投入生效时间', 'Vigência da dedicação')}<input name="effectiveAt" type="datetime-local" /></label>
    <p className="muted">{l('投入留空表示未知，0 表示明确零投入；生效时间留空则立即生效，未来成员从开始时间生效。', 'Em branco = dedicação desconhecida; 0 = nenhuma dedicação. Sem vigência, vale imediatamente; membros futuros contam a partir do início.')}</p>
    <label>{l('投入调整原因', 'Motivo do ajuste')}<input name="reason" required minLength={3} maxLength={500} /></label>
    <button className="primary" disabled={busy}>{l('保存计划投入', 'Salvar dedicação planejada')}</button>
  </form>;
}
