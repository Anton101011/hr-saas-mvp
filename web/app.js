const ROLE_LABELS = {
  admin: 'Workspace admin',
  hr: 'HR administrator',
  manager: 'People manager',
  approver: 'Department approver',
  employee: 'Employee',
};

const STATUS_LABELS = {
  DRAFT: '草稿', PENDING: '待审批', APPROVED: '已批准', REJECTED: '已驳回', WITHDRAWN: '已撤回',
  OPEN: '招聘中', RESERVED: 'Offer 已预占', FILLED: '已满编', CLOSED: '已关闭',
  PRE_ONBOARDING: '待入职', ACTIVE: '在职', SUSPENDED: '停职', PENDING_EXIT: '待离职', SEPARATED: '已离职', CANCELLED: '已取消',
  BLACKLIST_ACTIVE: '生效中', BLACKLIST_REVOKED: '已撤销', BLACKLIST_EXPIRED: '已过期',
  IN_PROGRESS: '处理中', WAITING_EMPLOYEE: '待员工补充', RESOLVED: '已解决',
  SENT: '已发出', ACCEPTED: '已接受', DECLINED: '已拒绝', EXPIRED: '已过期',
  VALIDATED: '校验通过', PUBLISHED: '已发布',
};

const SEPARATION_TYPE_LABELS = {
  VOLUNTARY: '主动离职', INVOLUNTARY: '非主动离职', OTHER: '其他',
};

const PAGE_LABELS = { overview: '概览', hc: 'HC 与预算', hiring: '招聘与 Offer', people: '员工', organization: '组织架构', approvals: '审批中心', attendance: '考勤与假期', payroll: '工资单', salary: '调薪审批', 'service-center': '员工服务中心', messages: '消息中心', blacklist: '黑名单', roles: '用户与权限' };
const actorKey = 'northstar-demo-user';
const state = { view: 'overview', bootstrap: null, summary: null, hcRequests: [], offers: [], employees: [], leaves: [], punches: [], batches: [], payslips: [], salaryChanges: [], messages: [], blacklist: [], serviceRequests: [], roles: null, selectedRole: 'employee' };
const pageContent = document.querySelector('#page-content');
const modal = document.querySelector('#modal');
const modalContent = document.querySelector('#modal-content');

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

function currentActorId() {
  return localStorage.getItem(actorKey) || 'u-hr';
}

async function api(path, options = {}) {
  const headers = { 'X-Demo-User-ID': currentActorId(), ...(options.headers || {}) };
  if (!(options.body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, {
    ...options,
    headers,
  });
  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json') ? await response.json() : null;
  if (!response.ok) {
    const detail = payload?.detail;
    const message = typeof detail === 'string' ? detail : detail?.errors ? detail.errors.join('；') : JSON.stringify(detail || `Request failed (${response.status})`);
    throw new Error(message);
  }
  return payload;
}

function moneylessCount(value) {
  return new Intl.NumberFormat('en-US').format(Number(value || 0));
}

function dateLabel(value) {
  if (!value) return '—';
  const parsed = new Date(`${value.slice(0, 10)}T00:00:00`);
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' }).format(parsed);
}

function timeAgo(value) {
  if (!value) return '';
  const date = new Date(value);
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date);
}

function statusPill(status) {
  const label = STATUS_LABELS[status] || status;
  return `<span class="status-pill status-${escapeHtml(status.toLowerCase())}">${escapeHtml(label)}</span>`;
}

function initials(name = '') {
  return name.trim().split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase();
}

function toast(message, isError = false) {
  const region = document.querySelector('#toast-region');
  const item = document.createElement('div');
  item.className = `toast${isError ? ' error' : ''}`;
  item.textContent = message;
  region.append(item);
  window.setTimeout(() => item.remove(), 3600);
}

function openModal(content) {
  modalContent.innerHTML = content;
  modal.showModal();
}

function closeModal() {
  modal.close();
  modalContent.innerHTML = '';
}

async function refresh() {
  const bootstrap = await api('/api/bootstrap');
  const isHR = ['hr', 'admin'].includes(bootstrap.current_user.role);
  const canReviewSalary = ['hr', 'admin', 'manager', 'approver'].includes(bootstrap.current_user.role);
  const permissions = new Set(bootstrap.permissions || []);
  const [summary, hcRequests, offers, employees, leaves, punches, payslips, messages, batches, salaryChanges, roles, blacklist, serviceRequests] = await Promise.all([
    api('/api/summary'), permissions.has('hc.view') || permissions.has('hc.create') || permissions.has('hc.approve') ? api('/api/hc-requests') : Promise.resolve([]),
    isHR && permissions.has('recruitment.view') ? api('/api/offers') : Promise.resolve([]),
    permissions.has('people.view') ? api('/api/employees') : Promise.resolve([]),
    permissions.has('leave.view') || permissions.has('leave.create') || permissions.has('leave.approve') ? api('/api/leave-requests') : Promise.resolve([]),
    permissions.has('attendance.view') || permissions.has('attendance.create') ? api('/api/attendance/punches') : Promise.resolve([]),
    permissions.has('payslip.self') ? api('/api/my/payslips') : Promise.resolve([]),
    permissions.has('messages.view') ? api('/api/messages') : Promise.resolve([]),
    isHR && permissions.has('payroll.manage') ? api('/api/payroll-batches') : Promise.resolve([]),
    canReviewSalary && (permissions.has('salary.view') || permissions.has('salary.create') || permissions.has('salary.approve')) ? api('/api/salary-changes') : Promise.resolve([]),
    bootstrap.current_user.role === 'admin' ? api('/api/roles') : Promise.resolve(null),
    permissions.has('blacklist.view') ? api('/api/blacklist') : Promise.resolve([]),
    permissions.has('helpdesk.view') ? api('/api/service-requests') : Promise.resolve([]),
  ]);
  Object.assign(state, { bootstrap, summary, hcRequests, offers, employees, leaves, punches, batches, payslips, salaryChanges, messages, roles, blacklist, serviceRequests });
  syncActorControl();
  render();
}

function syncActorControl() {
  const select = document.querySelector('#user-switcher');
  const actorId = currentActorId();
  select.innerHTML = state.bootstrap.users.map(user =>
    `<option value="${escapeHtml(user.id)}" ${user.id === actorId ? 'selected' : ''}>${escapeHtml(user.display_name)} · ${escapeHtml(user.role_name || ROLE_LABELS[user.role])}</option>`
  ).join('');
  const actor = state.bootstrap.current_user;
  document.querySelector('#sidebar-user-name').textContent = actor.display_name;
  document.querySelector('#sidebar-user-role').textContent = state.bootstrap.active_role_name || ROLE_LABELS[actor.role];
  document.querySelector('#sidebar-avatar').textContent = initials(actor.display_name);
  document.querySelector('#top-avatar').textContent = initials(actor.display_name);
  document.querySelector('#hc-nav-count').textContent = state.hcRequests.filter(request => request.approval_status === 'PENDING').length || '';
  document.querySelector('#approval-nav-count').textContent = pendingApprovals().length || '';
}

function render() {
  const allowedPages = {
    overview: ['dashboard.view'], hc: ['hc.view', 'hc.create'], hiring: ['recruitment.view', 'recruitment.manage'],
    people: ['people.view', 'people.manage'], organization: ['organization.view'], approvals: ['hc.approve', 'leave.approve', 'salary.approve'],
    attendance: ['attendance.view', 'leave.view'], payroll: ['payroll.manage', 'payslip.self'],
    salary: ['salary.view', 'salary.create', 'salary.approve'], messages: ['messages.view'],
    blacklist: ['blacklist.view'], 'service-center': ['helpdesk.view'], roles: ['roles.manage'],
  };
  const permissions = new Set(state.bootstrap?.permissions || []);
  document.querySelectorAll('.nav-item[data-view]').forEach(button => {
    const allowed = (allowedPages[button.dataset.view] || []).some(code => permissions.has(code));
    button.hidden = !allowed;
  });
  if (!(allowedPages[state.view] || []).some(code => permissions.has(code))) state.view = 'overview';
  document.querySelector('#page-crumb').textContent = PAGE_LABELS[state.view];
  document.querySelectorAll('.nav-item[data-view]').forEach(button => button.classList.toggle('active', button.dataset.view === state.view));
  const pages = { overview: renderOverview, hc: renderHC, hiring: renderHiring, people: renderPeople, organization: renderOrganization, approvals: renderApprovals, attendance: renderAttendance, payroll: renderPayroll, salary: renderSalary, 'service-center': renderServiceCenter, messages: renderMessages, blacklist: renderBlacklist, roles: renderRoles };
  pageContent.innerHTML = pages[state.view]();
  bindPageActions();
}

function pageHeading(title, subtitle, action = '') {
  const date = new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
  return `<div class="page-heading"><div><div class="eyebrow">PEOPLE OPERATIONS</div><h1>${title}</h1><p>${subtitle}</p></div><div class="heading-date">${date}</div>${action}</div>`;
}

function metricCard(label, value, symbol, subtext, tone = '') {
  return `<section class="metric-card"><div class="metric-top"><span>${label}</span><span class="metric-symbol ${tone}">${symbol}</span></div><div class="metric-value">${moneylessCount(value)}</div><div class="metric-sub">${subtext}</div></section>`;
}

function budgetRows() {
  const budgets = state.bootstrap.budgets;
  if (!budgets.length) return '<div class="empty-state">还没有配置 HC 预算</div>';
  return budgets.map(budget => {
    const filled = budget.active_count + budget.pre_onboarding_count + budget.open_hc_count;
    const percentage = budget.planned_count ? Math.min(100, Math.round(filled / budget.planned_count * 100)) : 0;
    const remaining = budget.available_count;
    return `<div class="budget-row"><div class="budget-meta"><div class="budget-name"><strong>${escapeHtml(budget.department_name)}</strong><small>${escapeHtml(budget.position_title)}</small></div><div class="budget-number"><strong>${remaining}</strong> / ${budget.planned_count} 可用</div></div><div class="progress-track"><div class="progress-fill ${percentage > 85 ? 'warn' : ''}" style="width:${percentage}%"></div></div><div class="budget-legend"><span><i class="legend-dot"></i>${filled} 已使用/预留</span><span><i class="legend-dot gray"></i>${remaining} 可申请</span></div></div>`;
  }).join('');
}

function canApprove(request) {
  const actor = state.bootstrap.current_user;
  return actor.id === request.approver_user_id || ['hr', 'admin'].includes(actor.role);
}

function recentTasks() {
  const actor = state.bootstrap.current_user;
  const tasks = state.hcRequests.filter(request => request.approval_status === 'PENDING' && canApprove(request)).slice(0, 4);
  if (!tasks.length) return '<div class="empty-state"><div class="empty-icon">✓</div>当前没有待处理的 HC 审批</div>';
  return tasks.map(request => `<div class="task-row"><span class="task-avatar">HC</span><span class="task-copy"><strong>${escapeHtml(request.department_name)} · ${escapeHtml(request.position_title)}</strong><small>${escapeHtml(request.requester_name)} · ${request.requested_count} 人 · ${dateLabel(request.needed_by)}</small></span><button class="task-arrow" data-open-hc="${escapeHtml(request.id)}" aria-label="查看 HC 审批">›</button></div>`).join('');
}

function recentActivity() {
  const events = [
    ...state.hcRequests.map(item => ({ label: `${item.request_no} · ${STATUS_LABELS[item.approval_status]}`, name: item.requester_name, time: item.created_at, symbol: 'H' })),
    ...state.offers.map(item => ({ label: `Offer ${STATUS_LABELS[item.status] || item.status}`, name: item.full_name, time: item.created_at, symbol: 'O' })),
  ].sort((a, b) => new Date(b.time) - new Date(a.time)).slice(0, 4);
  if (!events.length) return '<div class="empty-state">新的业务动态会显示在这里</div>';
  return events.map(event => `<div class="activity-item"><span class="activity-dot">${event.symbol}</span><div class="activity-copy"><p><strong>${escapeHtml(event.name)}</strong> · ${escapeHtml(event.label)}</p><time>${timeAgo(event.time)}</time></div></div>`).join('');
}

