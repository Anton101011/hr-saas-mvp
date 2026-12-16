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
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LoginScreen } from '../components/LoginScreen';
import { OrganizationScreen } from '../components/OrganizationScreen';
import { EmploymentScreen } from '../components/EmploymentScreen';
import { ApprovalScreen } from '../components/ApprovalScreen';
import { useSession } from '../src/session';
import { useLocale } from '../src/i18n';
import { Action, ui } from '../src/ui';

type Tab = '打卡' | '修改密码' | '个人信息' | '服务' | '学习' | '培训' | '绩效' | '人才发展' | '警告与举报' | '考勤' | '工资单' | '证明' | '消息' | '我的成本分配' | '我的项目' | '权限' | '首页' | '组织' | '任职' | '岗位标准' | '审批' | 'HC';
const tabs: Tab[] = ['首页', '组织', '任职', '岗位标准', '审批', 'HC'];
const tabLabels: Record<Tab, string> = { '修改密码': 'nav.change_password', '个人信息': 'nav.my_profile', '服务': 'nav.services', '学习': 'nav.learning', '培训': 'nav.training', '绩效': 'nav.performance', '人才发展': 'nav.talent', '警告与举报': 'nav.people_risk', '考勤': 'nav.attendance', '打卡': 'nav.time_clock','工资单': 'nav.payroll', '证明': 'nav.certificates', '消息': 'nav.notifications', '我的成本分配': 'nav.my_cost_allocations', '我的项目': 'nav.my_projects', '权限': 'nav.my_permissions', '首页': 'home.tab', '组织': 'nav.organization', '任职': 'home.employment', '岗位标准': 'nav.org_standards', '审批': 'nav.approvals', 'HC': 'nav.hc' };
export default function EmployeeHome() {
  const { context, api, logout, refreshContext } = useSession();
  const { locale, setLocale, t, formatDate } = useLocale();
  const [tab, setTab] = useState<Tab>('首页');
  const [attendanceSection,setAttendanceSection]=useState<'records'|'leave'|'correction'>('records');
  const [learningAssignmentId, setLearningAssignmentId] = useState<string | null>(null);
  const [learningSessionId, setLearningSessionId] = useState<string | null>(null);
  const [approvalBusinessId, setApprovalBusinessId] = useState<string | null>(null);
  const openAttendance=(section:'records'|'leave'|'correction'='records')=>{setAttendanceSection(section);setTab('考勤');};
  if (!context) return <SafeAreaView style={ui.page}><LoginScreen /></SafeAreaView>;
  return <SafeAreaView style={ui.page}>
    {tab === '修改密码' ? <PasswordChangeScreen force={false} onCancel={()=>setTab('首页')} /> : tab === '个人信息' ? <MyProfileScreen /> : tab === '服务' ? <ServicesScreen /> : tab === '学习' ? <LearningScreen assignmentId={learningAssignmentId} /> : tab === '培训' ? <TrainingScreen sessionId={learningSessionId} /> : tab === '绩效' ? <PerformanceScreen /> : tab === '人才发展' ? <TalentScreen /> : tab === '警告与举报' ? <PeopleRiskScreen /> : tab === '考勤' ? <AttendanceScreen initialSection={attendanceSection} /> : tab === '打卡' ? <TimeClockScreen /> : tab === '工资单' ? <PayrollScreen /> : tab === '证明' ? <CertificatesScreen /> : tab === '消息' ? <NotificationsScreen onNavigate={(target, related) => { setLearningAssignmentId(related?.kind === 'assignment' ? related.id : null); setLearningSessionId(related?.kind === 'session' ? related.id : null); setApprovalBusinessId(related?.kind === 'approvalBusiness' ? related.id : null); setTab(target); }} /> : tab === '我的成本分配' ? <MyCostAllocationsScreen /> : tab === '我的项目' ? <MyVirtualOrganizationsScreen /> : tab === '权限' ? <AuthorizationScreen /> : tab === '岗位标准' ? <JobStandardsScreen /> : tab === 'HC' ? <HeadcountScreen /> : tab === '组织' ? <OrganizationScreen /> : tab === '任职' ? <EmploymentScreen /> : tab === '审批' ? <ApprovalScreen initialBusinessId={approvalBusinessId} /> : <ScrollView contentContainerStyle={ui.content}>
      <Text style={ui.subtitle}>{t(locale, 'home.self_service')}</Text><Text style={ui.title}>{t(locale, 'home.greeting', { name: context.user.displayName })}</Text><Text style={ui.subtitle}>{formatDate(locale, new Date(), { dateStyle: 'full' })}</Text><Action title={t(locale, 'home.change_language')} secondary onPress={async()=>{const next=locale==='pt-BR'?'zh-CN':'pt-BR';try{await api?.request('/me/preferences',{method:'PUT',body:JSON.stringify({uiLocale:next})});setLocale(next);}catch{Alert.alert(t(locale, 'home.language_error_title'), t(locale, 'home.language_save_failed'));}}} />
      {context.permissionCodes.includes('attendance.punch')&&<Action title={t(locale, 'nav.time_clock')} onPress={()=>setTab('打卡')} />}
      <View style={ui.row}><Action title={t(locale, 'attendance.punch_in')} onPress={() => openAttendance()} /><Action title={t(locale, 'attendance.punch_out')} secondary onPress={() => openAttendance()} /></View>
      {context.permissionCodes.includes('notifications.read_self')&&<Action title={t(locale, 'nav.notifications')} secondary onPress={()=>setTab('消息')} />}
      <Text style={ui.section}>{t(locale, 'home.quick_actions')}</Text><View style={ui.row}>{([[t(locale, 'attendance.records_tab'), 'records'], [t(locale, 'attendance.leave_tab'), 'leave'], [t(locale, 'attendance.correction_tab'), 'correction']] as [string, 'records' | 'leave' | 'correction'][]).map(([title, section]) => <Action key={section} title={title} secondary onPress={() => openAttendance(section)} />)}{context.permissionCodes.includes('learning.read')&&<Action title={t(locale, 'nav.learning')} secondary onPress={()=>setTab('学习')} />}{context.permissionCodes.includes('training.read')&&<Action title={t(locale, 'nav.training')} secondary onPress={()=>setTab('培训')} />}{context.permissionCodes.includes('performance.read_self')&&<Action title={t(locale, 'nav.performance')} secondary onPress={()=>setTab('绩效')} />}{context.permissionCodes.includes('talent.read_self')&&<Action title={t(locale, 'nav.talent')} secondary onPress={()=>setTab('人才发展')} />}{context.permissionCodes.includes('payroll.read_self')&&<Action title={t(locale, 'nav.payroll')} secondary onPress={()=>setTab('工资单')} />}{context.permissionCodes.some(permission=>permission.startsWith('certificates.'))&&<Action title={t(locale, 'home.certificate_request')} secondary onPress={()=>setTab('证明')} />}{context.permissionCodes.some(p=>['warning.read_self','report.submit'].includes(p))&&<Action title={t(locale, 'nav.people_risk')} secondary onPress={()=>setTab('警告与举报')} />}</View>
      {context.permissionCodes.some(p=>['services.read_self','services.create_self'].includes(p))&&<Action title={t(locale, 'nav.services')} secondary onPress={()=>setTab('服务')} />}
      <Text style={ui.section}>{t(locale, 'home.organization_work')}</Text><Action title={t(locale, 'home.hc_request')} onPress={() => setTab('HC')} /><Action title={t(locale, 'home.org_directory')} onPress={() => setTab('组织')} /><Action title={t(locale, 'nav.my_cost_allocations')} secondary onPress={() => setTab('我的成本分配')} /><Action title={t(locale, 'nav.my_projects')} secondary onPress={() => setTab('我的项目')} /><Action title={t(locale, 'home.employment')} secondary onPress={() => setTab('任职')} /><Action title={t(locale, 'home.approval_tasks')} secondary onPress={() => setTab('审批')} />
      <View style={ui.card}><Text style={ui.label}>{t(locale, 'home.account_permissions')}</Text><Action title={t(locale, 'home.personal_data')} secondary onPress={()=>setTab('个人信息')} /><Text style={ui.subtitle}>{t(locale, 'home.permissions_help')}</Text><Action title={t(locale, 'home.permission_sources')} secondary onPress={() => setTab('权限')} /><Action title={t(locale, 'home.refresh_permissions')} secondary onPress={() => refreshContext().catch(error => Alert.alert(t(locale, 'attendance.operation_failed'), error.message))} /><Action title={t(locale, 'nav.change_password')} secondary onPress={()=>setTab('修改密码')} /><Action title={t(locale, 'nav.logout')} secondary onPress={() => { setTab('首页'); logout(); }} /></View>
    </ScrollView>}
    <View style={styles.tabs}>{tabs.map(item => <Pressable key={item} accessibilityRole="tab" accessibilityLabel={t(locale, tabLabels[item])} accessibilityState={{ selected: tab === item }} onPress={() => setTab(item)} style={styles.tab}><Text style={{ color: tab === item ? '#4f46e5' : '#64748b', fontWeight: tab === item ? '700' : '400' }}>{t(locale, tabLabels[item])}</Text></Pressable>)}</View>
  </SafeAreaView>;
}
const styles = StyleSheet.create({ tabs: { flexDirection: 'row', backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#e5e9f2' }, tab: { flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center' } });
