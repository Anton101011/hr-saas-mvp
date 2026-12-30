// Titles are translation keys (packages/i18n catalogs, nav.*): every menu, tab and breadcrumb renders them through t(locale, titleKey).
export const organizationRoutes=[
 {path:'/org/overview',titleKey:'nav.org_overview',permission:'organization.read'},
 {path:'/org/panorama',titleKey:'nav.org_panorama',permission:'organization.read'},
 {path:'/org/departments',titleKey:'nav.org_departments',permission:'organization.read'},
 {path:'/org/positions',titleKey:'nav.org_positions',permission:'organization.read'},
 {path:'/org/settings',titleKey:'nav.org_settings',permission:'organization.read'},
 {path:'/org/standards',titleKey:'nav.org_standards',permission:'organization.read'},
 {path:'/org/planning',titleKey:'nav.org_planning',permission:'organization.read'},
] as const;
export const workspaceRoutes=[
 {path:'/people',titleKey:'nav.people',permissions:['employees.read','employees.create']},
 {path:'/recruiting',titleKey:'nav.recruiting',permissions:['recruiting.read','recruiting.create','recruiting.update','recruiting.offer']},
 {path:'/hc',titleKey:'nav.hc',permissions:['hc.read']},
 {path:'/cost-centers',titleKey:'nav.cost_centers',permissions:['organization.read']},
 {path:'/approvals',titleKey:'nav.approvals',permissions:['workflows.tasks.read_self']},
 {path:'/approval-settings',titleKey:'nav.approval_settings',permissions:['workflows.templates.read']},
 {path:'/roles',titleKey:'nav.roles',permissions:['rbac.roles.read','rbac.users.read']},
 {path:'/attendance',titleKey:'nav.attendance',permissions:['attendance.read','attendance.punch','attendance.correct','leave.read','leave.create','organization.update']},
 {path:'/time',titleKey:'nav.time_clock',permissions:['attendance.punch','attendance.read','attendance.manage','attendance.adjust','attendance.close_period','attendance.export','attendance.approve_overtime']},
 {path:'/payroll',titleKey:'nav.payroll',permissions:['payroll.import','payroll.publish','payroll.read_self','payroll.salary_change']},
 {path:'/certificates',titleKey:'nav.certificates',permissions:['certificates.read_self','certificates.request_self','certificates.manage']},
 {path:'/learning',titleKey:'nav.learning',permissions:['learning.read','learning.assign']},
 {path:'/training',titleKey:'nav.training',permissions:['training.read','training.manage','training.enroll_self','training.attendance_manage','training.feedback_self']},
 {path:'/performance',titleKey:'nav.performance',permissions:['performance.manage','performance.read','performance.read_self','performance.review','performance.self_assess','performance.respond_self']},
 {path:'/talent',titleKey:'nav.talent',permissions:['talent.read_self','talent.manage','talent.nominate','talent.review']},
 {path:'/people-risk',titleKey:'nav.people_risk',permissions:['warning.read_self','warning.read','warning.manage','report.submit','report.handle','report.identity']},
 {path:'/blacklist',titleKey:'nav.blacklist',permissions:['blacklist.read','blacklist.manage']},
 {path:'/services',titleKey:'nav.services',permissions:['services.read_self','services.create_self','services.manage']},
 {path:'/audit',titleKey:'nav.audit',permissions:['audit.read']},
 {path:'/notifications',titleKey:'nav.notifications',permissions:['notifications.read_self']},
] as const;
export function routeMetadata(pathname:string){return [...organizationRoutes,...workspaceRoutes].find(item=>item.path===pathname);}
export function sidebarSelection(pathname:string){return {selectedKeys:routeMetadata(pathname)?[pathname]:[],openKeys:pathname.startsWith('/org/')?['organization']:[]};}

export function defaultWorkspacePath(can:(permission:string)=>boolean):string|null {
 return can('organization.read')?'/org/overview':workspaceRoutes.find(route=>route.permissions.some(can))?.path??null;
}
