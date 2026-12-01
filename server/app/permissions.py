from __future__ import annotations

import re


PERMISSION_CATALOG = {
    "dashboard.view": ("工作台", "查看概览与待办"),
    "organization.view": ("组织架构", "查看组织、岗位与通讯录"),
    "organization.manage": ("组织架构", "新增组织单元与维护层级"),
    "hc.view": ("HC 与预算", "查看编制申请与预算"),
    "hc.create": ("HC 与预算", "创建和提交编制申请"),
    "hc.approve": ("HC 与预算", "审批编制申请"),
    "hc.manage": ("HC 与预算", "关闭招聘名额"),
    "recruitment.view": ("招聘与 Offer", "查看候选人和 Offer"),
    "recruitment.manage": ("招聘与 Offer", "创建候选人和维护 Offer"),
    "people.view": ("核心人事", "查看有权限范围内的员工档案"),
    "people.manage": ("核心人事", "确认到岗、转岗和办理离职"),
    "attendance.view": ("考勤", "查看打卡记录"),
    "attendance.create": ("考勤", "本人打卡"),
    "attendance.correction.view": ("考勤", "查看本人或负责审批的补卡申请"),
    "attendance.correction.create": ("考勤", "提交本人补卡申请"),
    "attendance.correction.approve": ("考勤", "审批分配给本人的补卡申请"),
    "learning.view.self": ("学习计划", "查看本人学习计划"),
    "learning.update.self": ("学习计划", "更新本人学习计划状态"),
    "leave.view": ("假期", "查看有权限范围内的请假记录"),
    "leave.create": ("假期", "提交和撤回本人请假"),
    "leave.approve": ("假期", "审批分配给本人的请假"),
    "payroll.manage": ("薪酬结果", "导入、查看与发布工资单批次"),
    "payslip.self": ("薪酬结果", "查看本人工资单"),
    "salary.view": ("调薪审批", "查看有权限范围内的调薪申请"),
    "salary.create": ("调薪审批", "发起调薪申请"),
    "salary.approve": ("调薪审批", "审批分配给本人的调薪申请"),
    "messages.view": ("消息中心", "查看本人消息"),
    "messages.manage": ("消息中心", "标记本人消息已读"),
    "blacklist.view": ("黑名单", "查看黑名单记录"),
    "blacklist.manage": ("黑名单", "新增或撤销黑名单记录"),
    "helpdesk.view": ("员工服务中心", "查看本人服务请求或 HR 服务队列"),
    "helpdesk.create": ("员工服务中心", "创建服务请求"),
    "helpdesk.reply": ("员工服务中心", "回复服务请求"),
    "helpdesk.manage": ("员工服务中心", "处理服务请求并更新状态"),
    "audit.view": ("审计日志", "查看审计记录"),
    "roles.manage": ("用户与权限", "维护角色权限与用户角色分配"),
}

ALL_PERMISSIONS = set(PERMISSION_CATALOG)

DEFAULT_ROLE_PERMISSIONS = {
    "admin": ALL_PERMISSIONS,
    "hr": ALL_PERMISSIONS - {"roles.manage"},
    "manager": {
        "dashboard.view", "organization.view", "hc.view", "hc.create", "hc.approve",
        "people.view", "attendance.view", "leave.view", "leave.create", "leave.approve",
        "attendance.correction.view", "attendance.correction.approve", "learning.view.self", "learning.update.self",
        "salary.view", "salary.approve", "messages.view", "messages.manage",
        "helpdesk.view", "helpdesk.create", "helpdesk.reply",
    },
    "approver": {
        "dashboard.view", "organization.view", "hc.view", "hc.approve", "leave.view",
        "leave.approve", "salary.view", "salary.approve", "messages.view", "messages.manage",
        "attendance.correction.view", "attendance.correction.approve", "learning.view.self", "learning.update.self",
        "helpdesk.view", "helpdesk.create", "helpdesk.reply",
    },
    "employee": {
        "dashboard.view", "organization.view", "attendance.view", "attendance.create",
        "leave.view", "leave.create", "payslip.self", "messages.view", "messages.manage",
        "attendance.correction.view", "attendance.correction.create", "learning.view.self", "learning.update.self",
        "helpdesk.view", "helpdesk.create", "helpdesk.reply",
    },
}


