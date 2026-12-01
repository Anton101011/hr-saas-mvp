import { RefreshControl, ScrollView, Text, View } from 'react-native';
import type { MyCostAllocationView } from '@northstar/contracts';
import { useRemote } from '../src/use-remote';
import { RemoteStatus, ui } from '../src/ui';
import { useLocale } from '../src/i18n';
export function MyCostAllocationsScreen() {
  const { locale, t, formatDate, formatNumber } = useLocale();
  const result = useRemote<MyCostAllocationView>('/me/cost-allocations');
  const date = (value: string) => formatDate(locale, new Date(value), { dateStyle: 'medium', timeStyle: 'short' });
  return <ScrollView style={ui.page} contentContainerStyle={ui.content} refreshControl={<RefreshControl refreshing={result.loading} onRefresh={result.reload} />}>
    <Text style={ui.title}>{t(locale, 'self_cost.title')}</Text>
    <Text style={ui.subtitle}>{t(locale, 'self_cost.help')}</Text>
    <RemoteStatus {...result} />
    {result.data && <>
      <Text style={ui.subtitle}>{t(locale, 'self_cost.as_of')}: {date(result.data.asOf)}</Text>
      {!result.data.linked ? <Text style={ui.subtitle}>{t(locale, 'self_cost.unlinked')}</Text>
        : result.data.state === 'UNCONFIGURED' || !result.data.allocation ? <Text style={ui.subtitle}>{t(locale, 'self_cost.unconfigured')}</Text>
        : <View style={ui.card}>
          <Text style={ui.body}>{t(locale, 'self_cost.version', { version: result.data.allocation.versionNo })} · {t(locale, 'self_cost.validity')}: {date(result.data.allocation.validFrom)} – {result.data.allocation.validTo ? date(result.data.allocation.validTo) : t(locale, 'self_cost.valid_forever')}</Text>
          {result.data.allocation.items.map(item => <Text style={ui.body} key={item.costCenterId}>{item.code} · {item.name}: {formatNumber(locale, item.basisPoints / 100, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%</Text>)}
        </View>}
    </>}
  </ScrollView>;
}
