'use client';
import { useRef } from 'react';
import type { HoleriteLine, MyPayslipDetail } from '@northstar/contracts';
import { brPayrollLabel, formatBrl } from '@northstar/i18n';

type Locale = 'pt-BR' | 'zh-CN';
const PRINT_STYLE = 'body{font:12px sans-serif;margin:24px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #999;padding:4px 6px;text-align:left}td.n,th.n{text-align:right}button{display:none}';

/** Line label in the reader's language; the server label (as printed in Portuguese) for codes the catalog lacks. */
const lineLabel = (locale: Locale, line: HoleriteLine): string => { const key = `l_${line.code}`, text = brPayrollLabel(locale, key); return text === key ? line.label : text; };

/** The holerite as Brazilian payslips print it: code, description, reference, earnings and deductions, totals, bases. */
export function Holerite({ slip, locale }: { slip: MyPayslipDetail; locale: Locale }) {
  const L = (key: string): string => brPayrollLabel(locale, key), ref = useRef<HTMLElement>(null), br = slip.br;
  if (!br) return null;
  const print = (): void => {
    const view = window.open('', '_blank', 'width=900,height=700');
    if (!view || !ref.current) return;
    view.document.title = `Holerite ${br.competence}`;
    const style = view.document.createElement('style'); style.textContent = PRINT_STYLE;
    view.document.head.append(style); view.document.body.append(view.document.importNode(ref.current, true));
    view.print();
  };
  const row = (line: HoleriteLine, column: 'EARNING' | 'DEDUCTION' | 'INFO') => <tr key={`${column}${line.code}`}><td>{line.code}</td><td>{lineLabel(locale, line)}{column === 'INFO' ? ` (${L('hs_info')})` : ''}</td><td className="n">{line.reference ?? ''}</td>
    <td className="n">{column === 'EARNING' ? formatBrl(line.amount) : ''}</td><td className="n">{column === 'DEDUCTION' ? formatBrl(line.amount) : column === 'INFO' ? `(${formatBrl(line.amount)})` : ''}</td></tr>;
  return <article className="budget-card" ref={ref} aria-label={`Holerite ${br.competence}`}>
    <h4>{L(`kind_${br.kind}`)} · {br.competence}</h4>
    <p>{slip.fullNameSnapshot} · {slip.employeeNoSnapshot}{slip.positionTitleSnapshot ? ` · ${slip.positionTitleSnapshot}` : ''}{slip.organizationNameSnapshot ? ` · ${slip.organizationNameSnapshot}` : ''}</p>
    <div className="table-scroll"><table>
      <thead><tr><th>{L('hs_code')}</th><th>{L('hs_description')}</th><th className="n">{L('hs_ref')}</th><th className="n">{L('hs_earnings')}</th><th className="n">{L('hs_deductions')}</th></tr></thead>
      <tbody>{br.earnings.map(line => row(line, 'EARNING'))}{br.deductions.map(line => row(line, 'DEDUCTION'))}{br.info.map(line => row(line, 'INFO'))}</tbody>
      <tfoot><tr><th colSpan={3}>{L('gross')} / {L('deductions')}</th><th className="n">{formatBrl(br.gross)}</th><th className="n">{formatBrl(br.totalDeductions)}</th></tr>
        <tr><th colSpan={4}>{L('net')}</th><th className="n">{formatBrl(br.net)}</th></tr></tfoot>
    </table></div>
    <div className="table-scroll"><table><thead><tr><th className="n">{L('hs_inss_base')}</th><th className="n">{L('hs_irrf_base')}</th><th className="n">{L('hs_fgts_base')}</th><th className="n">{L('hs_fgts_deposit')}</th></tr></thead>
      <tbody><tr><td className="n">{formatBrl(br.inssBase)}</td><td className="n">{formatBrl(br.irrfBase)}</td><td className="n">{formatBrl(br.fgtsBase)}</td><td className="n">{formatBrl(br.fgts)}</td></tr></tbody></table></div>
    <p className="muted">{L('hs_fgts_note')}</p>
    <button type="button" onClick={print}>{L('hs_print')}</button>
  </article>;
}
