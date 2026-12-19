import { useState } from 'react';
import { RefreshControl, ScrollView, Share, Text, View } from 'react-native';
import type { HoleriteLine, MyPayslip, MyPayslipDetail, MyPayslipPage, PayslipHolerite } from '@northstar/contracts';
import { brPayrollLabel, formatBrl, payrollLabel } from '@northstar/i18n';
import { useRemote } from '../src/use-remote';
import { useSession } from '../src/session';
import { Action, RemoteStatus, ui } from '../src/ui';
import { useLocale } from '../src/i18n';

const PAGE_SIZE = 12;
type Locale = 'pt-BR' | 'zh-CN';
type Label = (key: string, values?: Record<string, string | number>) => string;

const money = (amount: string, currency: string): string => currency === 'BRL' ? formatBrl(amount) : `${amount} ${currency}`;
/** Line label in the reader's language; the server label (Portuguese, as printed on the holerite) is the fallback. */
const lineLabel = (locale: Locale, line: HoleriteLine): string => { const key = `l_${line.code}`, text = brPayrollLabel(locale, key); return text === key ? line.label : text; };

/** Plain-text holerite for sharing (WhatsApp, e-mail); the same columns as on screen. */
export function holeriteText(locale: Locale, slip: MyPayslipDetail): string {
  const br = slip.br, L: Label = (key, values) => brPayrollLabel(locale, key, values);
  const head = [`${slip.fullNameSnapshot} (${slip.employeeNoSnapshot})`, [slip.positionTitleSnapshot, slip.organizationNameSnapshot].filter(Boolean).join(' · ')].filter(Boolean);
  if (!br) return [...head, `${slip.period}`, ...slip.lines.map(line => `${line.itemName}: ${money(line.amount, slip.currency)}`), `${payrollLabel(locale, 'net_amount')}: ${money(slip.netAmount, slip.currency)}`].join('\n');
  const rows = (lines: HoleriteLine[]): string[] => lines.map(line => `  ${lineLabel(locale, line)}${line.reference ? ` (${line.reference})` : ''}: ${formatBrl(line.amount)}`);
  return [...head, `${L(`kind_${br.kind}`)} · ${br.competence}`, `${L('hs_earnings')}:`, ...rows(br.earnings), `${L('hs_deductions')}:`, ...rows(br.deductions),
    ...(br.info.length ? [`${L('hs_info')}:`, ...rows(br.info)] : []),
    `${L('gross')}: ${formatBrl(br.gross)} · ${L('deductions')}: ${formatBrl(br.totalDeductions)}`, `${L('net')}: ${formatBrl(br.net)}`,
    `${L('hs_inss_base')}: ${formatBrl(br.inssBase)} · ${L('hs_irrf_base')}: ${formatBrl(br.irrfBase)} · ${L('hs_fgts_base')}: ${formatBrl(br.fgtsBase)} · ${L('hs_fgts_deposit')}: ${formatBrl(br.fgts)}`].join('\n');
}

function Column({ title, lines, locale, L }: { title: string; lines: HoleriteLine[]; locale: Locale; L: Label }) {
  if (!lines.length) return null;
  return <View style={{ gap: 4 }}><Text style={ui.label}>{title}</Text>
    {lines.map((line, index) => <View key={`${line.code}${index}`} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
      <Text style={[ui.body, { flex: 1 }]}>{lineLabel(locale, line)}{line.reference ? ` · ${L('hs_ref')} ${line.reference}` : ''}</Text><Text style={ui.body}>{formatBrl(line.amount)}</Text></View>)}
  </View>;
}

function Holerite({ br, locale, L }: { br: PayslipHolerite; locale: Locale; L: Label }) {
  const total = (label: string, value: string, strong = false) => <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={strong ? ui.label : ui.body}>{label}</Text><Text style={strong ? ui.label : ui.body}>{formatBrl(value)}</Text></View>;
  return <>
    <Text style={ui.subtitle}>{L(`kind_${br.kind}`)} · {br.competence}</Text>
    <Column title={L('hs_earnings')} lines={br.earnings} locale={locale} L={L} />
    <Column title={L('hs_deductions')} lines={br.deductions} locale={locale} L={L} />
    {total(L('gross'), br.gross)}{total(L('deductions'), br.totalDeductions)}{total(L('net'), br.net, true)}
    <Column title={L('hs_info')} lines={br.info} locale={locale} L={L} />
    <Text style={ui.label}>{L('hs_bases')}</Text>
    {total(L('hs_inss_base'), br.inssBase)}{total(L('hs_irrf_base'), br.irrfBase)}{total(L('hs_fgts_base'), br.fgtsBase)}{total(L('hs_fgts_deposit'), br.fgts)}
    <Text style={ui.subtitle}>{L('hs_fgts_note')}</Text>
  </>;
}