function renderOverview() {
  const summary = state.summary;
  return `${pageHeading(`Good morning, ${escapeHtml(state.bootstrap.current_user.display_name.split(' ')[0])}`, '这里是你的人事运营概览。今天一切进展如何？')}
    <div class="metric-grid">
      ${metricCard('待处理审批', summary.pending_approvals, '◷', 'HC 申请等待处理')}
      ${metricCard('在职员工', summary.active_employees, '♙', '来自当前组织架构')}
      ${metricCard('待入职', summary.pre_onboarding, '↗', '已接受 Offer 的候选人')}
      ${metricCard('可申请 HC', summary.available_hc, '▦', '当前预算剩余名额')}
    </div>
    <div class="content-grid">
      <section class="panel"><div class="panel-header"><div><h2 class="panel-title">HC 预算概况</h2><p class="panel-caption">计划编制与当前占用情况</p></div><button class="text-link" data-go="hc">查看全部 <span>→</span></button></div><div class="budget-list">${budgetRows()}</div></section>
      <section class="panel"><div class="panel-header"><div><h2 class="panel-title">我的待办</h2><p class="panel-caption">分配给当前演示身份的审批</p></div><button class="text-link" data-go="hc">全部待办 <span>→</span></button></div><div class="task-list">${recentTasks()}</div></section>
    </div>
    <section class="panel panel-full"><div class="panel-header"><div><h2 class="panel-title">最近动态</h2><p class="panel-caption">HC 申请与 Offer 状态变更</p></div><span class="heading-date">实时更新</span></div><div class="activity-list">${recentActivity()}</div></section>`;
}

function hcRows(requests) {
  if (!requests.length) return '<tr><td colspan="7"><div class="empty-state"><div class="empty-icon">▦</div>还没有 HC 申请。创建一条申请，开始你的编制流程。</div></td></tr>';
  return requests.map(request => {
    const actions = request.approval_status === 'PENDING' && canApprove(request)
      ? `<button class="table-action" data-open-hc="${escapeHtml(request.id)}">处理</button>`
      : `<button class="table-action" data-open-hc="${escapeHtml(request.id)}">查看</button>`;
    return `<tr>
      <td><span class="request-id">${escapeHtml(request.request_no)}</span><span class="cell-secondary">${dateLabel(request.created_at)}</span></td>
      <td><span class="cell-primary">${escapeHtml(request.department_name)}</span><span class="cell-secondary">${escapeHtml(request.position_title)}</span></td>
      <td><span class="cell-primary">${request.requested_count}</span></td>
      <td>${escapeHtml(request.requester_name)}</td>
      <td>${dateLabel(request.needed_by)}</td>
      <td>${statusPill(request.approval_status)}</td>
      <td>${actions}</td>
    </tr>`;
  }).join('');
}

function renderHC() {
  const pending = state.hcRequests.filter(request => request.approval_status === 'PENDING').length;
  const approved = state.hcRequests.filter(request => request.approval_status === 'APPROVED').length;
  const action = `<button class="primary-button" data-new-hc><span class="button-plus">+</span> 新建 HC 申请</button>`;
  return `${pageHeading('HC 与预算', '管理团队编制需求、预算余量与审批进度。', action)}
    <div class="metric-grid">
      ${metricCard('HC 预算总量', state.bootstrap.budgets.reduce((sum, item) => sum + item.planned_count, 0), '▦', '按部门与职位配置')}
      ${metricCard('可申请名额', state.summary.available_hc, '＋', '不含在职与已预留 HC')}
      ${metricCard('待审批', pending, '◷', '需要审批人处理')}
      ${metricCard('已批准申请', approved, '✓', '可关联候选人与 Offer')}
    </div>
    <section class="panel panel-full"><div class="panel-header"><div><h2 class="panel-title">HC 申请</h2><p class="panel-caption">所有编制需求与当前审批状态</p></div></div>
      <div class="table-toolbar"><div class="filter-group"><input class="search-input" id="hc-search" type="search" placeholder="搜索编号、部门或职位"><select class="filter-select" id="hc-status-filter"><option value="">全部状态</option><option value="PENDING">待审批</option><option value="APPROVED">已批准</option><option value="REJECTED">已驳回</option><option value="WITHDRAWN">已撤回</option></select></div><span class="heading-date">${state.hcRequests.length} 条申请</span></div>
      <div class="table-wrap"><table><thead><tr><th>申请编号</th><th>部门 / 职位</th><th>人数</th><th>申请人</th><th>需求日期</th><th>状态</th><th>操作</th></tr></thead><tbody id="hc-table-body">${hcRows(state.hcRequests)}</tbody></table></div>
    </section>
    <p class="subtle-note">已批准但尚未填补的 HC 会占用可用预算。Offer 被接受时预占一个名额，员工到岗后转换为在职人数。</p>`;
}

function offerRows(offers) {
  if (!offers.length) return '<tr><td colspan="6"><div class="empty-state"><div class="empty-icon">♧</div>还没有候选人或 Offer 记录。</div></td></tr>';
  return offers.map(offer => {
    let action = `<button class="table-action" data-offer-status="${escapeHtml(offer.id)}" data-status="ACCEPTED">接受</button>`;
    if (offer.status !== 'SENT') action = offer.employee_id ? `<button class="table-action" data-go="people">查看员工</button>` : '—';
    else action += ` <button class="row-more" data-offer-status="${escapeHtml(offer.id)}" data-status="DECLINED" aria-label="拒绝 Offer">···</button>`;
    return `<tr><td><span class="table-person"><span class="avatar">${initials(offer.full_name)}</span><strong>${escapeHtml(offer.full_name)}</strong></span></td><td><span class="cell-primary">${escapeHtml(offer.position_title)}</span><span class="cell-secondary">${escapeHtml(offer.department_name)}</span></td><td>${escapeHtml(offer.request_no)}</td><td>${dateLabel(offer.planned_hire_date)}</td><td>${statusPill(offer.status)}</td><td>${action}</td></tr>`;
  }).join('');
}

function renderHiring() {
  const action = `<button class="primary-button" data-new-offer><span class="button-plus">+</span> 记录 Offer</button>`;
  const openHC = state.hcRequests.filter(item => item.approval_status === 'APPROVED' && item.remaining_count > 0);
  return `${pageHeading('招聘与 Offer', '跟踪候选人 Offer 状态，并将接受者转为待入职员工。', action)}
    <div class="metric-grid">
      ${metricCard('招聘中 HC', state.hcRequests.filter(item => ['OPEN', 'RESERVED'].includes(item.recruitment_status)).length, '▦', '仍有可招聘或已预占名额')}
      ${metricCard('已发 Offer', state.offers.filter(item => item.status === 'SENT').length, '↗', '等待候选人反馈')}
      ${metricCard('待入职', state.employees.filter(item => item.status === 'PRE_ONBOARDING').length, '♙', '接受 Offer，等待到岗')}
      ${metricCard('本月已入职', state.employees.filter(item => item.status === 'ACTIVE').length, '✓', '演示环境在职员工')}
    </div>
    <section class="panel panel-full"><div class="panel-header"><div><h2 class="panel-title">候选人与 Offer</h2><p class="panel-caption">MVP 只记录候选人基本信息和 Offer 状态，不包含完整 ATS。</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>候选人</th><th>职位</th><th>关联 HC</th><th>拟入职日期</th><th>Offer 状态</th><th>操作</th></tr></thead><tbody>${offerRows(state.offers)}</tbody></table></div>
    </section>
    ${openHC.length ? '' : '<p class="subtle-note">当前没有可关联的已批准 HC；请先提交并批准一条 HC 申请。</p>'}`;
}

function employeeRows(employees) {
  if (!employees.length) return '<tr><td colspan="6"><div class="empty-state">暂无员工记录</div></td></tr>';
  return employees.map(employee => {
    const hr = ['hr', 'admin'].includes(state.bootstrap.current_user.role);
    const action = employee.status === 'PRE_ONBOARDING'
      ? `<button class="table-action" data-arrival="${escapeHtml(employee.id)}">确认到岗</button>`
      : employee.status === 'ACTIVE' && hr
        ? `<button class="table-action" data-transfer="${escapeHtml(employee.id)}">转岗</button> <button class="table-action" data-separation="${escapeHtml(employee.id)}">办理离职</button> <button class="table-action" data-employee-history="${escapeHtml(employee.id)}">记录</button>`
        : hr
          ? `<button class="table-action" data-employee-history="${escapeHtml(employee.id)}">变更记录</button>`
        : '—';
    return `<tr><td><span class="table-person"><span class="avatar avatar-indigo">${initials(employee.full_name)}</span><span><strong>${escapeHtml(employee.full_name)}</strong><span class="cell-secondary">${escapeHtml(employee.employee_no)}</span></span></span></td><td>${escapeHtml(employee.department_name)}</td><td>${escapeHtml(employee.position_title)}</td><td>${escapeHtml(employee.supervisor_name || '—')}</td><td>${statusPill(employee.status)}</td><td>${action}</td></tr>`;
  }).join('');
}

function renderPeople() {
  const preOnboarding = state.employees.filter(employee => employee.status === 'PRE_ONBOARDING').length;
  return `${pageHeading('员工', '查看员工档案与组织归属，完成待入职人员到岗确认。')}
    <div class="metric-grid">
      ${metricCard('员工总数', state.employees.filter(item => item.status !== 'CANCELLED').length, '♙', '包含待入职人员')}
      ${metricCard('在职', state.employees.filter(item => item.status === 'ACTIVE').length, '✓', '当前在职档案')}
      ${metricCard('待入职', preOnboarding, '↗', '来自已接受的 Offer')}
      ${metricCard('已离职', state.employees.filter(item => item.status === 'SEPARATED').length, '↘', '保留历史记录')}
    </div>
    <section class="panel panel-full"><div class="panel-header"><div><h2 class="panel-title">员工名册</h2><p class="panel-caption">员工档案与当前组织关系</p></div></div>
      <div class="table-toolbar"><div class="filter-group"><input class="search-input" id="employee-search" type="search" placeholder="搜索姓名、工号、部门"></div><span class="heading-date">${state.employees.length} 人</span></div>
      <div class="table-wrap"><table><thead><tr><th>员工</th><th>部门</th><th>职位</th><th>直属上级</th><th>状态</th><th>操作</th></tr></thead><tbody id="employee-table-body">${employeeRows(state.employees)}</tbody></table></div>
    </section>`;
}

function organizationTypeLabel(type) {
  return ({ GROUP: '集团', COMPANY: '公司', BUSINESS_UNIT: 'BU / 事业部', BUSINESS_DIVISION: '业务部门', DEPARTMENT: '部门', TEAM: '小组', OTHER: '其他组织' })[type] || type;
}

function currentOrganizationNodes() {
  const b = state.bootstrap;
  const counts = new Map((b.organization_counts || []).map(row => [row.department_id, row.count]));
  const metadata = new Map((b.organization_metadata || []).map(row => [row.org_id, row]));
  const nodes = [...b.companies.map(c => ({id:c.id,parentId:null,name:c.name,code:c.code,type:c.org_type,directCount:0})), ...b.departments.map(d => ({id:d.id,parentId:d.parent_id || d.company_id,name:d.name,code:d.code,type:d.unit_type,directCount:counts.get(d.id)||0}))];
  const byId = new Map(nodes.map(n => [n.id,n]));
  for (const node of nodes) {
    const m = metadata.get(node.id) || {};
    node.costCenter = m.cost_center_code ? `${m.cost_center_code} · ${m.cost_center_name}` : '';
    node.leaders = [m.primary_name ? `正职 ${m.primary_name}` : '', m.acting_name ? `代理 ${m.acting_name}` : ''].filter(Boolean).join(' / ');
    node.subtreeCount = 0;
  }
  for (const node of nodes) { let cur=node;const seen=new Set();while(cur&&!seen.has(cur.id)){seen.add(cur.id);cur.subtreeCount += node.directCount;cur=byId.get(cur.parentId);} }
  return nodes;
}

function renderOrganization() {
  const nodes = currentOrganizationNodes();
  const canManage = state.bootstrap.permissions.includes('organization.manage');
  return `${pageHeading('组织架构', '公司 → BU → 多级部门 · 正职 / 代理 · 成本归属', canManage ? '<button class="primary-button" data-new-org-unit>＋ 新增组织单元</button>' : '')}
    <div class="org-summary"><span><strong>${nodes.length}</strong> 个组织单元</span><span><strong>${nodes.reduce((sum,n)=>sum+n.directCount,0)}</strong> 人 · 在职 + 停职 + 待离职</span><span>已离职与待入职不计入</span></div>
    <section class="org-tree-panel" id="organization-viewer"></section>
    <section class="panel" style="margin-top:24px"><div class="table-wrap"><table><thead><tr><th>组织 / 编码</th><th>成本中心</th><th>正职 / 代理</th><th>直属 / 含下级</th><th>操作</th></tr></thead><tbody>${nodes.map(n=>`<tr><td>${escapeHtml(n.name)}<small style="display:block">${escapeHtml(n.code)}</small></td><td>${escapeHtml(n.costCenter||'未配置')}</td><td>${escapeHtml(n.leaders||'未配置')}</td><td>${n.directCount} / ${n.subtreeCount} 人</td><td>${canManage?`<button class="secondary-button" data-org-metadata="${escapeHtml(n.id)}">维护</button>`:'—'}</td></tr>`).join('')}</tbody></table></div></section>`;
}

