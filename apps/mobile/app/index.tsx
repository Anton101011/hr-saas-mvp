import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { TranslationKey } from '@northstar/i18n';
import { PasswordChangeScreen } from '../components/PasswordChangeScreen';
import { MyProfileScreen } from '../components/MyProfileScreen';
import { ServicesScreen } from '../components/ServicesScreen';
import { LearningScreen } from '../components/LearningScreen';
import { AttendanceScreen } from '../components/AttendanceScreen';
import { TimeClockScreen } from '../components/TimeClockScreen';
import { NotificationsScreen } from '../components/NotificationsScreen';
import { MyCostAllocationsScreen } from '../components/MyCostAllocationsScreen';
import { MyVirtualOrganizationsScreen } from '../components/MyVirtualOrganizationsScreen';
import { AuthorizationScreen } from '../components/AuthorizationScreen';
import { JobStandardsScreen } from '../components/JobStandardsScreen';
import { HeadcountScreen } from '../components/HeadcountScreen';
import { PayrollScreen } from '../components/PayrollScreen';
import { CertificatesScreen } from '../components/CertificatesScreen';
import { TrainingScreen } from '../components/TrainingScreen';
import { PerformanceScreen } from '../components/PerformanceScreen';
import { TalentScreen } from '../components/TalentScreen';
import { PeopleRiskScreen } from '../components/PeopleRiskScreen';
import { LoginScreen } from '../components/LoginScreen';
import { OrganizationScreen } from '../components/OrganizationScreen';
import { EmploymentScreen } from '../components/EmploymentScreen';
import { HomeScreen } from '../components/HomeScreen';
import { AttendanceCalendar } from '../components/AttendanceCalendar';
import { ApprovalsHub } from '../components/ApprovalsHub';
import { MeScreen } from '../components/MeScreen';
import { APP_GROUPS, type Page } from '../components/AppDrawer';
import { useSession } from '../src/session';
import { useLocale } from '../src/i18n';
import { Action, ui } from '../src/ui';

type Tab = 'home' | 'attendance' | 'approvals' | 'messages' | 'me';
const TABS: { tab: Tab; label: TranslationKey; icon: string }[] = [
  { tab: 'home', label: 'tab.home', icon: '⌂' }, { tab: 'attendance', label: 'tab.attendance', icon: '◷' }, { tab: 'approvals', label: 'tab.approvals', icon: '✓' },
  { tab: 'messages', label: 'tab.messages', icon: '✉' }, { tab: 'me', label: 'tab.me', icon: '☺' },
];
const PAGE_TITLES: Partial<Record<Page, TranslationKey>> = { profile: 'home.personal_data', permissions: 'home.permission_sources', password: 'nav.change_password' };
/** Where a notification leads: the approvals tab or a page (keys are the notification screen's target ids). */
const NOTICE_TARGETS: Record<'学习' | '培训' | '审批', Page | 'approvals'> = { 学习: 'learning', 培训: 'training', 审批: 'approvals' };
const pageTitle = (page: Page): TranslationKey => PAGE_TITLES[page] ?? APP_GROUPS.flatMap(group => group.apps).find(app => app.page === page)!.label;

