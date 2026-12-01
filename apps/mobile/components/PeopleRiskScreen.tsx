import { useState } from 'react';
import { RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { useRemote } from '../src/use-remote';
import { useSession } from '../src/session';
import { useLocale } from '../src/i18n';
import { Action, ui } from '../src/ui';

type Warning = { id: string; subject: string; details: string; status: string; version: number; employeeResponse: string | null };
type Report = { id: string; category: string; subject: string; status: string; submitterFeedback: string | null };

export function PeopleRiskScreen() {
  const { api, context } = useSession();
  const { locale, t, formatDate } = useLocale();
  const [category, setCategory] = useState(''), [subject, setSubject] = useState(''), [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [named, setNamed] = useState(false);
  const [response, setResponse] = useState(''), [historyId, setHistoryId] = useState('');
  const canWarning = !!context?.permissionCodes.includes('warning.read_self'), canReport = !!context?.permissionCodes.includes('report.submit');
  const warnings = useRemote<Warning[]>(canWarning ? '/warnings/mine' : null), reports = useRemote<Report[]>(canReport ? '/confidential-reports/mine' : null);
  const history = useRemote<{ id: string; eventType: string; createdAt: string; details: unknown }[]>(historyId ? `/warnings/${historyId}/history` : null);
  const refresh = () => { warnings.reload(); reports.reload(); history.reload(); };
  const date = (value: string) => formatDate(locale, new Date(value), { dateStyle: 'medium', timeStyle: 'short' });
  const status = (value: string) => { const key = `people_risk.status.${value}`; const translated = t(locale, key); return translated === key ? value : translated; };
  const run = async (work: () => Promise<unknown>, after: () => void = () => {}) => {
    if (!api || busy) return;
    setBusy(true); setError('');
    try { await work(); after(); refresh(); }
    catch { setError(t(locale, 'people_risk.operation_failed')); }
    finally { setBusy(false); }
  };

  return <ScrollView style={ui.page} contentContainerStyle={ui.content} refreshControl={<RefreshControl refreshing={warnings.loading || reports.loading} onRefresh={refresh} />}>
    <Text style={ui.title}>{t(locale, 'people_risk.title')}</Text>
    <Text style={ui.subtitle}>{t(locale, 'people_risk.privacy_note')}</Text>
    {!!error && <Text accessibilityRole="alert" style={ui.error}>{error}</Text>}
    {canWarning && <>
      <Text style={ui.section}>{t(locale, 'people_risk.my_warnings')}</Text>
      {warnings.data?.map(warning => <View style={ui.card} key={warning.id}>
        <Text style={ui.label}>{warning.subject} · {status(warning.status)}</Text>
        <Text style={ui.body}>{warning.details}</Text>
        {warning.employeeResponse && <Text style={ui.subtitle}>{t(locale, 'people_risk.my_response')}: {warning.employeeResponse}</Text>}
        <Action title={t(locale, 'people_risk.view_history')} secondary onPress={() => setHistoryId(warning.id)} />
        {warning.status === 'ISSUED' && <>
          <TextInput value={response} onChangeText={setResponse} placeholder={t(locale, 'people_risk.response_placeholder')} maxLength={2000} style={ui.input} />
          <View style={ui.row}>
            <Action title={t(locale, 'people_risk.acknowledge')} disabled={busy} onPress={() => void run(() => api!.request(`/warnings/${warning.id}/respond`, { method: 'POST', body: JSON.stringify({ expectedVersion: warning.version, action: 'ACKNOWLEDGE', response }) }), () => setResponse(''))} />
            <Action title={t(locale, 'people_risk.appeal')} secondary disabled={busy} onPress={() => void run(() => api!.request(`/warnings/${warning.id}/respond`, { method: 'POST', body: JSON.stringify({ expectedVersion: warning.version, action: 'APPEAL', response }) }), () => setResponse(''))} />
          </View>
        </>}
      </View>)}
    </>}
    {canReport && <>
      <Text style={ui.section}>{t(locale, 'people_risk.submit_report')}</Text>
      <View style={ui.card}>
        <TextInput accessibilityLabel={t(locale, 'people_risk.category')} value={category} onChangeText={setCategory} placeholder={t(locale, 'people_risk.category')} maxLength={80} style={ui.input} />
        <TextInput accessibilityLabel={t(locale, 'people_risk.subject')} value={subject} onChangeText={setSubject} placeholder={t(locale, 'people_risk.subject')} maxLength={200} style={ui.input} />
        <TextInput accessibilityLabel={t(locale, 'people_risk.details_placeholder')} value={details} onChangeText={setDetails} placeholder={t(locale, 'people_risk.details_placeholder')} multiline maxLength={8000} style={ui.input} />
        <View style={ui.row}><Action title={t(locale, named ? 'people_risk.switch_to_anonymous' : 'people_risk.switch_to_named')} secondary onPress={() => setNamed(value => !value)} /></View>
        <Text style={ui.subtitle}>{t(locale, 'people_risk.anonymity_note')}</Text>
        <Action title={t(locale, 'people_risk.safe_submit')} disabled={busy || category.trim().length < 1 || subject.trim().length < 3 || details.trim().length < 10} onPress={() => void run(() => api!.request('/confidential-reports', { method: 'POST', body: JSON.stringify({ category, subject, details, named }) }), () => { setCategory(''); setSubject(''); setDetails(''); })} />
      </View>
      <Text style={ui.section}>{t(locale, 'people_risk.my_named_reports')}</Text>
      {reports.data?.map(report => <View style={ui.card} key={report.id}>
        <Text style={ui.label}>{report.category} · {report.subject} · {status(report.status)}</Text>
        {report.submitterFeedback && <Text style={ui.subtitle}>{t(locale, 'people_risk.feedback')}: {report.submitterFeedback}</Text>}
      </View>)}
    </>}
    {!!historyId && <View style={ui.card}>
      <Text style={ui.section}>{t(locale, 'people_risk.history')}</Text>
      <Action title={t(locale, 'people_risk.close_history')} secondary onPress={() => setHistoryId('')} />
      {history.data?.map(event => <Text style={ui.body} key={event.id}>{event.eventType} · {date(event.createdAt)}</Text>)}
    </View>}
    {!canWarning && !canReport && <Text style={ui.body}>{t(locale, 'people_risk.no_access')}</Text>}
  </ScrollView>;
}