async function openOrgMetadata(orgId) {
  const meta=(state.bootstrap.organization_metadata||[]).find(m=>m.org_id===orgId)||{};
  const node=currentOrganizationNodes().find(n=>n.id===orgId);
  const employees=state.employees.filter(e=>['ACTIVE','PENDING_EXIT'].includes(e.status));
  const options=value=>'<option value="">未配置</option>'+employees.map(e=>`<option value="${escapeHtml(e.id)}" ${e.id===value?'selected':''}>${escapeHtml(e.full_name)}</option>`).join('');
  const localDate=value=>{if(!value)return '';const date=new Date(value);return new Date(date-date.getTimezoneOffset()*60000).toISOString().slice(0,16);};
  openModal(`<div class="modal-header"><h2>维护 · ${escapeHtml(node.name)}</h2><button class="modal-close" data-modal-close aria-label="关闭">×</button></div><form id="org-metadata-form"><div class="form-grid"><div class="form-field"><label>成本中心编码</label><input name="cost_center_code" maxlength="40" value="${escapeHtml(meta.cost_center_code||'')}"></div><div class="form-field"><label>成本中心名称</label><input name="cost_center_name" maxlength="120" value="${escapeHtml(meta.cost_center_name||'')}"></div><div class="form-field"><label>正职负责人</label><select name="primary_employee_id">${options(meta.primary_employee_id)}</select></div><div class="form-field"><label>代理负责人</label><select name="acting_employee_id">${options(meta.acting_employee_id)}</select></div><div class="form-field"><label>代理开始时间</label><input name="acting_from" type="datetime-local" value="${localDate(meta.acting_from)}"></div><div class="form-field"><label>代理结束时间</label><input name="acting_to" type="datetime-local" value="${localDate(meta.acting_to)}"></div></div><p class="form-hint">负责人按当前可用员工显示；代理必须有有效期，此维护不自动授予权限。</p><div class="modal-actions"><button type="button" class="secondary-button" data-modal-close>取消</button><button type="submit" class="primary-button">保存</button></div></form>`);
  bindModalClose();
  document.querySelector('#org-metadata-form').addEventListener('submit',async event=>{event.preventDefault();const button=event.currentTarget.querySelector('[type=submit]');button.disabled=true;const data=Object.fromEntries(new FormData(event.currentTarget));try{for(const key of ['primary_employee_id','acting_employee_id'])data[key]=data[key]||null;for(const key of ['acting_from','acting_to'])data[key]=data[key]?new Date(data[key]).toISOString():null;await api(`/api/org-units/${orgId}/metadata`,{method:'PATCH',body:JSON.stringify(data)});await refresh();closeModal();toast('组织信息已更新');}catch(error){toast(error.message,true);}finally{button.disabled=false;}});
}

function pendingApprovals() {
  const actor = state.bootstrap.current_user;
  const elevated = ['hr', 'admin'].includes(actor.role);
  const tasks = [];
  for (const request of state.hcRequests) {
    if (request.approval_status === 'PENDING' && (elevated || request.approver_user_id === actor.id)) {
      tasks.push({ type: 'HC_REQUEST', id: request.id, title: 'HC 申请', subtitle: `${request.department_name} · ${request.position_title} · ${request.requested_count} 人`, requester: request.requester_name, created_at: request.created_at });
    }
  }
  for (const request of state.leaves) {
    if (request.status === 'PENDING' && (elevated || request.approver_user_id === actor.id)) {
      tasks.push({ type: 'LEAVE_REQUEST', id: request.id, title: `${request.leave_type_name}申请`, subtitle: `${request.full_name} · ${dateLabel(request.start_at)} – ${dateLabel(request.end_at)}`, requester: request.full_name, created_at: request.created_at });
    }
  }
  for (const change of state.salaryChanges) {
    if (change.status === 'PENDING' && (elevated || change.approver_user_id === actor.id)) {
      tasks.push({ type: 'SALARY_CHANGE', id: change.id, title: '调薪申请', subtitle: `${change.full_name} · ${change.currency} ${change.old_amount} → ${change.new_amount}`, requester: change.requester_name, created_at: change.created_at });
    }
  }
  return tasks.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
}