def permission_for_request(method: str, path: str) -> str | None:
    if path == "/api/health":
        return None
    if path == "/api/bootstrap":
        return "dashboard.view"
    if re.fullmatch(r"/api/org-units/[^/]+/metadata", path):
        return "organization.manage"
    if path == "/api/org-units":
        return "organization.view" if method == "GET" else "organization.manage"
    if path == "/api/summary":
        return "dashboard.view"
    if path == "/api/roles" or path.startswith("/api/roles/") or path.startswith("/api/users/") and path.endswith("/role"):
        return "roles.manage"
    if path == "/api/blacklist":
        return "blacklist.view" if method == "GET" else "blacklist.manage"
    if re.fullmatch(r"/api/blacklist/[^/]+/revoke", path):
        return "blacklist.manage"
    if path == "/api/service-requests":
        return "helpdesk.view" if method == "GET" else "helpdesk.create"
    if re.fullmatch(r"/api/service-requests/[^/]+", path):
        return "helpdesk.manage" if method == "PATCH" else "helpdesk.view"
    if re.fullmatch(r"/api/service-requests/[^/]+/messages", path):
        return "helpdesk.reply"
    if path == "/api/hc-requests":
        return "hc.view" if method == "GET" else "hc.create"
    if re.fullmatch(r"/api/hc-requests/[^/]+", path):
        return "hc.view"
    match = re.fullmatch(r"/api/hc-requests/[^/]+/(submit|approve|reject|withdraw|close)", path)
    if match:
        return {"submit": "hc.create", "approve": "hc.approve", "reject": "hc.approve", "withdraw": "hc.create", "close": "hc.manage"}[match.group(1)]
    if path == "/api/offers":
        return "recruitment.view" if method == "GET" else "recruitment.manage"
    if re.fullmatch(r"/api/offers/[^/]+", path):
        return "recruitment.manage"
    if path == "/api/employees":
        return "people.view"
    if re.fullmatch(r"/api/employees/[^/]+/changes", path):
        return "people.view"
    if re.fullmatch(r"/api/employees/[^/]+/(confirm-arrival|transfer|separation)", path):
        return "people.manage"
    if path == "/api/directory":
        return "organization.view"
    if path == "/api/audit-logs":
        return "audit.view"
    if path == "/api/attendance/punches":
        return "attendance.view" if method == "GET" else "attendance.create"
    if path == "/api/attendance/corrections":
        return "attendance.correction.view" if method == "GET" else "attendance.correction.create"
    if re.fullmatch(r"/api/attendance/corrections/[^/]+/(approve|reject)", path):
        return "attendance.correction.approve"
    if path == "/api/my/learning-plans":
        return "learning.view.self"
    if re.fullmatch(r"/api/my/learning-plans/[^/]+", path):
        return "learning.update.self"
    if path == "/api/leave-requests":
        return "leave.view" if method == "GET" else "leave.create"
    match = re.fullmatch(r"/api/leave-requests/[^/]+/(approve|reject|withdraw)", path)
    if match:
        return "leave.approve" if match.group(1) in {"approve", "reject"} else "leave.create"
    if path == "/api/payroll-template" or path.startswith("/api/payroll-batches"):
        return "payroll.manage"
    if path == "/api/my/payslips" or re.fullmatch(r"/api/my/payslips/[^/]+", path):
        return "payslip.self"
    if path == "/api/salary-changes":
        return {"GET": "salary.view", "POST": "salary.create"}.get(method)
    match = re.fullmatch(r"/api/salary-changes/[^/]+/(approve|reject)", path)
    if match:
        return "salary.approve"
    if path == "/api/messages":
        return "messages.view"
    if re.fullmatch(r"/api/messages/[^/]+/read", path):
        return "messages.manage"
    return None