/** Employee app shell: five tabs (home, attendance, approvals, messages, me); every other function opens as a page. */
export default function EmployeeHome() {
  const { context } = useSession();
  const { locale, t } = useLocale();
  const [tab, setTab] = useState<Tab>('home');
  const [page, setPage] = useState<Page | null>(null);
  const [learningAssignmentId, setLearningAssignmentId] = useState<string | null>(null);
  const [learningSessionId, setLearningSessionId] = useState<string | null>(null);
  const [approvalBusinessId, setApprovalBusinessId] = useState<string | null>(null);
  if (!context) return <SafeAreaView style={ui.page}><LoginScreen /></SafeAreaView>;
  const open = (next: Page): void => setPage(next);
  const pages: Record<Page, () => ReactNode> = {
    clock: () => <TimeClockScreen />, leave: () => <AttendanceScreen initialSection="leave" />, correction: () => <AttendanceScreen initialSection="correction" />,
    payroll: () => <PayrollScreen />, certificates: () => <CertificatesScreen />, learning: () => <LearningScreen assignmentId={learningAssignmentId} />,
    training: () => <TrainingScreen sessionId={learningSessionId} />, performance: () => <PerformanceScreen />, talent: () => <TalentScreen />, risk: () => <PeopleRiskScreen />,
    services: () => <ServicesScreen />, organization: () => <OrganizationScreen />, employment: () => <EmploymentScreen />, standards: () => <JobStandardsScreen />,
    hc: () => <HeadcountScreen />, costs: () => <MyCostAllocationsScreen />, projects: () => <MyVirtualOrganizationsScreen />, profile: () => <MyProfileScreen />,
    permissions: () => <AuthorizationScreen />, password: () => <PasswordChangeScreen force={false} onCancel={() => setPage(null)} />,
  };
  const body = page ? <View style={{ flex: 1 }}>
      <View style={styles.pageBar}>
        <Pressable accessibilityRole="button" accessibilityLabel={t(locale, 'nav.back')} onPress={() => setPage(null)} hitSlop={12} style={{ paddingRight: 12 }}><Text style={{ fontSize: 26, color: '#4f46e5' }}>‹</Text></Pressable>
        <Text style={[ui.label, { flex: 1 }]} numberOfLines={1}>{t(locale, pageTitle(page))}</Text>
      </View>
      <View style={{ flex: 1 }}>{pages[page]()}</View>
    </View>
    : tab === 'home' ? <HomeScreen onOpen={open} onAttendance={() => setTab('attendance')} />
    : tab === 'attendance' ? <ScrollView style={ui.page} contentContainerStyle={ui.content}>
        <Text style={ui.title}>{t(locale, 'home.calendar')}</Text>
        {context.user.employeeId ? <AttendanceCalendar /> : null}
        <View style={ui.row}>
          {context.permissionCodes.includes('attendance.punch') && <Action title={t(locale, 'nav.time_clock')} onPress={() => open('clock')} />}
          <Action title={t(locale, 'attendance.leave_tab')} secondary onPress={() => open('leave')} />
          <Action title={t(locale, 'attendance.correction_tab')} secondary onPress={() => open('correction')} />
        </View>
      </ScrollView>
    : tab === 'approvals' ? <ApprovalsHub initialBusinessId={approvalBusinessId} />
    : tab === 'messages' ? <NotificationsScreen onNavigate={(target, related) => {
        setLearningAssignmentId(related?.kind === 'assignment' ? related.id : null); setLearningSessionId(related?.kind === 'session' ? related.id : null); setApprovalBusinessId(related?.kind === 'approvalBusiness' ? related.id : null);
        const next = NOTICE_TARGETS[target];
        if (next === 'approvals') { setPage(null); setTab('approvals'); } else open(next);
      }} />
    : <MeScreen onOpen={open} />;
  return <SafeAreaView style={ui.page}>
    <View style={{ flex: 1 }}>{body}</View>
    <View style={styles.tabs}>{TABS.map(item => { const active = !page && tab === item.tab; return <Pressable key={item.tab} accessibilityRole="tab" accessibilityLabel={t(locale, item.label)} accessibilityState={{ selected: active }} onPress={() => { setPage(null); setTab(item.tab); }} style={styles.tab}>
      <Text style={{ fontSize: 19, color: active ? '#4f46e5' : '#94a3b8' }}>{item.icon}</Text>
      <Text style={{ fontSize: 11, marginTop: 2, color: active ? '#4f46e5' : '#64748b', fontWeight: active ? '700' : '500' }}>{t(locale, item.label)}</Text>
    </Pressable>; })}</View>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#e5e9f2', paddingBottom: 4 },
  tab: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  pageBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e5e9f2' },
});