function renderApprovals() {
  const tasks = pendingApprovals();
  const rows = tasks.length ? tasks.map(task => `<tr><td><span class="cell-primary">${escapeHtml(task.title)}</span><span class="cell-secondary">${escapeHtml(task.id)}</span></td><td><span class="cell-primary">${escapeHtml(task.requester)}</span><span class="cell-secondary">${escapeHtml(task.subtitle)}</span></td><td>${timeAgo(task.created_at)}</td><td>${statusPill('PENDING')}</td><td><button class="table-action" data-open-task="${escapeHtml(task.type)}" data-id="${escapeHtml(task.id)}">查看并处理</button></td></tr>`).join('') : '<tr><td colspan="5"><div class="empty-state"><div class="empty-icon">✓</div>当前没有待处理审批</div></td></tr>';
  return `${pageHeading('审批中心', '集中处理 HC、请假和调薪审批。')}
    <div class="metric-grid">${metricCard('待审批', tasks.length, '◷', '按当前演示身份分配')}${metricCard('HC 申请', tasks.filter(item => item.type === 'HC_REQUEST').length, '▦', '编制与预算')}${metricCard('请假申请', tasks.filter(item => item.type === 'LEAVE_REQUEST').length, '◉', '仅审批记录')}${metricCard('调薪申请', tasks.filter(item => item.type === 'SALARY_CHANGE').length, '↗', '不触发算薪')}</div>
    <section class="panel panel-full"><div class="panel-header"><div><h2 class="panel-title">待我审批</h2><p class="panel-caption">审批结果会记录操作人、时间和审批意见</p></div></div><div class="table-wrap"><table><thead><tr><th>申请类型</th><th>申请摘要</th><th>提交时间</th><th>状态</th><th>操作</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

function renderAttendance() {
  const actor = state.bootstrap.current_user;
  const isEmployee = actor.role === 'employee';
  const punches = state.punches;
  const punchRows = punches.length ? punches.map(item => `<tr><td>${dateLabel(item.server_at)}</td><td><span class="table-person"><span class="avatar">${initials(item.full_name)}</span><strong>${escapeHtml(item.full_name)}</strong></span></td><td>${escapeHtml(item.employee_no)}</td><td>${item.punch_type === 'IN' ? '上班打卡' : '下班打卡'}</td><td>${new Date(item.server_at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</td><td>${escapeHtml(item.department_name)}</td></tr>`).join('') : '<tr><td colspan="6"><div class="empty-state">还没有打卡记录</div></td></tr>';
  const leaveRows = state.leaves.length ? state.leaves.map(item => {
    const canProcess = item.status === 'PENDING' && (actor.id === item.approver_user_id || ['hr', 'admin'].includes(actor.role));
    const action = canProcess ? `<button class="table-action" data-open-task="LEAVE_REQUEST" data-id="${escapeHtml(item.id)}">审批</button>` : item.status === 'PENDING' && item.user_id === actor.id ? `<button class="table-action" data-withdraw-leave="${escapeHtml(item.id)}">撤回</button>` : '—';
    return `<tr><td>${escapeHtml(item.full_name)}</td><td>${escapeHtml(item.leave_type_name)}</td><td>${dateLabel(item.start_at)} – ${dateLabel(item.end_at)}</td><td>${escapeHtml(item.reason)}</td><td>${statusPill(item.status)}</td><td>${action}</td></tr>`;
  }).join('') : '<tr><td colspan="6"><div class="empty-state">还没有请假申请</div></td></tr>';
  const punchCard = isEmployee ? `<section class="panel punch-card"><div><div class="eyebrow">TODAY · ${dateLabel(new Date().toISOString())}</div><h2 class="panel-title">记录你的打卡</h2><p class="panel-caption">系统记录原始打卡时间，不计算迟到、工时或薪资。</p></div><div class="punch-actions"><button class="primary-button" data-punch="IN">◉ 上班打卡</button><button class="secondary-button" data-punch="OUT">◉ 下班打卡</button></div></section>` : '';
  const leaveAction = isEmployee ? `<button class="primary-button" data-new-leave><span class="button-plus">+</span> 申请请假</button>` : '';
  return `${pageHeading('考勤与假期', '记录上/下班打卡，提交和审批请假。考勤数据不参与算薪。', leaveAction)}
    ${punchCard}
    <section class="panel panel-full"><div class="panel-header"><div><h2 class="panel-title">原始打卡记录</h2><p class="panel-caption">只记录员工与时间，不生成考勤算薪结果。</p></div></div><div class="table-wrap"><table><thead><tr><th>日期</th><th>员工</th><th>工号</th><th>类型</th><th>服务器时间</th><th>部门</th></tr></thead><tbody>${punchRows}</tbody></table></div></section>
    <section class="panel panel-full"><div class="panel-header"><div><h2 class="panel-title">请假申请</h2><p class="panel-caption">假别为试点演示枚举；不计算余额或工资影响。</p></div></div><div class="table-wrap"><table><thead><tr><th>员工</th><th>假别</th><th>日期</th><th>事由</th><th>状态</th><th>操作</th></tr></thead><tbody>${leaveRows}</tbody></table></div></section>`;
}

function renderPayroll() {
  const actor = state.bootstrap.current_user;
  if (!['hr', 'admin'].includes(actor.role)) {
    const slips = state.payslips.length ? state.payslips.map(slip => `<button class="payslip-card" data-show-payslip="${escapeHtml(slip.id)}"><span class="payslip-icon">＄</span><span><strong>${escapeHtml(slip.period)} 工资单</strong><small>${escapeHtml(slip.currency)} · 已发布</small></span><span class="payslip-arrow">→</span></button>`).join('') : '<div class="empty-state"><div class="empty-icon">＄</div>目前没有已发布的工资单</div>';
    return `${pageHeading('我的工资单', '只展示 HR 已发布给你的工资结果。')}
      <div class="security-note"><span>▣</span><p>工资单属于敏感个人数据。页面只显示当前登录员工本人的已发布记录。</p></div>
      <section class="panel panel-full"><div class="panel-header"><div><h2 class="panel-title">工资单记录</h2><p class="panel-caption">金额由 HR 从 Excel 导入，系统不重新计算。</p></div></div><div class="payslip-list">${slips}</div></section>`;
  }
  const batchRows = state.batches.length ? state.batches.map(batch => `<tr><td><span class="cell-primary">${escapeHtml(batch.period)} · ${escapeHtml(batch.currency)}</span><span class="cell-secondary">${escapeHtml(batch.source_filename)}</span></td><td>${batch.employee_count} 人</td><td>${timeAgo(batch.created_at)}</td><td>${statusPill(batch.status)}</td><td>${batch.status === 'VALIDATED' ? `<button class="table-action" data-publish-batch="${escapeHtml(batch.id)}">发布</button>` : '—'}</td></tr>`).join('') : '<tr><td colspan="5"><div class="empty-state">还没有工资单批次</div></td></tr>';
  return `${pageHeading('工资单', '导入已计算完成的工资结果，并安全发布给员工。')}
    <section class="panel import-panel"><div class="panel-header"><div><h2 class="panel-title">导入 Excel 工资单</h2><p class="panel-caption">首期模板列：employee_no / period / currency，其余金额列作为工资项目原样展示。</p></div><a class="text-link" href="/api/payroll-template">下载导入模板 ↗</a></div><div class="import-body"><label class="file-drop" for="payroll-file"><span class="file-icon">↑</span><strong>选择 .xlsx 文件</strong><small>文件只在导入时读取，不保留原件；每行一名员工，每个金额列为一个工资项目。</small><input id="payroll-file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label><div id="payroll-preview"></div></div></section>
    <section class="panel panel-full"><div class="panel-header"><div><h2 class="panel-title">工资批次</h2><p class="panel-caption">发布后员工可在 iOS/自助端查看本人工资单。</p></div></div><div class="table-wrap"><table><thead><tr><th>周期 / 币种</th><th>员工数</th><th>创建时间</th><th>状态</th><th>操作</th></tr></thead><tbody>${batchRows}</tbody></table></div></section>`;
}

function renderSalary() {
  const actor = state.bootstrap.current_user;
  const canCreate = ['hr', 'admin'].includes(actor.role);
  const action = canCreate ? `<button class="primary-button" data-new-salary><span class="button-plus">+</span> 发起调薪审批</button>` : '';
  const rows = state.salaryChanges.length ? state.salaryChanges.map(change => {
    const canProcess = change.status === 'PENDING' && (change.approver_user_id === actor.id || ['hr', 'admin'].includes(actor.role));
    return `<tr><td><span class="cell-primary">${escapeHtml(change.full_name)} · ${escapeHtml(change.employee_no)}</span><span class="cell-secondary">${escapeHtml(change.department_name)}</span></td><td>${escapeHtml(change.currency)} ${escapeHtml(change.old_amount)} → ${escapeHtml(change.currency)} ${escapeHtml(change.new_amount)}</td><td>${dateLabel(change.effective_date)}</td><td>${statusPill(change.status)}</td><td>${canProcess ? `<button class="table-action" data-open-task="SALARY_CHANGE" data-id="${escapeHtml(change.id)}">审批</button>` : '—'}</td></tr>`;
  }).join('') : '<tr><td colspan="5"><div class="empty-state">还没有调薪申请</div></td></tr>';
  return `${pageHeading('调薪审批', '记录薪酬变更申请与审批结果，不计算工资或触发发薪。', action)}
    <div class="security-note"><span>▣</span><p>调前/调后金额仅限 HR 与指定审批人查看；审批通过不自动变更工资单。</p></div>
    <section class="panel panel-full"><div class="panel-header"><div><h2 class="panel-title">调薪申请</h2><p class="panel-caption">单级审批和审计记录</p></div></div><div class="table-wrap"><table><thead><tr><th>员工</th><th>调薪结果</th><th>生效日期</th><th>状态</th><th>操作</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

function renderMessages() {
  const messages = state.messages;
  const content = messages.length ? messages.map(message => `<article class="message-row ${message.read_at ? '' : 'unread'}"><span class="message-icon">${message.event_type.includes('PAYSLIP') ? '＄' : message.event_type.includes('LEAVE') ? '◉' : '▦'}</span><div class="message-copy"><strong>${escapeHtml(message.title)}</strong><p>${escapeHtml(message.body)}</p><time>${timeAgo(message.created_at)}</time></div>${message.read_at ? '<span class="read-mark">已读</span>' : `<button class="table-action" data-read-message="${escapeHtml(message.id)}">标记已读</button>`}</article>`).join('') : '<div class="empty-state"><div class="empty-icon">✉</div>暂无消息</div>';
  return `${pageHeading('消息中心', '审批待办和业务状态提醒，详情以服务端记录为准。')}
    <section class="panel panel-full"><div class="panel-header"><div><h2 class="panel-title">收件箱</h2><p class="panel-caption">${messages.filter(message => !message.read_at).length} 条未读</p></div></div><div class="message-list">${content}</div></section>`;
}

const SERVICE_CATEGORIES = { PEOPLE: '人事档案', PAYROLL: '工资单', ATTENDANCE: '考勤假期', BENEFITS: '福利', OTHER: '其他' };
const SERVICE_STATUS_LABELS = { OPEN: '待处理', IN_PROGRESS: '处理中', WAITING_EMPLOYEE: '待员工补充', RESOLVED: '已解决', CLOSED: '已关闭' };
const serviceStatusPill = status => `<span class="status-pill service-${escapeHtml(status.toLowerCase())}">${escapeHtml(SERVICE_STATUS_LABELS[status] || status)}</span>`;

function renderServiceCenter() {
  const canCreate = new Set(state.bootstrap.permissions || []).has('helpdesk.create');
  const action = canCreate ? '<button class="primary-button" data-new-service-request>提交服务请求</button>' : '';
  const rows = state.serviceRequests.length ? state.serviceRequests.map(request => `<tr>
    <td><span class="request-id">${escapeHtml(request.request_no)}</span></td>
    <td><span class="cell-primary">${escapeHtml(request.subject)}</span><span class="cell-secondary">${escapeHtml(SERVICE_CATEGORIES[request.category] || request.category)}</span></td>
    <td>${escapeHtml(request.requester_name)}</td><td>${serviceStatusPill(request.status)}</td>
    <td><span class="cell-primary">${timeAgo(request.updated_at)}</span><span class="cell-secondary">${escapeHtml((request.latest_message || '').slice(0, 80))}</span></td>
    <td><button class="table-action" data-open-service-request="${escapeHtml(request.id)}">查看 / 回复</button></td></tr>`).join('')
    : '<tr><td colspan="6"><div class="empty-state">还没有服务请求</div></td></tr>';
  const isSupport = new Set(state.bootstrap.permissions || []).has('helpdesk.manage');
  return `${pageHeading('员工服务中心', isSupport ? '处理员工的人事、工资单、考勤与福利咨询。' : '向 HR 提交问题并跟踪回复进度。', action)}
    <section class="panel panel-full"><div class="panel-header"><div><h2 class="panel-title">${isSupport ? '服务队列' : '我的请求'}</h2><p class="panel-caption">${state.serviceRequests.length} 条请求 · 回复记录对员工和处理人可见</p></div></div>
      <div class="table-wrap"><table class="service-center-table"><thead><tr><th>编号</th><th>主题</th><th>申请人</th><th>状态</th><th>最近更新</th><th>操作</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

function openServiceRequestForm() {
  openModal(`<div class="modal-header"><div><h2>提交 HR 服务请求</h2><p>请勿在描述中填写完整身份证号、银行卡号或密码。</p></div><button class="modal-close" data-modal-close aria-label="关闭">×</button></div>
    <form id="service-request-form"><div class="form-grid">
      <div class="form-field"><label for="service-category">问题类型 <span>*</span></label><select id="service-category" name="category" required>${Object.entries(SERVICE_CATEGORIES).map(([code, label]) => `<option value="${code}">${label}</option>`).join('')}</select></div>
      <div class="form-field"><label for="service-subject">主题 <span>*</span></label><input id="service-subject" name="subject" minlength="2" maxlength="120" required></div>
      <div class="form-field full"><label for="service-body">问题描述 <span>*</span></label><textarea id="service-body" name="body" minlength="2" maxlength="3000" required></textarea></div>
    </div><div class="modal-actions"><button type="button" class="secondary-button" data-modal-close>取消</button><button class="primary-button" type="submit">提交请求</button></div></form>`);
  document.querySelector('#service-request-form').addEventListener('submit', createServiceRequest);
  bindModalClose();
}

async function createServiceRequest(event) {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
  try {
    await api('/api/service-requests', { method: 'POST', body: JSON.stringify(payload) });
    closeModal(); await refresh(); toast('服务请求已提交');
  } catch (error) { toast(error.message, true); }
}

async function openServiceRequestDetail(requestId) {
  try {
    const request = await api(`/api/service-requests/${requestId}`);
    const actorId = state.bootstrap.current_user.id;
    const canManage = new Set(state.bootstrap.permissions || []).has('helpdesk.manage');
    const messages = request.messages.map(message => `<article class="service-message ${message.sender_user_id === actorId ? 'mine' : ''}">
      <div class="service-message-head"><strong>${escapeHtml(message.sender_name)}</strong><time>${timeAgo(message.created_at)}</time></div><p>${escapeHtml(message.body)}</p></article>`).join('');
    const statusOptions = ['OPEN', 'IN_PROGRESS', 'WAITING_EMPLOYEE', 'RESOLVED', 'CLOSED'];
    openModal(`<div class="modal-header"><div><h2>${escapeHtml(request.subject)}</h2><p>${escapeHtml(request.request_no)} · ${escapeHtml(SERVICE_CATEGORIES[request.category] || request.category)} · ${serviceStatusPill(request.status)}</p></div><button class="modal-close" data-modal-close aria-label="关闭">×</button></div>
      <section class="service-thread" aria-label="请求对话">${messages || '<div class="empty-state">暂无回复</div>'}</section>
      ${request.status === 'CLOSED' ? '<p class="form-hint">请求已关闭，不能继续回复。</p>' : `<form id="service-reply-form"><div class="form-field"><label for="service-reply">回复</label><textarea id="service-reply" name="body" minlength="2" maxlength="3000" required></textarea></div><div class="modal-actions"><button class="primary-button" type="submit">发送回复</button></div></form>`}
      ${canManage && request.status !== 'CLOSED' ? `<form id="service-status-form"><div class="form-grid"><div class="form-field"><label for="service-status">更新处理状态</label><select id="service-status" name="status">${statusOptions.map(status => `<option value="${status}" ${status === request.status ? 'selected' : ''}>${SERVICE_STATUS_LABELS[status] || status}</option>`).join('')}</select></div><div class="form-field"><label>&nbsp;</label><button class="secondary-button" type="submit">保存状态</button></div></div></form>` : ''}`);
    bindModalClose();
    document.querySelector('#service-reply-form')?.addEventListener('submit', async event => {
      event.preventDefault();
      const body = new FormData(event.currentTarget).get('body');
      try {
        await api(`/api/service-requests/${requestId}/messages`, { method: 'POST', body: JSON.stringify({ body }) });
        closeModal(); await refresh(); await openServiceRequestDetail(requestId); toast('回复已发送');
      } catch (error) { toast(error.message, true); }
    });
    document.querySelector('#service-status-form')?.addEventListener('submit', async event => {
      event.preventDefault();
      const status = new FormData(event.currentTarget).get('status');
      try {
        await api(`/api/service-requests/${requestId}`, { method: 'PATCH', body: JSON.stringify({ status }) });
        closeModal(); await refresh(); await openServiceRequestDetail(requestId); toast('请求状态已更新');
      } catch (error) { toast(error.message, true); }
    });
  } catch (error) { toast(error.message, true); }
}

function renderBlacklist() {
  const rows = state.blacklist.length ? state.blacklist.map(entry => {
    const expired = entry.expires_on && entry.expires_on < new Date().toISOString().slice(0, 10);
    const status = entry.status !== 'ACTIVE' ? '已撤销' : expired ? '已过期' : '生效中';
    const subject = { CANDIDATE: '候选人', FORMER_EMPLOYEE: '离职员工', OTHER: '其他' }[entry.subject_type] || entry.subject_type;
    return `<tr><td>${escapeHtml(entry.full_name)}</td><td>${subject}</td><td>${escapeHtml(entry.phone || '—')}<span class="cell-secondary">${escapeHtml(entry.email || '')}</span></td><td>${escapeHtml(entry.reason)}</td><td>${statusPill(entry.status === 'ACTIVE' && !expired ? 'BLACKLIST_ACTIVE' : entry.status === 'REVOKED' ? 'BLACKLIST_REVOKED' : 'BLACKLIST_EXPIRED')}</td><td>${escapeHtml(entry.expires_on || '长期')}</td><td>${entry.status === 'ACTIVE' ? `<button class="table-action" data-revoke-blacklist="${escapeHtml(entry.id)}">撤销</button>` : '—'}</td></tr>`;
  }).join('') : '<tr><td colspan="7"><div class="empty-state">暂无黑名单记录</div></td></tr>';
  const action = '<button class="primary-button" data-new-blacklist>新增黑名单</button>';
  return `${pageHeading('黑名单', '仅 HR 可访问。按手机号或邮箱精确匹配候选人，命中有效记录时禁止创建 Offer。', action)}
    <section class="panel panel-full"><div class="panel-header"><div><h2 class="panel-title">黑名单记录</h2><p class="panel-caption">仅存储业务需要的联系信息；可设置到期日并撤销，所有变更写入审计日志。</p></div></div>
      <div class="table-wrap"><table><thead><tr><th>姓名</th><th>对象</th><th>联系方式</th><th>原因</th><th>状态</th><th>有效期至</th><th>操作</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

function renderRoles() {
  if (!state.roles) return `${pageHeading('用户与权限', '权限配置需要系统管理员身份。')}<section class="panel"><div class="empty-state">当前身份无权管理角色</div></section>`;
  const selected = state.roles.roles.find(role => role.code === state.selectedRole) || state.roles.roles[0];
  state.selectedRole = selected.code;
  const groups = new Map();
  for (const permission of state.roles.permission_catalog) {
    if (!groups.has(permission.module)) groups.set(permission.module, []);
    groups.get(permission.module).push(permission);
  }
  const matrix = [...groups.entries()].map(([module, permissions]) => `<section class="permission-group"><h3>${escapeHtml(module)}</h3><div class="permission-list">${permissions.map(item => {
    const locked = item.code === 'dashboard.view' || item.code === 'roles.manage';
    return `<label class="permission-row"><input type="checkbox" name="role-permission" value="${escapeHtml(item.code)}" ${selected.permissions.includes(item.code) ? 'checked' : ''} ${locked ? 'disabled' : ''}><span><strong>${escapeHtml(item.code.split('.').slice(1).join('.'))}</strong><small>${escapeHtml(item.description)}${locked ? '（系统保留）' : ''}</small></span></label>`;
  }).join('')}</div></section>`).join('');
  const userRows = state.roles.users.map(user => `<tr><td>${escapeHtml(user.display_name)}</td><td>${escapeHtml(user.department_id || '—')}</td><td><select data-user-role="${escapeHtml(user.id)}">${state.roles.roles.map(role => `<option value="${escapeHtml(role.code)}" ${role.code === (user.role_code || user.role) ? 'selected' : ''}>${escapeHtml(role.name)}</option>`).join('')}</select></td><td><button class="table-action" data-assign-role="${escapeHtml(user.id)}">保存</button></td></tr>`).join('');
  const action = '<button class="primary-button" data-new-role>新增自定义角色</button>';
  return `${pageHeading('用户与权限', '为所有业务模块配置角色权限、创建自定义角色并分配给用户。数据范围继续服从本人、主管团队和 HR 的组织范围。', action)}
    <section class="panel panel-full"><div class="panel-header"><div><h2 class="panel-title">角色权限矩阵</h2><p class="panel-caption">更改立即影响该角色所有用户；工作台访问和系统管理员的权限管理为系统保留项。</p></div><select id="permission-role-select">${state.roles.roles.map(role => `<option value="${escapeHtml(role.code)}" ${role.code === selected.code ? 'selected' : ''}>${escapeHtml(role.name)}${role.is_custom ? ` · ${ROLE_LABELS[role.base_role] || role.base_role}` : ''}</option>`).join('')}</select></div>
      <form id="role-permissions-form"><div class="permission-grid">${matrix}</div><div class="modal-actions"><button class="primary-button" type="submit">保存权限</button></div></form></section>
    <section class="panel panel-full"><div class="panel-header"><div><h2 class="panel-title">用户角色分配</h2><p class="panel-caption">单用户单角色；角色变更写入审计记录。</p></div></div><div class="table-wrap"><table><thead><tr><th>用户</th><th>部门</th><th>角色</th><th>操作</th></tr></thead><tbody>${userRows}</tbody></table></div></section>`;
}

function openBlacklistForm() {
  openModal(`<div class="modal-header"><div><h2>新增黑名单记录</h2><p>按手机号或邮箱精确匹配；命中后暂停创建 Offer。</p></div><button class="modal-close" data-modal-close aria-label="关闭">×</button></div>
    <form id="blacklist-form"><div class="form-grid"><div class="form-field"><label for="blacklist-name">姓名 <span>*</span></label><input id="blacklist-name" name="full_name" minlength="2" required></div>
      <div class="form-field"><label for="blacklist-type">对象类型 <span>*</span></label><select id="blacklist-type" name="subject_type" required><option value="CANDIDATE">候选人</option><option value="FORMER_EMPLOYEE">离职员工</option><option value="OTHER">其他</option></select></div>
      <div class="form-field"><label for="blacklist-phone">手机号</label><input id="blacklist-phone" name="phone" type="tel" maxlength="40"></div>
      <div class="form-field"><label for="blacklist-email">邮箱</label><input id="blacklist-email" name="email" type="email" maxlength="254"></div>
      <div class="form-field"><label for="blacklist-expiry">有效期至</label><input id="blacklist-expiry" name="expires_on" type="date"></div>
      <div class="form-field full"><label for="blacklist-reason">加入原因 <span>*</span></label><textarea id="blacklist-reason" name="reason" minlength="3" maxlength="1000" required></textarea></div></div>
      <p class="form-hint">手机号或邮箱至少填写一项。过期记录不参与 Offer 拦截，记录可撤销并保留审计历史。</p>
      <div class="modal-actions"><button type="button" class="secondary-button" data-modal-close>取消</button><button class="primary-button" type="submit">保存记录</button></div></form>`);
  document.querySelector('#blacklist-form').addEventListener('submit', createBlacklistEntry);
  bindModalClose();
}

async function createBlacklistEntry(event) {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
  for (const key of ['phone', 'email', 'expires_on']) if (!payload[key]) delete payload[key];
  if (!payload.phone && !payload.email) { toast('手机号和邮箱至少填写一项', true); return; }
  try {
    await api('/api/blacklist', { method: 'POST', body: JSON.stringify(payload) });
    closeModal(); await refresh(); toast('黑名单记录已保存');
  } catch (error) { toast(error.message, true); }
}

function openRevokeBlacklistForm(entryId) {
  const entry = state.blacklist.find(item => item.id === entryId);
  if (!entry || entry.status !== 'ACTIVE') return;
  openModal(`<div class="modal-header"><div><h2>撤销黑名单记录</h2><p>${escapeHtml(entry.full_name)}</p></div><button class="modal-close" data-modal-close aria-label="关闭">×</button></div>
    <form id="revoke-blacklist-form"><div class="form-field"><label for="revoke-reason">撤销原因 <span>*</span></label><textarea id="revoke-reason" name="comment" minlength="3" maxlength="1000" required></textarea></div><div class="modal-actions"><button type="button" class="secondary-button" data-modal-close>取消</button><button class="primary-button" type="submit">确认撤销</button></div></form>`);
  document.querySelector('#revoke-blacklist-form').addEventListener('submit', async event => {
    event.preventDefault();
    const comment = new FormData(event.currentTarget).get('comment');
    try {
      await api(`/api/blacklist/${entryId}/revoke`, { method: 'POST', body: JSON.stringify({ comment }) });
      closeModal(); await refresh(); toast('黑名单记录已撤销');
    } catch (error) { toast(error.message, true); }
  });
  bindModalClose();
}

function openCustomRoleForm() {
  openModal(`<div class="modal-header"><div><h2>新增自定义角色</h2><p>先选择权限模板，再到权限矩阵中调整具体模块权限。</p></div><button class="modal-close" data-modal-close aria-label="关闭">×</button></div>
    <form id="custom-role-form"><div class="form-grid"><div class="form-field full"><label for="custom-role-name">角色名称 <span>*</span></label><input id="custom-role-name" name="name" minlength="2" maxlength="64" required></div>
      <div class="form-field full"><label for="custom-role-base">基础角色模板 <span>*</span></label><select id="custom-role-base" name="base_role"><option value="employee">员工</option><option value="approver">审批人</option><option value="manager">部门主管</option><option value="hr">HR</option></select><span class="form-hint">模板决定业务操作上限和现有组织数据范围；系统管理员权限不作为自定义角色模板。</span></div></div>
      <div class="modal-actions"><button type="button" class="secondary-button" data-modal-close>取消</button><button class="primary-button" type="submit">创建角色</button></div></form>`);
  document.querySelector('#custom-role-form').addEventListener('submit', async event => {
    event.preventDefault();
    const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      const created = await api('/api/roles', { method: 'POST', body: JSON.stringify(payload) });
      state.selectedRole = created.code;
      closeModal(); state.view = 'roles'; await refresh(); toast('自定义角色已创建');
    } catch (error) { toast(error.message, true); }
  });
  bindModalClose();
}

async function saveRolePermissions(event) {
  event.preventDefault();
  const permissions = [...event.currentTarget.querySelectorAll('input[name="role-permission"]:checked')].map(input => input.value);
  try {
    await api(`/api/roles/${state.selectedRole}`, { method: 'PATCH', body: JSON.stringify({ permissions }) });
    await refresh(); toast('角色权限已更新');
  } catch (error) { toast(error.message, true); }
}

async function assignUserRole(userId) {
  const select = document.querySelector(`[data-user-role="${CSS.escape(userId)}"]`);
  if (!select) return;
  try {
    await api(`/api/users/${userId}/role`, { method: 'PATCH', body: JSON.stringify({ role_code: select.value }) });
    await refresh(); toast('用户角色已更新');
  } catch (error) { toast(error.message, true); }
}

function bindPageActions() {
  document.querySelectorAll('[data-go]').forEach(button => button.addEventListener('click', () => navigate(button.dataset.go)));
  document.querySelectorAll('[data-new-hc]').forEach(button => button.addEventListener('click', openHCForm));
  document.querySelectorAll('[data-new-offer]').forEach(button => button.addEventListener('click', openOfferForm));
  document.querySelectorAll('[data-open-hc]').forEach(button => button.addEventListener('click', () => showHCDetail(button.dataset.openHc)));
  document.querySelectorAll('[data-offer-status]').forEach(button => button.addEventListener('click', () => updateOffer(button.dataset.offerStatus, button.dataset.status)));
  document.querySelectorAll('[data-arrival]').forEach(button => button.addEventListener('click', () => arrive(button.dataset.arrival)));
  document.querySelectorAll('[data-transfer]').forEach(button => button.addEventListener('click', () => openTransferForm(button.dataset.transfer)));
  document.querySelectorAll('[data-separation]').forEach(button => button.addEventListener('click', () => openSeparationForm(button.dataset.separation)));
  document.querySelectorAll('[data-employee-history]').forEach(button => button.addEventListener('click', () => showEmployeeHistory(button.dataset.employeeHistory)));
  document.querySelectorAll('[data-open-task]').forEach(button => button.addEventListener('click', () => openTask(button.dataset.openTask, button.dataset.id)));
  document.querySelectorAll('[data-new-leave]').forEach(button => button.addEventListener('click', openLeaveForm));
  document.querySelectorAll('[data-punch]').forEach(button => button.addEventListener('click', () => punch(button.dataset.punch)));
  document.querySelectorAll('[data-withdraw-leave]').forEach(button => button.addEventListener('click', () => withdrawLeave(button.dataset.withdrawLeave)));
  document.querySelectorAll('[data-new-salary]').forEach(button => button.addEventListener('click', openSalaryForm));
  document.querySelectorAll('[data-publish-batch]').forEach(button => button.addEventListener('click', () => publishBatch(button.dataset.publishBatch)));
  document.querySelectorAll('[data-show-payslip]').forEach(button => button.addEventListener('click', () => showPayslip(button.dataset.showPayslip)));
  document.querySelectorAll('[data-read-message]').forEach(button => button.addEventListener('click', () => markMessageRead(button.dataset.readMessage)));
  document.querySelector('[data-new-service-request]')?.addEventListener('click', openServiceRequestForm);
  document.querySelectorAll('[data-open-service-request]').forEach(button => button.addEventListener('click', () => openServiceRequestDetail(button.dataset.openServiceRequest)));
  document.querySelector('[data-new-blacklist]')?.addEventListener('click', openBlacklistForm);
  document.querySelector('[data-new-org-unit]')?.addEventListener('click', openOrgUnitForm);
  document.querySelectorAll('[data-org-metadata]').forEach(button => button.addEventListener('click', () => openOrgMetadata(button.dataset.orgMetadata)));
  if (window.disposeOrganizationChart) { window.disposeOrganizationChart(); window.disposeOrganizationChart = null; }
  const chartContainer = document.querySelector('#organization-viewer');
  if (chartContainer) import('/assets/organization-chart.js').then(module => { if(chartContainer.isConnected) window.disposeOrganizationChart = module.mountOrganizationChart(chartContainer, currentOrganizationNodes()); }).catch(error => toast(error.message,true));
  document.querySelectorAll('[data-revoke-blacklist]').forEach(button => button.addEventListener('click', () => openRevokeBlacklistForm(button.dataset.revokeBlacklist)));
  document.querySelector('[data-new-role]')?.addEventListener('click', openCustomRoleForm);
  document.querySelector('#permission-role-select')?.addEventListener('change', event => { state.selectedRole = event.target.value; render(); });
  document.querySelector('#role-permissions-form')?.addEventListener('submit', saveRolePermissions);
  document.querySelectorAll('[data-assign-role]').forEach(button => button.addEventListener('click', () => assignUserRole(button.dataset.assignRole)));
  document.querySelector('#payroll-file')?.addEventListener('change', previewPayrollFile);
  const statusFilter = document.querySelector('#hc-status-filter');
  const search = document.querySelector('#hc-search');
  const filterHC = () => {
    const status = statusFilter?.value;
    const term = (search?.value || '').trim().toLowerCase();
    const filtered = state.hcRequests.filter(item => (!status || item.approval_status === status) && [item.request_no, item.department_name, item.position_title, item.requester_name].join(' ').toLowerCase().includes(term));
    const body = document.querySelector('#hc-table-body');
    if (body) body.innerHTML = hcRows(filtered);
    document.querySelectorAll('[data-open-hc]').forEach(button => button.addEventListener('click', () => showHCDetail(button.dataset.openHc)));
  };
  statusFilter?.addEventListener('change', filterHC);
  search?.addEventListener('input', filterHC);
  document.querySelector('#employee-search')?.addEventListener('input', event => {
    const term = event.target.value.trim().toLowerCase();
    const rows = state.employees.filter(item => [item.full_name, item.employee_no, item.department_name, item.position_title].join(' ').toLowerCase().includes(term));
    const body = document.querySelector('#employee-table-body');
    if (body) body.innerHTML = employeeRows(rows);
    document.querySelectorAll('[data-arrival]').forEach(button => button.addEventListener('click', () => arrive(button.dataset.arrival)));
    document.querySelectorAll('[data-transfer]').forEach(button => button.addEventListener('click', () => openTransferForm(button.dataset.transfer)));
    document.querySelectorAll('[data-separation]').forEach(button => button.addEventListener('click', () => openSeparationForm(button.dataset.separation)));
    document.querySelectorAll('[data-employee-history]').forEach(button => button.addEventListener('click', () => showEmployeeHistory(button.dataset.employeeHistory)));
  });
}

function navigate(view) {
  if (!PAGE_LABELS[view]) return;
  state.view = view;
  document.querySelector('#sidebar').classList.remove('open');
  render();
}

function openOrgUnitForm() {
  const companies = state.bootstrap.companies;
  if (!companies.length) { toast('请先创建公司根节点', true); return; }
  const types = [
    ['BUSINESS_UNIT', 'BU / 事业部'], ['BUSINESS_DIVISION', '业务部门'], ['DEPARTMENT', '部门'], ['TEAM', '小组'], ['OTHER', '其他组织'],
  ];
  openModal(`<div class="modal-header"><div><h2>新增组织单元</h2><p>组织可按 BU → 一级部门 → 二级部门 → 三级部门继续向下嵌套。</p></div><button class="modal-close" data-modal-close aria-label="关闭">×</button></div>
    <form id="org-unit-form"><div class="form-grid">
      <div class="form-field"><label for="org-company">所属公司 <span>*</span></label><select id="org-company" name="company_id" required>${companies.map(company => `<option value="${escapeHtml(company.id)}">${escapeHtml(company.name)}</option>`).join('')}</select></div>
      <div class="form-field"><label for="org-parent">上级组织</label><select id="org-parent" name="parent_id"><option value="">直接挂在公司下</option></select><span class="form-hint">选择父级后，新节点自动成为其下一级；层级不设上限。</span></div>
      <div class="form-field"><label for="org-type">组织类型 <span>*</span></label><select id="org-type" name="unit_type">${types.map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}</select></div>
      <div class="form-field"><label for="org-code">组织编码 <span>*</span></label><input id="org-code" name="code" maxlength="40" required></div>
      <div class="form-field full"><label for="org-name">组织名称 <span>*</span></label><input id="org-name" name="name" maxlength="120" required></div>
    </div><div class="modal-actions"><button type="button" class="secondary-button" data-modal-close>取消</button><button class="primary-button" type="submit">保存组织单元</button></div></form>`);
  const companySelect = document.querySelector('#org-company');
  const parentSelect = document.querySelector('#org-parent');
  const fillParents = () => {
    const units = state.bootstrap.departments.filter(unit => unit.company_id === companySelect.value).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name, 'zh-CN'));
    parentSelect.innerHTML = `<option value="">直接挂在公司下</option>${units.map(unit => `<option value="${escapeHtml(unit.id)}">${'　'.repeat(Math.max(0, unit.level - 2))}${escapeHtml(unit.name)} · ${escapeHtml(organizationTypeLabel(unit.unit_type))}</option>`).join('')}`;
  };
  companySelect.addEventListener('change', fillParents);
  fillParents();
  document.querySelector('#org-unit-form').addEventListener('submit', submitOrgUnitForm);
  bindModalClose();
}

async function submitOrgUnitForm(event) {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
  if (!payload.parent_id) payload.parent_id = null;
  try {
    await api('/api/org-units', { method: 'POST', body: JSON.stringify(payload) });
    await refresh();
    state.view = 'organization';
    render();
    closeModal();
    toast('组织单元已创建');
  } catch (error) { toast(error.message, true); }
}

function openHCForm() {
  const departments = state.bootstrap.departments;
  const positions = state.bootstrap.positions;
  const approvers = state.bootstrap.users.filter(user => ['approver', 'manager', 'hr', 'admin'].includes(user.role) && user.id !== state.bootstrap.current_user.id);
  const date = new Date();
  date.setDate(date.getDate() + 14);
  const minDate = new Date().toISOString().slice(0, 10);
  const defaultDate = date.toISOString().slice(0, 10);
  openModal(`<div class="modal-header"><div><h2>新建 HC 申请</h2><p>填写岗位需求，提交直属审批人确认。</p></div><button class="modal-close" data-modal-close aria-label="关闭">×</button></div>
    <form id="hc-form"><div class="form-grid">
      <div class="form-field"><label for="hc-department">所属部门 <span>*</span></label><select id="hc-department" name="department_id" required>${departments.map(item => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join('')}</select></div>
      <div class="form-field"><label for="hc-position">职位 <span>*</span></label><select id="hc-position" name="position_id" required></select></div>
      <div class="form-field"><label for="hc-count">需求人数 <span>*</span></label><input id="hc-count" name="requested_count" type="number" min="1" max="50" value="1" required></div>
      <div class="form-field"><label for="hc-needed-by">期望到岗日期 <span>*</span></label><input id="hc-needed-by" name="needed_by" type="date" min="${minDate}" value="${defaultDate}" required></div>
      <div class="form-field"><label for="hc-location">工作地点 <span>*</span></label><input id="hc-location" name="work_location" value="Head Office" required></div>
      <div class="form-field"><label for="hc-approver">审批人 <span>*</span></label><select id="hc-approver" name="approver_user_id" required>${approvers.map(user => `<option value="${escapeHtml(user.id)}">${escapeHtml(user.display_name)}</option>`).join('')}</select></div>
      <div class="form-field full"><label for="hc-reason">用人原因 <span>*</span></label><textarea id="hc-reason" name="reason" minlength="3" maxlength="500" placeholder="简要说明团队需要该岗位的原因" required></textarea></div>
      <div class="form-field full"><div id="hc-budget-hint" class="budget-hint"></div><span class="form-hint">预算和剩余名额以系统当前配置为准。</span></div>
    </div><div class="modal-actions"><button type="button" class="secondary-button" data-modal-close>取消</button><button class="primary-button" type="submit">提交审批 <span>→</span></button></div></form>`);
  const departmentSelect = document.querySelector('#hc-department');
  const positionSelect = document.querySelector('#hc-position');
  const updateOptions = () => {
    const eligible = positions.filter(item => item.department_id === departmentSelect.value);
    positionSelect.innerHTML = eligible.length ? eligible.map(item => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.title)}</option>`).join('') : '<option value="">该部门没有配置职位</option>';
    updateBudgetHint();
  };
  const updateBudgetHint = () => {
    const budget = state.bootstrap.budgets.find(item => item.department_id === departmentSelect.value && item.position_id === positionSelect.value);
    document.querySelector('#hc-budget-hint').textContent = budget
      ? `计划 ${budget.planned_count} 人 · 在职 ${budget.active_count} 人 · 招聘/预留 ${budget.open_hc_count + budget.pre_onboarding_count} 人 · 可申请 ${budget.available_count} 人`
      : '该部门职位暂未配置 HC 预算';
  };
  departmentSelect.addEventListener('change', updateOptions);
  positionSelect.addEventListener('change', updateBudgetHint);
  updateOptions();
  document.querySelector('#hc-form').addEventListener('submit', submitHCForm);
  bindModalClose();
}

async function submitHCForm(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const payload = Object.fromEntries(form.entries());
  payload.requested_count = Number(payload.requested_count);
  try {
    const created = await api('/api/hc-requests', { method: 'POST', body: JSON.stringify(payload) });
    await api(`/api/hc-requests/${created.id}/submit`, { method: 'POST', body: '{}' });
    closeModal();
    await refresh();
    toast('HC 申请已提交给审批人');
  } catch (error) { toast(error.message, true); }
}

async function showHCDetail(requestId) {
  try {
    const request = await api(`/api/hc-requests/${requestId}`);
    const history = request.approval_history.length
      ? request.approval_history.map(item => `<div class="history-line"><span><strong>${escapeHtml(item.actor_name)}</strong> · ${escapeHtml(item.action)}${item.comment ? ` · ${escapeHtml(item.comment)}` : ''}</span><time>${timeAgo(item.created_at)}</time></div>`).join('')
      : '<div class="subtle-note">尚无审批记录</div>';
    const showActions = request.approval_status === 'PENDING' && canApprove(request);
    const canClose = request.approval_status === 'APPROVED' && request.reserved_count === 0 && request.recruitment_status === 'OPEN' && ['hr', 'admin'].includes(state.bootstrap.current_user.role);
    openModal(`<div class="modal-header"><div><h2>${escapeHtml(request.request_no)}</h2><p>${escapeHtml(request.department_name)} · ${escapeHtml(request.position_title)}</p></div><button class="modal-close" data-modal-close aria-label="关闭">×</button></div>
      <div class="detail-grid">
        <div><div class="detail-label">申请人</div><div class="detail-value">${escapeHtml(request.requester_name)}</div></div>
        <div><div class="detail-label">审批人</div><div class="detail-value">${escapeHtml(request.approver_name)}</div></div>
        <div><div class="detail-label">需求人数</div><div class="detail-value">${request.requested_count} 人</div></div>
        <div><div class="detail-label">需求日期</div><div class="detail-value">${dateLabel(request.needed_by)}</div></div>
        <div><div class="detail-label">工作地点</div><div class="detail-value">${escapeHtml(request.work_location)}</div></div>
        <div><div class="detail-label">当前状态</div><div class="detail-value">${statusPill(request.approval_status)} ${request.recruitment_status ? statusPill(request.recruitment_status) : ''}</div></div>
        <div class="form-field full"><div class="detail-label">用人原因</div><div class="detail-value">${escapeHtml(request.reason)}</div></div>
        <div class="form-field full"><div class="detail-label">预算余量</div><div class="detail-value">计划 ${request.budget.planned_count} 人 · 可申请 ${request.budget.available_count} 人</div></div>
      </div>
      <div class="history-list"><div class="history-title">审批记录</div>${history}</div>
      <div class="modal-actions">
        ${request.approval_status === 'PENDING' && request.requester_user_id === state.bootstrap.current_user.id ? `<button class="secondary-button" data-withdraw="${escapeHtml(request.id)}">撤回申请</button>` : ''}
        ${canClose ? `<button class="secondary-button" data-close-hc="${escapeHtml(request.id)}">关闭剩余名额</button>` : ''}
        ${showActions ? `<button class="danger-button" data-reject="${escapeHtml(request.id)}">驳回</button><button class="primary-button" data-approve="${escapeHtml(request.id)}">批准 HC</button>` : '<button class="secondary-button" data-modal-close>关闭</button>'}
      </div>`);
    document.querySelectorAll('[data-approve]').forEach(button => button.addEventListener('click', () => decideHC(button.dataset.approve, true)));
    document.querySelectorAll('[data-reject]').forEach(button => button.addEventListener('click', () => decideHC(button.dataset.reject, false)));
    document.querySelectorAll('[data-withdraw]').forEach(button => button.addEventListener('click', () => withdrawHC(button.dataset.withdraw)));
    document.querySelectorAll('[data-close-hc]').forEach(button => button.addEventListener('click', () => closeHC(button.dataset.closeHc)));
    bindModalClose();
  } catch (error) { toast(error.message, true); }
}

async function decideHC(requestId, approve) {
  let comment = '';
  if (!approve) {
    comment = window.prompt('请填写驳回原因') || '';
    if (!comment.trim()) return;
  } else if (!window.confirm('确认批准这条 HC 申请？预算名额将被占用。')) return;
  try {
    await api(`/api/hc-requests/${requestId}/${approve ? 'approve' : 'reject'}`, { method: 'POST', body: JSON.stringify({ comment }) });
    closeModal(); await refresh(); toast(approve ? 'HC 已批准，名额已预留' : '申请已驳回');
  } catch (error) { toast(error.message, true); }
}

async function withdrawHC(requestId) {
  if (!window.confirm('撤回这条申请？')) return;
  try { await api(`/api/hc-requests/${requestId}/withdraw`, { method: 'POST', body: '{}' }); closeModal(); await refresh(); toast('申请已撤回'); }
  catch (error) { toast(error.message, true); }
}

async function closeHC(requestId) {
  if (!window.confirm('关闭这条 HC 剩余名额？该操作会释放预算。')) return;
  try { await api(`/api/hc-requests/${requestId}/close`, { method: 'POST', body: '{}' }); closeModal(); await refresh(); toast('剩余 HC 名额已关闭'); }
  catch (error) { toast(error.message, true); }
}

function openOfferForm() {
  const eligible = state.hcRequests.filter(item => item.approval_status === 'APPROVED' && item.remaining_count > 0);
  if (!eligible.length) { toast('先批准一条有剩余名额的 HC 申请', true); return; }
  const today = new Date().toISOString().slice(0, 10);
  openModal(`<div class="modal-header"><div><h2>记录 Offer</h2><p>Offer 发出后，可在收到反馈时更新状态。</p></div><button class="modal-close" data-modal-close aria-label="关闭">×</button></div>
    <form id="offer-form"><div class="form-grid">
      <div class="form-field full"><label for="offer-hc">关联 HC <span>*</span></label><select id="offer-hc" name="hc_request_id" required>${eligible.map(item => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.request_no)} · ${escapeHtml(item.department_name)} · ${escapeHtml(item.position_title)} · 剩余 ${item.remaining_count}</option>`).join('')}</select></div>
      <div class="form-field"><label for="candidate-name">候选人姓名 <span>*</span></label><input id="candidate-name" name="full_name" required minlength="2"></div>
      <div class="form-field"><label for="candidate-phone">手机号</label><input id="candidate-phone" name="phone" type="tel"></div>
      <div class="form-field"><label for="candidate-email">邮箱</label><input id="candidate-email" name="email" type="email"></div>
      <div class="form-field"><label for="planned-date">拟入职日期 <span>*</span></label><input id="planned-date" name="planned_hire_date" type="date" min="${today}" required></div>
      <div class="form-field"><label for="offer-location">工作地点 <span>*</span></label><input id="offer-location" name="work_location" value="Head Office" required></div>
      <div class="form-field"><label for="employment-type">雇佣类型 <span>*</span></label><select id="employment-type" name="employment_type"><option>Full-time</option><option>Part-time</option><option>Contract</option></select></div>
      <div class="form-field full"><label for="candidate-note">备注</label><textarea id="candidate-note" name="note" maxlength="1000"></textarea><span class="form-hint">至少填写手机号或邮箱。首期不在 Offer 中保存薪资金额。</span></div>
    </div><div class="modal-actions"><button type="button" class="secondary-button" data-modal-close>取消</button><button class="primary-button" type="submit">记录 Offer 已发出</button></div></form>`);
  document.querySelector('#offer-form').addEventListener('submit', createOffer);
  bindModalClose();
}

