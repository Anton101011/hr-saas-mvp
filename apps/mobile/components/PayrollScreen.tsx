import { useState } from 'react';
import { RefreshControl, ScrollView, Share, Text, View } from 'react-native';
import { useRemote } from '../src/use-remote';
import { useSession } from '../src/session';
import { Action, RemoteStatus, ui } from '../src/ui';
import { useLocale } from '../src/i18n';
import { payrollLabel } from '@northstar/i18n';

type Slip = { id: string; period: string; currency: string; netAmount: string; status: string; publishedAt: string | null; employeeNoSnapshot: string; fullNameSnapshot: string; organizationNameSnapshot: string | null; positionTitleSnapshot: string | null; lines: { id: string; itemName: string; amount: string }[] };
type MyPayslips = { linked: boolean; items: Slip[]; page: number; pageSize: number; total: number };

export function PayrollScreen() {
  const { api, context } = useSession();
  const { locale } = useLocale();
  const label = (key: string, values?: Record<string, string | number>) => payrollLabel(locale, key, values);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const enabled = !!context?.permissionCodes.includes('payroll.read_self');
  const slips = useRemote<MyPayslips>(enabled ? '/me/payslips?page=1&pageSize=20' : null);
  const refresh = () => { setError(''); slips.reload(); };
  const exportSlip = async (slip: Slip) => {
    if (!api || busy) return;
    setBusy(true); setError('');
    try {
      const result = await api.request<Slip>(`/me/payslips/${slip.id}/download`);
      const lines = result.lines.map(line => `${line.itemName}: ${line.amount} ${result.currency}`).join('\n');
      const portuguese = locale === 'pt-BR';
      await Share.share({ title: `${label('personal_slips')} ${result.period}`, message: portuguese ? `Colaborador: ${result.employeeNoSnapshot} ${result.fullNameSnapshot}\nPeríodo: ${result.period}\nLíquido: ${result.netAmount} ${result.currency}\n${lines}\n\nO valor líquido vem do resultado publicado; os itens não são somados.` : `员工：${result.employeeNoSnapshot} ${result.fullNameSnapshot}\n期间：${result.period}\n实发：${result.netAmount} ${result.currency}\n${lines}\n\n实发金额来自已发布结果，明细不参与求和。` });
    } catch (failure) { setError(failure instanceof Error ? failure.message : label('failure')); }
    finally { setBusy(false); }
  };
  return <ScrollView style={ui.page} contentContainerStyle={ui.content} refreshControl={<RefreshControl refreshing={slips.loading} onRefresh={() => { if (!busy) refresh(); }} />}>
    <Text style={ui.title}>{label('personal_slips')}</Text>
    <Text style={ui.subtitle}>{locale === 'pt-BR' ? 'Exibe somente os resultados publicados do próprio colaborador. O valor líquido é calculado externamente; os itens são apenas informativos e não são somados.' : '只显示本人已发布的工资结果。实发金额为外部已计算结果；明细仅供查看，不会相加推算。'}</Text>
    {!enabled ? <Text style={ui.subtitle}>{label('no_permission')}</Text> : <>
      <Action title={label('refresh')} secondary disabled={busy || slips.loading} onPress={refresh} />
      <RemoteStatus {...slips} reload={refresh} />{!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
      {slips.data?.linked === false ? <Text style={ui.subtitle}>{label('unlinked')}</Text> : <>
        {slips.data?.items.map(slip => <View style={ui.card} key={slip.id}>
          <Text style={ui.label}>{slip.period} · {slip.currency}</Text>
          <Text style={ui.body}>{label('net_amount')}：{slip.netAmount} {slip.currency}</Text>
          <Text style={ui.subtitle}>{slip.employeeNoSnapshot} · {slip.fullNameSnapshot} · {slip.organizationNameSnapshot ?? label('organization_missing')} · {slip.positionTitleSnapshot ?? label('position_missing')}</Text>
          {slip.lines.map(line => <Text style={ui.body} key={line.id}>{line.itemName}：{line.amount} {slip.currency}</Text>)}
          <Action title={label('download')} secondary disabled={busy} onPress={() => void exportSlip(slip)} />
        </View>)}
        {slips.data?.items.length === 0 && <Text style={ui.subtitle}>{label('no_slips')}</Text>}
      </>}
    </>}
  </ScrollView>;
}