export function PayrollScreen() {
  const { api, context } = useSession();
  const { locale } = useLocale();
  const label: Label = (key, values) => payrollLabel(locale, key, values);
  const L: Label = (key, values) => brPayrollLabel(locale, key, values);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const enabled = !!context?.permissionCodes.includes('payroll.read_self');
  const slips = useRemote<MyPayslipPage>(enabled ? `/me/payslips?page=${page}&pageSize=${PAGE_SIZE}` : null);
  const detail = useRemote<MyPayslipDetail>(enabled && openId ? `/me/payslips/${openId}` : null);
  const refresh = () => { setError(''); slips.reload(); detail.reload(); };
  const share = async (slip: MyPayslip) => {
    if (!api || busy) return;
    setBusy(true); setError('');
    // The download endpoint records the export in the audit log.
    try { const result = await api.request<MyPayslipDetail>(`/me/payslips/${slip.id}/download`); await Share.share({ title: `${label('personal_slips')} ${result.period}`, message: holeriteText(locale, result) }); }
    catch (failure) { setError(failure instanceof Error ? failure.message : label('failure')); }
    finally { setBusy(false); }
  };
  const pages = Math.max(1, Math.ceil((slips.data?.total ?? 0) / PAGE_SIZE));
  const open = detail.data && detail.data.id === openId ? detail.data : null;
  return <ScrollView style={ui.page} contentContainerStyle={ui.content} refreshControl={<RefreshControl refreshing={slips.loading || detail.loading} onRefresh={() => { if (!busy) refresh(); }} />}>
    <Text style={ui.title}>{label('personal_slips')}</Text>
    {!enabled ? <Text style={ui.subtitle}>{label('no_permission')}</Text> : <>
      <RemoteStatus {...slips} reload={refresh} />{!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
      {openId ? <>
        <Action title={L('hs_back')} secondary disabled={busy} onPress={() => setOpenId(null)} />
        <RemoteStatus {...detail} reload={detail.reload} />
        {open && <View style={ui.card}>
          <Text style={ui.label}>{open.fullNameSnapshot} · {open.employeeNoSnapshot}</Text>
          <Text style={ui.subtitle}>{open.positionTitleSnapshot ?? label('position_missing')} · {open.organizationNameSnapshot ?? label('organization_missing')}</Text>
          {open.br ? <Holerite br={open.br} locale={locale} L={L} /> : <>
            <Text style={ui.subtitle}>{open.period} · {label('details_not_summed')}</Text>
            {open.lines.map(line => <Text style={ui.body} key={line.id}>{line.itemName}: {money(line.amount, open.currency)}</Text>)}
            <Text style={ui.label}>{label('net_amount')}: {money(open.netAmount, open.currency)}</Text>
          </>}
          <Action title={L('hs_share')} secondary disabled={busy} onPress={() => void share(open)} />
        </View>}
      </> : slips.data?.linked === false ? <Text style={ui.subtitle}>{label('unlinked')}</Text> : <>
        {slips.data?.items.map(slip => <View style={ui.card} key={slip.id}>
          <Text style={ui.label}>{slip.period}</Text>
          <Text style={ui.body}>{label('net_amount')}: {money(slip.netAmount, slip.currency)}</Text>
          <Action title={L('hs_open')} disabled={busy} onPress={() => setOpenId(slip.id)} />
        </View>)}
        {slips.data?.items.length === 0 && <Text style={ui.subtitle}>{label('no_slips')}</Text>}
        {pages > 1 && <View style={ui.row}>
          <Action title={label('previous_page')} secondary disabled={busy || page <= 1} onPress={() => setPage(value => value - 1)} />
          <Text style={ui.subtitle}>{label('page_position', { page, total: pages })}</Text>
          <Action title={label('next_page')} secondary disabled={busy || page >= pages} onPress={() => setPage(value => value + 1)} />
        </View>}
      </>}
    </>}
  </ScrollView>;
}