async function createOffer(event) {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
  if (!payload.phone && !payload.email) { toast('请至少填写手机号或邮箱', true); return; }
  try { await api('/api/offers', { method: 'POST', body: JSON.stringify(payload) }); closeModal(); await refresh(); toast('Offer 已记录'); }
  catch (error) { toast(error.message, true); }
}

async function updateOffer(offerId, status) {
  const label = STATUS_LABELS[status] || status;
  if (!window.confirm(`确认将 Offer 状态更新为“${label}”？`)) return;
  try { await api(`/api/offers/${offerId}`, { method: 'PATCH', body: JSON.stringify({ status }) }); await refresh(); toast(status === 'ACCEPTED' ? 'Offer 已接受，员工档案已创建' : `Offer 已${label}`); }
  catch (error) { toast(error.message, true); }
}

async function arrive(employeeId) {
  if (!window.confirm('确认员工已到岗？员工状态将更新为在职。')) return;
  try { await api(`/api/employees/${employeeId}/confirm-arrival`, { method: 'POST', body: '{}' }); await refresh(); toast('已确认到岗，员工状态已更新'); }
  catch (error) { toast(error.message, true); }
}

function openTransferForm(employeeId) {
  const employee = state.employees.find(item => item.id === employeeId);
  if (!employee || employee.status !== 'ACTIVE') return;
  const departments = state.bootstrap.departments;
  const positions = state.bootstrap.positions;
  const supervisors = state.bootstrap.users.filter(user => ['manager', 'approver', 'hr', 'admin'].includes(user.role) && user.id !== employee.user_id);
  const today = new Date().toISOString().slice(0, 10);
  openModal(`<div class="modal-header"><div><h2>员工转岗</h2><p>${escapeHtml(employee.employee_no)} · ${escapeHtml(employee.full_name)}</p></div><button class="modal-close" data-modal-close aria-label="关闭">×</button></div>
    <form id="transfer-form"><div class="form-grid">
      <div class="form-field"><label for="transfer-department">新部门 <span>*</span></label><select id="transfer-department" name="department_id" required>${departments.map(item => `<option value="${escapeHtml(item.id)}" ${item.id === employee.department_id ? 'selected' : ''}>${escapeHtml(item.name)}</option>`).join('')}</select></div>
      <div class="form-field"><label for="transfer-position">新岗位 <span>*</span></label><select id="transfer-position" name="position_id" required></select></div>
      <div class="form-field"><label for="transfer-supervisor">直属上级</label><select id="transfer-supervisor" name="supervisor_user_id"><option value="">保持当前上级</option>${supervisors.map(user => `<option value="${escapeHtml(user.id)}">${escapeHtml(user.display_name)}</option>`).join('')}</select></div>
      <div class="form-field"><label for="transfer-location">工作地点 <span>*</span></label><input id="transfer-location" name="work_location" value="${escapeHtml(employee.work_location)}" required></div>
      <div class="form-field"><label for="transfer-date">生效日期 <span>*</span></label><input id="transfer-date" name="effective_date" type="date" max="${today}" value="${today}" required></div>
      <div class="form-field full"><label for="transfer-reason">变更原因 <span>*</span></label><textarea id="transfer-reason" name="reason" minlength="3" required></textarea></div>
    </div><p class="form-hint">转岗立即更新员工当前组织归属并保留变更前后记录；暂不支持未来生效。</p><div class="modal-actions"><button type="button" class="secondary-button" data-modal-close>取消</button><button class="primary-button" type="submit">保存转岗</button></div></form>`);
  const departmentSelect = document.querySelector('#transfer-department');
  const positionSelect = document.querySelector('#transfer-position');
  const fillPositions = () => {
    const matching = positions.filter(item => item.department_id === departmentSelect.value);
    positionSelect.innerHTML = matching.map(item => `<option value="${escapeHtml(item.id)}" ${item.id === employee.position_id ? 'selected' : ''}>${escapeHtml(item.title)}</option>`).join('');
  };
  departmentSelect.addEventListener('change', fillPositions);
  fillPositions();
  document.querySelector('#transfer-form').addEventListener('submit', submitTransfer.bind(null, employeeId));
  bindModalClose();
}

