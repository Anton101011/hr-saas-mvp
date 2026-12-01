import { RefreshControl, ScrollView, Text, View } from 'react-native';
import type { MyVirtualOrganizationsView } from '@northstar/contracts';
import { useRemote } from '../src/use-remote';
import { RemoteStatus, ui } from '../src/ui';
import { useLocale } from '../src/i18n';
export function MyVirtualOrganizationsScreen() {
  const { locale, t, formatDate, formatNumber } = useLocale();
  const result = useRemote<MyVirtualOrganizationsView>('/me/virtual-organizations');
  const date = (value: string) => formatDate(locale, new Date(value), { dateStyle: 'medium', timeStyle: 'short' });
  const unknown = t(locale, 'virtual_org.unknown');
  const fte = (value: number | string | null | undefined) => value == null ? unknown : `${formatNumber(locale, Number(value), { maximumFractionDigits: 2 })} FTE`;
  return <ScrollView style={ui.page} contentContainerStyle={ui.content} refreshControl={<RefreshControl refreshing={result.loading} onRefresh={result.reload} />}>
    <Text style={ui.title}>{t(locale, 'virtual_org.title')}</Text>
    <Text style={ui.subtitle}>{t(locale, 'virtual_org.help')}</Text>
    <RemoteStatus {...result} />
    {result.data && <>
      {result.data.linked && <View style={ui.card}>
        {result.data.allocation && <Text style={ui.body}>{t(locale, 'virtual_org.allocation_status')}{t(locale, 'virtual_org.label_separator')}{t(locale, `virtual_org.status.${result.data.allocation.status}`)}</Text>}
        <Text style={ui.body}>{t(locale, 'virtual_org.primary_fte')}{t(locale, 'virtual_org.label_separator')}{fte(result.data.allocation?.primaryFte)}</Text>
        <Text style={ui.body}>{t(locale, 'virtual_org.known_project_fte')}{t(locale, 'virtual_org.label_separator')}{fte(result.data.allocation?.knownProjectFte)}</Text>
        <Text style={ui.body}>{t(locale, 'virtual_org.available_fte')}{t(locale, 'virtual_org.label_separator')}{fte(result.data.allocation?.availableFte)}</Text>
        <Text style={ui.body}>{t(locale, 'virtual_org.unknown_projects')}{t(locale, 'virtual_org.label_separator')}{result.data.allocation?.unknownProjectCount ?? unknown}</Text>
      </View>}
      <Text style={ui.subtitle}>{t(locale, 'virtual_org.as_of')}{t(locale, 'virtual_org.label_separator')}{date(result.data.evaluatedAt)}</Text>{!result.data.linked ? <Text style={ui.subtitle}>{t(locale, 'virtual_org.unlinked')}</Text> : result.data.items.length === 0 ? <Text style={ui.subtitle}>{t(locale, 'virtual_org.empty')}</Text> : result.data.items.map(item => <View key={item.id} style={ui.card}>
      <Text style={ui.label}>{item.organization.name}</Text><Text style={ui.body}>{t(locale, `virtual_org.kind.${item.organization.type}`)} · {item.organization.code}</Text><Text style={ui.body}>{t(locale, 'virtual_org.member_role')}{t(locale, 'virtual_org.label_separator')}{item.memberRole}</Text>
      {item.organization.type === 'PROJECT' && <Text style={ui.body}>{t(locale, 'virtual_org.planned_fte')}{t(locale, 'virtual_org.label_separator')}{fte(item.plannedFte)}</Text>}
      <Text style={ui.subtitle}>{t(locale, 'virtual_org.validity')}{t(locale, 'virtual_org.label_separator')}{date(item.validFrom)} – {item.validTo ? date(item.validTo) : t(locale, 'virtual_org.valid_forever')}</Text>
    </View>)}</>}
  </ScrollView>;
}
