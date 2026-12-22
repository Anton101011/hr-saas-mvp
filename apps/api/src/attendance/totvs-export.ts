/**
 * Attendance totals for an external TOTVS payroll (Protheus "importação de lançamentos" / RM Labore "importação de
 * movimento"). One line per employee and event: filial;matrícula;verba;referência;valor;data. The import layout is
 * configured on the TOTVS side to read these columns; the event codes come from the tenant's payroll layout.
 */
export const TOTVS_TOTALS = {
  OVERTIME_50: 'Overtime paid at the first-tier premium',
  OVERTIME_100: 'Overtime paid at the second-tier premium (CCT)',
  REST_DAY: 'Work on rest days / holidays (paid in double)',
  NIGHT: 'Night premium hours (adicional noturno, reduced hour)',
  SHORTFALL: 'Late, early leave and absence hours the time bank did not cover (discount)',
  ABSENT_DAYS: 'Unjustified absence days (discount)',
  DSR_LOSS: 'Weekly rest days lost to absences (DSR discount, days)',
  INTERJORNADA: 'Rest between shifts not respected (art. 66, paid as overtime)',
  SUPPRESSED_BREAK: 'Suppressed meal break (art. 71 §4, indemnity)',
} as const;
export type TotvsTotal = keyof typeof TOTVS_TOTALS;
const DAY_TOTALS: TotvsTotal[] = ['ABSENT_DAYS', 'DSR_LOSS'];

export interface TotvsLayout { codes: Partial<Record<TotvsTotal, string>>; branches: Record<string, string>; defaultBranch: string; hoursFormat: 'DECIMAL' | 'SEXAGESIMAL' }
export interface TotvsItem {
  employeeNo: string; orgUnitCodes: string[]; payOvertimeMinutes: number; payOvertimeTier2Minutes: number; payRestDayMinutes: number; nightReducedMinutes: number;
  unpaidShortfallMinutes: number; absentDays: number; dsrLossWeeks: number; interjornadaDeficitMinutes: number; suppressedBreakMinutes: number;
}

/** Minutes as TOTVS hours: 750 → "12,50" (centesimal) or "12:30" (sexagesimal). */
export function totvsHours(minutes: number, format: TotvsLayout['hoursFormat']): string {
  if (format === 'SEXAGESIMAL') return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
  return (Math.round(minutes / 60 * 100) / 100).toFixed(2).replace('.', ',');
}

/** The file body (CRLF lines) and the totals that have values but no event code, which HR must map first. */
export function totvsFile(items: TotvsItem[], layout: TotvsLayout, periodEnd: string): { content: string; lines: number; unmapped: TotvsTotal[] } {
  const date = `${periodEnd.slice(8, 10)}/${periodEnd.slice(5, 7)}/${periodEnd.slice(0, 4)}`;
  const lines: string[] = [], unmapped = new Set<TotvsTotal>();
  for (const item of items) {
    // orgUnitCodes runs from the employee's own unit up to the root: the nearest mapped unit gives the branch.
    const branch = item.orgUnitCodes.map(code => layout.branches[code]).find(Boolean) ?? layout.defaultBranch;
    const values: Record<TotvsTotal, number> = {
      OVERTIME_50: item.payOvertimeMinutes - item.payOvertimeTier2Minutes, OVERTIME_100: item.payOvertimeTier2Minutes, REST_DAY: item.payRestDayMinutes,
      NIGHT: item.nightReducedMinutes, SHORTFALL: item.unpaidShortfallMinutes, ABSENT_DAYS: item.absentDays, DSR_LOSS: item.dsrLossWeeks,
      INTERJORNADA: item.interjornadaDeficitMinutes, SUPPRESSED_BREAK: item.suppressedBreakMinutes,
    };
    for (const total of Object.keys(TOTVS_TOTALS) as TotvsTotal[]) {
      const value = values[total];
      if (value <= 0) continue;
      const code = layout.codes[total];
      if (!code) { unmapped.add(total); continue; }
      const reference = DAY_TOTALS.includes(total) ? String(value) : totvsHours(value, layout.hoursFormat);
      lines.push([branch, item.employeeNo, code, reference, '0,00', date].join(';'));
    }
  }
  return { content: lines.length ? `${lines.join('\r\n')}\r\n` : '', lines: lines.length, unmapped: [...unmapped] };
}