async function submitTransfer(employeeId, event) {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
  if (!payload.supervisor_user_id) delete payload.supervisor_user_id;
  try {
    await api(`/api/employees/${employeeId}/transfer`, { method: 'POST', body: JSON.stringify(payload) });
    closeModal(); await refresh(); toast('员工转岗已保存');
  } catch (error) { toast(error.message, true); }
}

function openSeparationForm(employeeId) {
  const employee = state.employees.find(item => item.id === employeeId);
  if (!employee || employee.status !== 'ACTIVE') return;
  const today = new Date().toISOString().slice(0, 10);
  openModal(`<div class="modal-header"><div><h2>办理员工离职</h2><p>${escapeHtml(employee.employee_no)} · ${escapeHtml(employee.full_name)}</p></div><button class="modal-close" data-modal-close aria-label="关闭">×</button></div>
    <form id="separation-form"><div class="form-grid"><div class="form-field"><label for="separation-type">离职类型 <span>*</span></label><select id="separation-type" name="separation_type" required><option value="">请选择</option>${Object.entries(SEPARATION_TYPE_LABELS).map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}</select></div><div class="form-field"><label for="separation-date">离职日期 <span>*</span></label><input id="separation-date" name="effective_date" type="date" max="${today}" value="${today}" required></div><div class="form-field full"><label for="separation-reason">离职原因 <span>*</span></label><textarea id="separation-reason" name="reason" minlength="3" maxlength="1000" placeholder="请填写具体原因" required></textarea></div></div>
    <p class="form-hint">保存后员工状态变为已离职，演示账号将停用；系统只记录离职信息，不计算结算薪资。</p><div class="modal-actions"><button type="button" class="secondary-button" data-modal-close>取消</button><button class="danger-button" type="submit">确认离职</button></div></form>`);
  document.querySelector('#separation-form').addEventListener('submit', submitSeparation.bind(null, employeeId));
  bindModalClose();
}

