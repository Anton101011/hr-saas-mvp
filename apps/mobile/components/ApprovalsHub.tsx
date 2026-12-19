import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import type { WorkflowCcItem, WorkflowTask } from '@northstar/contracts';
import { approvalLabel, type TranslationKey } from '@northstar/i18n';
import { useSession } from '../src/session';
import { useRemote } from '../src/use-remote';
import { useLocale } from '../src/i18n';
import { RemoteStatus, ui } from '../src/ui';
import { ApprovalScreen } from './ApprovalScreen';

type Segment = 'pending' | 'done' | 'mine' | 'cc';
type Instance = { id: string; businessType: string; businessId: string; status: string; requesterUserId: string; submittedAt: string };
type Row = { key: string; businessType: string; status: string; at: string; note?: string; unread?: boolean; onPress?: () => void };

/** A read-only list of approval items with their status. */
function Rows({ rows, loading, error, reload }: { rows: Row[]; loading: boolean; error: string; reload: () => void }) {
  const { locale, t, formatDate } = useLocale();
  return <ScrollView style={ui.page} contentContainerStyle={ui.content} refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} />}>
    <RemoteStatus loading={loading} error={error} reload={reload} />
    {!loading && !error && !rows.length && <Text style={ui.subtitle}>{t(locale, 'approvals.empty')}</Text>}
    {rows.map(row => <Pressable key={row.key} disabled={!row.onPress} onPress={row.onPress} style={ui.card}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
        <Text style={[ui.label, { flex: 1 }]}>{row.unread ? '● ' : ''}{approvalLabel(locale, `business.${row.businessType}`)}</Text>
        <Text style={{ color: row.status === 'APPROVED' ? '#15803d' : row.status === 'REJECTED' ? '#b91c1c' : '#b45309', fontWeight: '600' }}>{t(locale, `approvals.status_${row.status}` as TranslationKey)}</Text>
      </View>
      <Text style={ui.body}>{t(locale, 'approvals.requested', { date: formatDate(locale, new Date(row.at), { dateStyle: 'medium', timeStyle: 'short' }) })}</Text>
      {!!row.note && <Text style={ui.subtitle}>{row.note}</Text>}
    </Pressable>)}
  </ScrollView>;
}

/** Approvals tab: what waits for me, what I decided, what I asked for and what I was copied on. */
export function ApprovalsHub({ initialBusinessId }: { initialBusinessId?: string | null }) {
  const { api, context } = useSession();
  const { locale, t } = useLocale();
  const codes = context?.permissionCodes ?? [];
  const canTasks = codes.includes('workflows.tasks.read_self'), canInstances = codes.includes('workflows.instances.read');
  const segments = (['pending', 'done', 'mine', 'cc'] as Segment[]).filter(segment => segment === 'mine' ? canInstances : canTasks);
  const [segment, setSegment] = useState<Segment>('pending');
  const approved = useRemote<WorkflowTask[]>(canTasks && segment === 'done' ? '/workflow-tasks?status=APPROVED' : null);
  const rejected = useRemote<WorkflowTask[]>(canTasks && segment === 'done' ? '/workflow-tasks?status=REJECTED' : null);
  const mine = useRemote<Instance[]>(canInstances && segment === 'mine' ? '/workflow-instances' : null);
  const cc = useRemote<WorkflowCcItem[]>(canTasks && segment === 'cc' ? '/workflow-cc' : null);
  const byDate = (rows: Row[]): Row[] => rows.sort((a, b) => b.at.localeCompare(a.at));
  const done = byDate([...(approved.data ?? []), ...(rejected.data ?? [])].map(task => ({ key: task.id, businessType: task.instance.businessType, status: task.status, at: task.instance.submittedAt ?? task.assignedAt })));
  const own = byDate((mine.data ?? []).filter(row => row.requesterUserId === context?.user.id).map(row => ({ key: row.id, businessType: row.businessType, status: row.status, at: row.submittedAt })));
  const copied = (cc.data ?? []).map(row => ({ key: row.id, businessType: row.businessType, status: row.status, at: row.submittedAt, unread: !row.readAt, note: t(locale, 'approvals.from', { name: row.requesterName }),
    onPress: row.readAt || !api ? undefined : () => { void api.request(`/workflow-cc/${row.id}/read`, { method: 'POST' }).then(cc.reload, cc.reload); } }));
  return <View style={{ flex: 1 }}>
    <View style={{ flexDirection: 'row', backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5e9f2', paddingTop: 8 }}>
      {segments.map(item => <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: segment === item }} onPress={() => setSegment(item)} style={{ flex: 1, alignItems: 'center', paddingVertical: 12, borderBottomWidth: 2, borderBottomColor: segment === item ? '#4f46e5' : 'transparent' }}>
        <Text style={{ color: segment === item ? '#4f46e5' : '#64748b', fontWeight: segment === item ? '700' : '500', fontSize: 13 }}>{t(locale, `approvals.${item}`)}</Text>
      </Pressable>)}
    </View>
    {segment === 'pending' ? <ApprovalScreen initialBusinessId={initialBusinessId} />
      : segment === 'done' ? <Rows rows={done} loading={approved.loading || rejected.loading} error={approved.error || rejected.error} reload={() => { approved.reload(); rejected.reload(); }} />
      : segment === 'mine' ? <Rows rows={own} loading={mine.loading} error={mine.error} reload={mine.reload} />
      : <Rows rows={copied} loading={cc.loading} error={cc.error} reload={cc.reload} />}
  </View>;
}
