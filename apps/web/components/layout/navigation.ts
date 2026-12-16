export const organizationRoutes=[
 {path:'/org/overview',title:'架构总览',permission:'organization.read'},
 {path:'/org/panorama',title:'组织全景图',permission:'organization.read'},
 {path:'/org/departments',title:'部门管理',permission:'organization.read'},
 {path:'/org/positions',title:'岗位与编制',permission:'organization.read'},
 {path:'/org/settings',title:'架构设置',permission:'organization.read'},
 {path:'/org/standards',title:'岗位标准',permission:'organization.read'},
 {path:'/org/planning',title:'组织与编制规划',permission:'organization.read'},
] as const;
export const workspaceRoutes=[
 {path:'/people',title:'员工档案',permissions:['employees.read','employees.create']},
 {path:'/recruiting',title:'招聘与录用',permissions:['recruiting.read','recruiting.create','recruiting.update','recruiting.offer']},
 {path:'/hc',title:'HC 与预算',permissions:['hc.read']},
 {path:'/cost-centers',title:'成本中心',permissions:['organization.read']},
 {path:'/approvals',title:'审批中心',permissions:['workflows.tasks.read_self']},
 {path:'/approval-settings',title:'审批配置',permissions:['workflows.templates.read']},
 {path:'/roles',title:'角色与授权',permissions:['rbac.roles.read','rbac.users.read']},
 {path:'/attendance',title:'考勤与假期',permissions:['attendance.read','attendance.punch','attendance.correct','leave.read','leave.create','organization.update']},
 {path:'/time',title:'电子打卡（REP-P）',permissions:['attendance.punch','attendance.read','attendance.manage','attendance.adjust','attendance.close_period','attendance.export','attendance.approve_overtime']},
 {path:'/payroll',title:'薪酬结果',permissions:['payroll.import','payroll.publish','payroll.read_self','payroll.salary_change']},
 {path:'/certificates',title:'工资与在职证明',permissions:['certificates.read_self','certificates.request_self','certificates.manage']},
 {path:'/learning',title:'学习计划',permissions:['learning.read','learning.assign']},
 {path:'/training',title:'培训课程',permissions:['training.read','training.manage','training.enroll_self','training.attendance_manage','training.feedback_self']},
 {path:'/performance',title:'绩效评审',permissions:['performance.manage','performance.read','performance.read_self','performance.review','performance.self_assess','performance.respond_self']},
 {path:'/talent',title:'人才发展',permissions:['talent.read_self','talent.manage','talent.nominate','talent.review']},
 {path:'/people-risk',title:'警告与保密举报',permissions:['warning.read_self','warning.read','warning.manage','report.submit','report.handle','report.identity']},
 {path:'/blacklist',title:'黑名单',permissions:['blacklist.read','blacklist.manage']},
 {path:'/services',title:'员工服务',permissions:['services.read_self','services.create_self','services.manage']},
 {path:'/audit',title:'审计日志',permissions:['audit.read']},
 {path:'/notifications',title:'消息中心',permissions:['notifications.read_self']},
] as const;
export function routeMetadata(pathname:string){return [...organizationRoutes,...workspaceRoutes].find(item=>item.path===pathname);}
export function sidebarSelection(pathname:string){return {selectedKeys:routeMetadata(pathname)?[pathname]:[],openKeys:pathname.startsWith('/org/')?['organization']:[]};}

export function defaultWorkspacePath(can:(permission:string)=>boolean):string|null {
 return can('organization.read')?'/org/overview':workspaceRoutes.find(route=>route.permissions.some(can))?.path??null;
}