async function submitSeparation(employeeId, event) {
  event.preventDefault();
  if (!window.confirm('确认保存离职记录并停用员工演示账号？')) return;
  const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
  try {
    await api(`/api/employees/${employeeId}/separation`, { method: 'POST', body: JSON.stringify(payload) });
    closeModal(); await refresh(); toast('离职记录已保存，员工账号已停用');
  } catch (error) { toast(error.message, true); }
}

async function showEmployeeHistory(employeeId) {
  const employee = state.employees.find(item => item.id === employeeId);
  if (!employee) return;
  try {
    const changes = await api(`/api/employees/${employeeId}/changes`);
    const departments = new Map(state.bootstrap.departments.map(item => [item.id, item.name]));
    const positions = new Map(state.bootstrap.positions.map(item => [item.id, item.title]));
    const users = new Map(state.bootstrap.users.map(item => [item.id, item.display_name]));
    const describe = snapshot => {
      const values = [];
      if (snapshot.department_id) values.push(`部门：${departments.get(snapshot.department_id) || '—'}`);
      if (snapshot.position_id) values.push(`岗位：${positions.get(snapshot.position_id) || '—'}`);
      if (snapshot.supervisor_user_id) values.push(`直属上级：${users.get(snapshot.supervisor_user_id) || '—'}`);
      if (snapshot.work_location) values.push(`地点：${snapshot.work_location}`);
      if (snapshot.status) values.push(`状态：${STATUS_LABELS[snapshot.status] || snapshot.status}`);
      return values.map(value => `<div>${escapeHtml(value)}</div>`).join('') || '—';
    };
    const content = changes.length ? changes.map(change => {
      const title = change.change_type === 'TRANSFER' ? '转岗' : `离职 · ${SEPARATION_TYPE_LABELS[change.separation_type] || '其他'}`;
      return `<article class="timeline-item"><div class="timeline-head"><strong>${title} · ${escapeHtml(change.effective_date)}</strong><span>${escapeHtml(change.actor_name)}</span></div><p>${escapeHtml(change.reason)}</p><div class="detail-grid"><div><div class="detail-label">变更前</div><div class="detail-value">${describe(change.before)}</div></div><div><div class="detail-label">变更后</div><div class="detail-value">${describe(change.after)}</div></div></div></article>`;
    }).join('') : '<div class="empty-state">暂无人事变更记录</div>';
    openModal(`<div class="modal-header"><div><h2>员工变更记录</h2><p>${escapeHtml(employee.employee_no)} · ${escapeHtml(employee.full_name)}</p></div><button class="modal-close" data-modal-close aria-label="关闭">×</button></div><div class="timeline-list">${content}</div><div class="modal-actions"><button class="secondary-button" data-modal-close>关闭</button></div>`);
    bindModalClose();
  } catch (error) { toast(error.message, true); }
}

function openTask(type, id) {
  if (type === 'HC_REQUEST') return showHCDetail(id);
  if (type === 'LEAVE_REQUEST') return showLeaveDetail(id);
  if (type === 'SALARY_CHANGE') return showSalaryDetail(id);
}

function showLeaveDetail(id) {
  const leave = state.leaves.find(item => item.id === id);
  if (!leave) { toast('请假申请不存在或已刷新', true); return; }
  const actor = state.bootstrap.current_user;
  const canApprove = leave.status === 'PENDING' && (actor.id === leave.approver_user_id || ['hr', 'admin'].includes(actor.role));
  const canWithdraw = leave.status === 'PENDING' && leave.user_id === actor.id;
  openModal(`<div class="modal-header"><div><h2>${escapeHtml(leave.leave_type_name)}申请</h2><p>${escapeHtml(leave.full_name)} · ${escapeHtml(leave.employee_no)}</p></div><button class="modal-close" data-modal-close aria-label="关闭">×</button></div>
    <div class="detail-grid"><div><div class="detail-label">开始</div><div class="detail-value">${dateLabel(leave.start_at)}</div></div><div><div class="detail-label">结束</div><div class="detail-value">${dateLabel(leave.end_at)}</div></div><div><div class="detail-label">部门</div><div class="detail-value">${escapeHtml(leave.department_name)}</div></div><div><div class="detail-label">审批人</div><div class="detail-value">${escapeHtml(leave.approver_name)}</div></div><div class="form-field full"><div class="detail-label">事由</div><div class="detail-value">${escapeHtml(leave.reason)}</div></div><div><div class="detail-label">状态</div><div class="detail-value">${statusPill(leave.status)}</div></div></div>
    <div class="modal-actions">${canWithdraw ? `<button class="secondary-button" data-withdraw-leave="${escapeHtml(id)}">撤回</button>` : ''}${canApprove ? `<button class="danger-button" data-decide-task="LEAVE_REQUEST" data-id="${escapeHtml(id)}" data-decision="REJECTED">驳回</button><button class="primary-button" data-decide-task="LEAVE_REQUEST" data-id="${escapeHtml(id)}" data-decision="APPROVED">批准</button>` : '<button class="secondary-button" data-modal-close>关闭</button>'}</div>`);
  bindModalClose();
  document.querySelectorAll('[data-withdraw-leave]').forEach(button => button.addEventListener('click', () => withdrawLeave(button.dataset.withdrawLeave)));
  document.querySelectorAll('[data-decide-task]').forEach(button => button.addEventListener('click', () => decideTask(button.dataset.decideTask, button.dataset.id, button.dataset.decision)));
}

function showSalaryDetail(id) {
  const change = state.salaryChanges.find(item => item.id === id);
  if (!change) { toast('调薪申请不存在或已刷新', true); return; }
  const actor = state.bootstrap.current_user;
  const canApprove = change.status === 'PENDING' && (actor.id === change.approver_user_id || ['hr', 'admin'].includes(actor.role));
  openModal(`<div class="modal-header"><div><h2>调薪审批</h2><p>${escapeHtml(change.full_name)} · ${escapeHtml(change.employee_no)} · ${escapeHtml(change.department_name)}</p></div><button class="modal-close" data-modal-close aria-label="关闭">×</button></div>
    <div class="detail-grid"><div><div class="detail-label">调整前</div><div class="detail-value">${escapeHtml(change.currency)} ${escapeHtml(change.old_amount)}</div></div><div><div class="detail-label">调整后</div><div class="detail-value">${escapeHtml(change.currency)} ${escapeHtml(change.new_amount)}</div></div><div><div class="detail-label">生效日期</div><div class="detail-value">${dateLabel(change.effective_date)}</div></div><div><div class="detail-label">审批人</div><div class="detail-value">${escapeHtml(change.approver_name)}</div></div><div class="form-field full"><div class="detail-label">原因</div><div class="detail-value">${escapeHtml(change.reason)}</div></div><div><div class="detail-label">状态</div><div class="detail-value">${statusPill(change.status)}</div></div></div>
    <div class="security-note compact"><span>▣</span><p>审批只记录调薪结果，不会自动修改工资单或计算未来工资。</p></div>
    <div class="modal-actions">${canApprove ? `<button class="danger-button" data-decide-task="SALARY_CHANGE" data-id="${escapeHtml(id)}" data-decision="REJECTED">驳回</button><button class="primary-button" data-decide-task="SALARY_CHANGE" data-id="${escapeHtml(id)}" data-decision="APPROVED">批准</button>` : '<button class="secondary-button" data-modal-close>关闭</button>'}</div>`);
  bindModalClose();
  document.querySelectorAll('[data-decide-task]').forEach(button => button.addEventListener('click', () => decideTask(button.dataset.decideTask, button.dataset.id, button.dataset.decision)));
}

async function decideTask(type, id, decision) {
  let comment = '';
  if (decision === 'REJECTED') {
    comment = window.prompt('请填写驳回原因') || '';
    if (!comment.trim()) return;
  } else if (!window.confirm('确认通过此申请？')) return;
  const base = type === 'LEAVE_REQUEST' ? 'leave-requests' : 'salary-changes';
  try {
    await api(`/api/${base}/${id}/${decision.toLowerCase()}`, { method: 'POST', body: JSON.stringify({ comment }) });
    closeModal(); await refresh(); toast(decision === 'APPROVED' ? '审批已通过' : '申请已驳回');
  } catch (error) { toast(error.message, true); }
}

function openLeaveForm() {
  const types = state.bootstrap.leave_types;
  if (!types.length) { toast('还没有配置假别', true); return; }
  const date = new Date().toISOString().slice(0, 10);
  openModal(`<div class="modal-header"><div><h2>申请请假</h2><p>请假记录只用于申请与审批，不计算余额或工资。</p></div><button class="modal-close" data-modal-close aria-label="关闭">×</button></div>
    <form id="leave-form"><div class="form-grid"><div class="form-field full"><label for="leave-type">假别 <span>*</span></label><select id="leave-type" name="leave_type_id">${types.map(item => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join('')}</select></div><div class="form-field"><label for="leave-start">开始日期 <span>*</span></label><input id="leave-start" type="date" name="start_at" value="${date}" required></div><div class="form-field"><label for="leave-end">结束日期 <span>*</span></label><input id="leave-end" type="date" name="end_at" value="${date}" required></div><div class="form-field full"><label for="leave-reason">事由 <span>*</span></label><textarea id="leave-reason" name="reason" minlength="2" maxlength="1000" required></textarea></div></div><div class="modal-actions"><button type="button" class="secondary-button" data-modal-close>取消</button><button class="primary-button" type="submit">提交审批</button></div></form>`);
  document.querySelector('#leave-form').addEventListener('submit', submitLeave);
  bindModalClose();
}

async function submitLeave(event) {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
  try { await api('/api/leave-requests', { method: 'POST', body: JSON.stringify(payload) }); closeModal(); await refresh(); toast('请假申请已提交'); }
  catch (error) { toast(error.message, true); }
}

async function withdrawLeave(id) {
  if (!window.confirm('撤回这条待审批请假申请？')) return;
  try { await api(`/api/leave-requests/${id}/withdraw`, { method: 'POST', body: '{}' }); closeModal(); await refresh(); toast('请假申请已撤回'); }
  catch (error) { toast(error.message, true); }
}

async function punch(type) {
  const idempotencyKey = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  try {
    await api('/api/attendance/punches', { method: 'POST', body: JSON.stringify({ punch_type: type, client_at: new Date().toISOString(), device_id: 'web-demo', idempotency_key: idempotencyKey }) });
    await refresh(); toast(type === 'IN' ? '上班打卡已记录' : '下班打卡已记录');
  } catch (error) { toast(error.message, true); }
}

function openSalaryForm() {
  const employees = state.employees.filter(employee => employee.status === 'ACTIVE');
  const approvers = state.bootstrap.users.filter(user => ['approver', 'manager', 'hr', 'admin'].includes(user.role) && user.id !== state.bootstrap.current_user.id);
  openModal(`<div class="modal-header"><div><h2>发起调薪审批</h2><p>只记录金额变更和审批，不触发算薪或发薪。</p></div><button class="modal-close" data-modal-close aria-label="关闭">×</button></div><form id="salary-form"><div class="form-grid"><div class="form-field full"><label for="salary-employee">员工 <span>*</span></label><select id="salary-employee" name="employee_id">${employees.map(item => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.employee_no)} · ${escapeHtml(item.full_name)} · ${escapeHtml(item.department_name)}</option>`).join('')}</select></div><div class="form-field"><label for="old-amount">调整前金额 <span>*</span></label><input id="old-amount" name="old_amount" type="number" step="0.01" required></div><div class="form-field"><label for="new-amount">调整后金额 <span>*</span></label><input id="new-amount" name="new_amount" type="number" step="0.01" required></div><div class="form-field"><label for="salary-currency">币种 <span>*</span></label><input id="salary-currency" name="currency" value="USD" minlength="3" maxlength="3" required></div><div class="form-field"><label for="salary-effective">生效日期 <span>*</span></label><input id="salary-effective" name="effective_date" type="date" required></div><div class="form-field"><label for="salary-approver">审批人 <span>*</span></label><select id="salary-approver" name="approver_user_id">${approvers.map(user => `<option value="${escapeHtml(user.id)}">${escapeHtml(user.display_name)}</option>`).join('')}</select></div><div class="form-field full"><label for="salary-reason">调薪原因 <span>*</span></label><textarea id="salary-reason" name="reason" minlength="3" required></textarea></div></div><div class="modal-actions"><button type="button" class="secondary-button" data-modal-close>取消</button><button class="primary-button" type="submit">提交审批</button></div></form>`);
  document.querySelector('#salary-form').addEventListener('submit', submitSalary);
  bindModalClose();
}

async function submitSalary(event) {
  event.preventDefault();
  const payload = Object.fromEntries(new FormData(event.currentTarget).entries());
  try { await api('/api/salary-changes', { method: 'POST', body: JSON.stringify(payload) }); closeModal(); await refresh(); toast('调薪申请已提交'); }
  catch (error) { toast(error.message, true); }
}

async function previewPayrollFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  state.payrollFile = file;
  const body = new FormData(); body.append('file', file);
  const preview = document.querySelector('#payroll-preview');
  preview.innerHTML = '<div class="preview-loading">正在读取并校验文件…</div>';
  try {
    state.payrollPreview = await api('/api/payroll-batches/preview', { method: 'POST', body });
    renderPayrollPreview();
  } catch (error) {
    const details = Array.isArray(error.message) ? error.message.join('；') : error.message;
    preview.innerHTML = `<div class="import-errors"><strong>无法预览</strong><p>${escapeHtml(details)}</p></div>`;
  }
}

function renderPayrollPreview() {
  const preview = state.payrollPreview;
  const host = document.querySelector('#payroll-preview');
  if (!host || !preview) return;
  const errors = preview.errors.length ? `<div class="import-errors"><strong>发现 ${preview.errors.length} 个问题，批次无法导入</strong><ul>${preview.errors.slice(0, 8).map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul></div>` : `<div class="import-success"><strong>文件校验通过</strong><span>${escapeHtml(preview.period)} · ${escapeHtml(preview.currency)} · ${preview.employee_count} 名员工</span></div>`;
  const rows = preview.rows.slice(0, 5).map(row => `<tr><td>${row.row_number}</td><td>${escapeHtml(row.employee_no)}</td><td>${escapeHtml(row.employee_name || '未匹配')}</td><td>${row.item_count}</td><td>${row.errors.length ? '有错误' : '正常'}</td></tr>`).join('');
  host.innerHTML = `${errors}<div class="table-wrap preview-table"><table><thead><tr><th>行</th><th>工号</th><th>员工</th><th>工资项目</th><th>校验</th></tr></thead><tbody>${rows || '<tr><td colspan="5">无数据</td></tr>'}</tbody></table></div>${preview.employee_count > 5 ? `<p class="form-hint">仅预览前 5 行，共 ${preview.employee_count} 名员工。</p>` : ''}${preview.errors.length ? '' : '<button class="primary-button" id="import-payroll-button">确认导入（尚未发布）</button>'}`;
  document.querySelector('#import-payroll-button')?.addEventListener('click', importPayrollFile);
}

async function importPayrollFile() {
  if (!state.payrollFile) return;
  const body = new FormData(); body.append('file', state.payrollFile);
  try { await api('/api/payroll-batches/import', { method: 'POST', body }); state.payrollFile = null; state.payrollPreview = null; await refresh(); toast('工资单已导入为待发布批次'); }
  catch (error) { toast(typeof error.message === 'string' ? error.message : JSON.stringify(error.message), true); }
}

async function publishBatch(id) {
  if (!window.confirm('确认发布该工资批次？员工将只能查看本人的工资单。')) return;
  try { await api(`/api/payroll-batches/${id}/publish`, { method: 'POST', body: '{}' }); await refresh(); toast('工资单已发布并通知员工'); }
  catch (error) { toast(error.message, true); }
}

async function showPayslip(id) {
  try {
    const slip = await api(`/api/my/payslips/${id}`);
    const items = slip.items.map(item => `<tr><td>${escapeHtml(item.item_name)}</td><td class="amount-cell">${escapeHtml(slip.currency)} ${escapeHtml(item.amount)}</td></tr>`).join('');
    openModal(`<div class="modal-header"><div><h2>${escapeHtml(slip.period)} 工资单</h2><p>${escapeHtml(slip.employee_no)} · ${escapeHtml(slip.full_name)} · ${escapeHtml(slip.currency)}</p></div><button class="modal-close" data-modal-close aria-label="关闭">×</button></div><div class="table-wrap"><table><thead><tr><th>工资项目</th><th>导入金额</th></tr></thead><tbody>${items}</tbody></table></div><p class="subtle-note">金额为 HR 导入的结果数据，不由系统计算。</p><div class="modal-actions"><button class="secondary-button" data-modal-close>关闭</button></div>`);
    bindModalClose();
  } catch (error) { toast(error.message, true); }
}

async function markMessageRead(id) {
  try { await api(`/api/messages/${id}/read`, { method: 'POST', body: '{}' }); await refresh(); }
  catch (error) { toast(error.message, true); }
}

function bindModalClose() {
  modalContent.querySelectorAll('[data-modal-close]').forEach(button => button.addEventListener('click', closeModal));
}

document.querySelectorAll('.nav-item[data-view]').forEach(button => button.addEventListener('click', () => navigate(button.dataset.view)));
document.querySelector('#user-switcher').addEventListener('change', async event => {
  localStorage.setItem(actorKey, event.target.value);
  try { await refresh(); toast(`已切换到 ${state.bootstrap.current_user.display_name}`); }
  catch (error) { toast(error.message, true); }
});
document.querySelector('#mobile-menu').addEventListener('click', () => document.querySelector('#sidebar').classList.toggle('open'));
modal.addEventListener('click', event => { if (event.target === modal) closeModal(); });

refresh().catch(error => {
  pageContent.innerHTML = `<section class="panel"><div class="empty-state"><div class="empty-icon">!</div><strong>无法连接本地 HR 服务</strong><p>${escapeHtml(error.message)}</p><p>请按项目 README 启动 API 服务后刷新页面。</p></div></section>`;
});
