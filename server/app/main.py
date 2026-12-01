from __future__ import annotations

import sqlite3
from io import BytesIO
from datetime import datetime, timezone
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import Depends, FastAPI, File, Header, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator
from openpyxl import Workbook

from .db import BASE_DIR, as_dict, connect, initialize, rows_as_dicts, transaction
from .domain import (
    TENANT_ID,
    audit,
    add_service_request_message,
    budget_availability,
    close_hc_request,
    confirm_arrival,
    create_hc_request,
    create_leave_request,
    create_attendance_correction,
    decide_attendance_correction,
    create_service_request,
    create_blacklist_entry,
    create_offer,
    decide_hc_request,
    decide_leave,
    employee_detail,
    hc_detail,
    list_blacklist_entries,
    list_employee_changes,
    list_leave_requests,
    list_punches,
    list_attendance_corrections,
    list_my_learning_plans,
    list_service_requests,
    mark_message_read,
    punch_attendance,
    offer_detail,
    require_row,
    revoke_blacklist_entry,
    submit_hc_request,
    service_request_detail,
    terminate_employee,
    transfer_employee,
    update_offer_status,
    user_messages,
    update_service_request_status,
    withdraw_hc_request,
    withdraw_leave,
    update_my_learning_plan,
)
from .payroll import (
    create_payroll_batch,
    create_salary_change,
    decide_salary_change,
    list_my_payslips,
    list_payroll_batches,
    list_salary_changes,
    payslip_detail,
    payroll_batch_detail,
    preview_payroll,
    publish_payroll_batch,
)
from .permissions import DEFAULT_ROLE_PERMISSIONS, PERMISSION_CATALOG, permission_for_request


class HCRequestInput(BaseModel):
    department_id: str
    position_id: str
    requested_count: int = Field(ge=1, le=50)
    reason: str = Field(min_length=3, max_length=500)
    work_location: str = Field(min_length=2, max_length=120)
    needed_by: str
    approver_user_id: str


class OrgMetadataInput(BaseModel):
    cost_center_code: str = Field(default='', max_length=40)
    cost_center_name: str = Field(default='', max_length=120)
    primary_employee_id: str | None = None
    acting_employee_id: str | None = None
    acting_from: datetime | None = None
    acting_to: datetime | None = None

    @model_validator(mode="after")
    def valid_acting(self):
        if bool(self.cost_center_code.strip()) != bool(self.cost_center_name.strip()):
            raise ValueError("成本中心编码和名称必须同时填写")
        if self.acting_employee_id and (not self.acting_from or not self.acting_to or self.acting_from.tzinfo is None or self.acting_to.tzinfo is None or self.acting_to <= self.acting_from):
            raise ValueError("代理必须指定含时区的有效起止时间")
        return self


class OrgUnitInput(BaseModel):
    company_id: str
    parent_id: str | None = None
    unit_type: Literal["BUSINESS_UNIT", "BUSINESS_DIVISION", "DEPARTMENT", "TEAM", "OTHER"]
    code: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=120)


class DecisionInput(BaseModel):
    comment: str = Field(default="", max_length=1000)


class OfferInput(BaseModel):
    hc_request_id: str
    full_name: str = Field(min_length=2, max_length=120)
    phone: str | None = Field(default=None, max_length=40)
    email: str | None = Field(default=None, max_length=254)
    planned_hire_date: str
    work_location: str = Field(min_length=2, max_length=120)
    employment_type: str = Field(min_length=2, max_length=80)
    note: str | None = Field(default=None, max_length=1000)

    @model_validator(mode="after")
    def require_contact(self):
        if not (self.phone or self.email):
            raise ValueError("Provide a phone number or email address")
        return self


class OfferStatusInput(BaseModel):
    status: str


class AttendancePunchInput(BaseModel):
    punch_type: str
    client_at: str | None = None
    device_id: str | None = Field(default=None, max_length=120)
    location_lat: float | None = Field(default=None, ge=-90, le=90)
    location_lng: float | None = Field(default=None, ge=-180, le=180)
    idempotency_key: str | None = Field(default=None, max_length=120)


class AttendanceCorrectionInput(BaseModel):
    correction_date: str
    punch_type: Literal["IN", "OUT"]
    requested_at: str
    reason: str = Field(min_length=3, max_length=1000)


class LearningAssignmentStatusInput(BaseModel):
    status: Literal["IN_PROGRESS", "COMPLETED"]


class LeaveRequestInput(BaseModel):
    leave_type_id: str
    start_at: str
    end_at: str
    reason: str = Field(min_length=2, max_length=1000)


class SalaryChangeInput(BaseModel):
    employee_id: str
    old_amount: str
    new_amount: str
    currency: str = Field(min_length=3, max_length=3)
    effective_date: str
    reason: str = Field(min_length=3, max_length=1000)
    approver_user_id: str


class EmployeeTransferInput(BaseModel):
    department_id: str
    position_id: str
    supervisor_user_id: str | None = None
    work_location: str = Field(min_length=2, max_length=120)
    effective_date: str
    reason: str = Field(min_length=3, max_length=1000)


class EmployeeSeparationInput(BaseModel):
    separation_type: Literal["VOLUNTARY", "INVOLUNTARY", "OTHER"]
    effective_date: str
    reason: str = Field(min_length=3, max_length=1000)


class RolePermissionsInput(BaseModel):
    permissions: list[str]


class UserRoleInput(BaseModel):
    role_code: str


class CustomRoleInput(BaseModel):
    name: str = Field(min_length=2, max_length=64)
    base_role: Literal["hr", "manager", "approver", "employee"]
    permissions: list[str] | None = None


class BlacklistInput(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    phone: str | None = Field(default=None, max_length=40)
    email: str | None = Field(default=None, max_length=254)
    subject_type: str
    reason: str = Field(min_length=3, max_length=1000)
    expires_on: str | None = None

    @model_validator(mode="after")
    def require_contact_and_valid_type(self):
        if not (self.phone or self.email):
            raise ValueError("Provide a phone number or email address for exact match checking")
        if self.subject_type not in {"CANDIDATE", "FORMER_EMPLOYEE", "OTHER"}:
            raise ValueError("Unsupported blacklist subject type")
        return self


class ServiceRequestInput(BaseModel):
    category: Literal["PEOPLE", "PAYROLL", "ATTENDANCE", "BENEFITS", "OTHER"]
    subject: str = Field(min_length=2, max_length=120)
    body: str = Field(min_length=2, max_length=3000)


class ServiceRequestMessageInput(BaseModel):
    body: str = Field(min_length=2, max_length=3000)


class ServiceRequestStatusInput(BaseModel):
    status: Literal["OPEN", "IN_PROGRESS", "WAITING_EMPLOYEE", "RESOLVED", "CLOSED"]


@asynccontextmanager
async def lifespan(_: FastAPI):
    initialize()
    yield


app = FastAPI(title="Northstar HR MVP", version="0.1.0", lifespan=lifespan)
WEB_DIR = BASE_DIR / "web"
app.mount("/assets", StaticFiles(directory=WEB_DIR), name="assets")


@app.middleware("http")
async def enforce_role_permissions(request, call_next):
    permission_code = permission_for_request(request.method, request.url.path)
    if permission_code:
        connection = connect()
        try:
            user_id = request.headers.get("X-Demo-User-ID", "u-hr")
            user = connection.execute(
                "SELECT role, active FROM users WHERE tenant_id = ? AND id = ?",
                (TENANT_ID, user_id),
            ).fetchone()
            if user is None or not user["active"]:
                return JSONResponse(status_code=401, content={"detail": "Unknown or inactive user"})
            custom_role = connection.execute(
                """SELECT r.id, r.base_role FROM custom_role_assignments a JOIN custom_roles r
                     ON r.id = a.custom_role_id AND r.tenant_id = a.tenant_id
                   WHERE a.tenant_id = ? AND a.user_id = ? AND r.active = 1""",
                (TENANT_ID, user_id),
            ).fetchone()
            if custom_role:
                permission = None
                if permission_code in DEFAULT_ROLE_PERMISSIONS[custom_role["base_role"]]:
                    permission = connection.execute(
                        """SELECT enabled FROM custom_role_permissions
                           WHERE tenant_id = ? AND custom_role_id = ? AND permission_code = ?""",
                        (TENANT_ID, custom_role["id"], permission_code),
                    ).fetchone()
            else:
                permission = connection.execute(
                    """SELECT enabled FROM role_permissions
                       WHERE tenant_id = ? AND role_code = ? AND permission_code = ?""",
                    (TENANT_ID, user["role"], permission_code),
                ).fetchone()
            if permission is None or not permission["enabled"]:
                return JSONResponse(status_code=403, content={"detail": f"Permission required: {permission_code}"})
        finally:
            connection.close()
    return await call_next(request)


def db_connection():
    connection = connect()
    try:
        yield connection
    finally:
        connection.close()


def current_user(
    x_demo_user_id: Annotated[str | None, Header(alias="X-Demo-User-ID")] = None,
    connection: sqlite3.Connection = Depends(db_connection),
) -> sqlite3.Row:
    user_id = x_demo_user_id or "u-hr"
    user = connection.execute(
        "SELECT * FROM users WHERE tenant_id = ? AND id = ? AND active = 1",
        (TENANT_ID, user_id),
    ).fetchone()
    if user is None:
        raise HTTPException(status_code=401, detail="Unknown demo user")
    return user


@app.get("/")
def index():
    return FileResponse(WEB_DIR / "index.html")


@app.get("/api/health")
def health():
    return {"status": "ok", "app": "Northstar HR MVP"}


@app.get("/api/roles")
def get_roles(actor: sqlite3.Row = Depends(current_user), connection: sqlite3.Connection = Depends(db_connection)):
    if actor["role"] != "admin":
        raise HTTPException(status_code=403, detail="Only administrators can manage role permissions")
    labels = {"admin": "系统管理员", "hr": "HR", "manager": "部门主管", "approver": "审批人", "employee": "员工"}
    roles = []
    for role_code in DEFAULT_ROLE_PERMISSIONS:
        allowed = [row["permission_code"] for row in connection.execute(
            "SELECT permission_code FROM role_permissions WHERE tenant_id = ? AND role_code = ? AND enabled = 1 ORDER BY permission_code",
            (TENANT_ID, role_code),
        ).fetchall()]
        roles.append({"code": role_code, "name": labels[role_code], "base_role": role_code, "is_custom": False, "permissions": allowed})
    for custom in connection.execute(
        "SELECT id, name, base_role FROM custom_roles WHERE tenant_id = ? AND active = 1 ORDER BY name",
        (TENANT_ID,),
    ).fetchall():
        allowed = [row["permission_code"] for row in connection.execute(
            "SELECT permission_code FROM custom_role_permissions WHERE tenant_id = ? AND custom_role_id = ? AND enabled = 1 ORDER BY permission_code",
            (TENANT_ID, custom["id"]),
        ).fetchall()]
        roles.append({"code": custom["id"], "name": custom["name"], "base_role": custom["base_role"], "is_custom": True, "permissions": allowed})
    users = rows_as_dicts(connection.execute(
        """SELECT u.id, u.display_name, u.role, u.department_id,
                  COALESCE(cr.id, u.role) AS role_code,
                  COALESCE(cr.name, CASE u.role WHEN 'admin' THEN '系统管理员' WHEN 'hr' THEN 'HR' WHEN 'manager' THEN '部门主管' WHEN 'approver' THEN '审批人' ELSE '员工' END) AS role_name
           FROM users u LEFT JOIN custom_role_assignments a ON a.user_id = u.id AND a.tenant_id = u.tenant_id
           LEFT JOIN custom_roles cr ON cr.id = a.custom_role_id AND cr.tenant_id = a.tenant_id AND cr.active = 1
           WHERE u.tenant_id = ? AND u.active = 1 ORDER BY u.display_name""",
        (TENANT_ID,),
    ).fetchall())
    catalog = [{"code": code, "module": value[0], "description": value[1]} for code, value in PERMISSION_CATALOG.items()]
    return {"roles": roles, "users": users, "permission_catalog": catalog}


@app.post("/api/roles", status_code=201)
def create_custom_role(data: CustomRoleInput, actor: sqlite3.Row = Depends(current_user)):
    if actor["role"] != "admin":
        raise HTTPException(status_code=403, detail="Only administrators can create roles")
    unknown = set(data.permissions or []) - set(PERMISSION_CATALOG)
    if unknown:
        raise HTTPException(status_code=422, detail=f"Unknown permissions: {', '.join(sorted(unknown))}")
    role_id = f"role-{uuid4().hex[:12]}"
    allowed = set(data.permissions) if data.permissions is not None else set(DEFAULT_ROLE_PERMISSIONS[data.base_role])
    if allowed - DEFAULT_ROLE_PERMISSIONS[data.base_role]:
        raise HTTPException(status_code=422, detail="Custom role permissions cannot exceed its base role template")
    allowed.add("dashboard.view")
    allowed.discard("roles.manage")
    with transaction() as connection:
        if connection.execute("SELECT 1 FROM custom_roles WHERE tenant_id = ? AND name = ?", (TENANT_ID, data.name.strip())).fetchone():
            raise HTTPException(status_code=409, detail="A role with this name already exists")
        connection.execute(
            "INSERT INTO custom_roles (id, tenant_id, name, base_role, created_by) VALUES (?, ?, ?, ?, ?)",
            (role_id, TENANT_ID, data.name.strip(), data.base_role, actor["id"]),
        )
        for permission_code in PERMISSION_CATALOG:
            connection.execute(
                "INSERT INTO custom_role_permissions (tenant_id, custom_role_id, permission_code, enabled, updated_by) VALUES (?, ?, ?, ?, ?)",
                (TENANT_ID, role_id, permission_code, int(permission_code in allowed), actor["id"]),
            )
        audit(connection, actor["id"], "CREATE", "CUSTOM_ROLE", role_id, f"Created role {data.name.strip()} based on {data.base_role}")
    return {"code": role_id, "name": data.name.strip(), "base_role": data.base_role, "is_custom": True, "permissions": sorted(allowed)}


@app.patch("/api/roles/{role_code}")
def patch_role_permissions(role_code: str, data: RolePermissionsInput, actor: sqlite3.Row = Depends(current_user)):
    if actor["role"] != "admin":
        raise HTTPException(status_code=403, detail="Only administrators can manage role permissions")
    unknown = set(data.permissions) - set(PERMISSION_CATALOG)
    if unknown:
        raise HTTPException(status_code=422, detail=f"Unknown permissions: {', '.join(sorted(unknown))}")
    allowed = set(data.permissions)
    allowed.add("dashboard.view")
    if role_code in DEFAULT_ROLE_PERMISSIONS and role_code == "admin":
        allowed.add("roles.manage")
    else:
        allowed.discard("roles.manage")
    with transaction() as connection:
        if role_code in DEFAULT_ROLE_PERMISSIONS:
            for permission_code in PERMISSION_CATALOG:
                connection.execute(
                    """INSERT INTO role_permissions (tenant_id, role_code, permission_code, enabled, updated_by, updated_at)
                       VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                       ON CONFLICT (tenant_id, role_code, permission_code) DO UPDATE SET
                         enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = CURRENT_TIMESTAMP""",
                    (TENANT_ID, role_code, permission_code, int(permission_code in allowed), actor["id"]),
                )
            resource_type = "ROLE"
        else:
            custom = connection.execute("SELECT id, base_role FROM custom_roles WHERE tenant_id = ? AND id = ? AND active = 1", (TENANT_ID, role_code)).fetchone()
            if custom is None:
                raise HTTPException(status_code=404, detail="Role not found")
            if allowed - DEFAULT_ROLE_PERMISSIONS[custom["base_role"]]:
                raise HTTPException(status_code=422, detail="Custom role permissions cannot exceed its base role template")
            for permission_code in PERMISSION_CATALOG:
                connection.execute(
                    """INSERT INTO custom_role_permissions (tenant_id, custom_role_id, permission_code, enabled, updated_by, updated_at)
                       VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                       ON CONFLICT (tenant_id, custom_role_id, permission_code) DO UPDATE SET
                         enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = CURRENT_TIMESTAMP""",
                    (TENANT_ID, role_code, permission_code, int(permission_code in allowed), actor["id"]),
                )
            resource_type = "CUSTOM_ROLE"
        audit(connection, actor["id"], "UPDATE_PERMISSIONS", resource_type, role_code, "Updated role permissions")
    return {"role": role_code, "permissions": sorted(allowed)}


@app.patch("/api/users/{user_id}/role")
def patch_user_role(user_id: str, data: UserRoleInput, actor: sqlite3.Row = Depends(current_user), connection: sqlite3.Connection = Depends(db_connection)):
    if actor["role"] != "admin":
        raise HTTPException(status_code=403, detail="Only administrators can assign roles")
    if data.role_code in DEFAULT_ROLE_PERMISSIONS:
        new_base_role = data.role_code
        custom_role_id = None
    else:
        custom = connection.execute("SELECT id, base_role FROM custom_roles WHERE tenant_id = ? AND id = ? AND active = 1", (TENANT_ID, data.role_code)).fetchone()
        if custom is None:
            raise HTTPException(status_code=422, detail="Unknown role")
        new_base_role = custom["base_role"]
        custom_role_id = custom["id"]
    target = require_row(connection, "SELECT * FROM users WHERE tenant_id = ? AND id = ? AND active = 1", (TENANT_ID, user_id), "User not found")
    if target["role"] == "admin" and new_base_role != "admin":
        admins = connection.execute("SELECT COUNT(*) n FROM users WHERE tenant_id = ? AND active = 1 AND role = 'admin'", (TENANT_ID,)).fetchone()["n"]
        if admins <= 1:
            raise HTTPException(status_code=409, detail="At least one active administrator must remain")
    with transaction() as tx:
        tx.execute("UPDATE users SET role = ? WHERE tenant_id = ? AND id = ?", (new_base_role, TENANT_ID, user_id))
        tx.execute("DELETE FROM custom_role_assignments WHERE tenant_id = ? AND user_id = ?", (TENANT_ID, user_id))
        if custom_role_id:
            tx.execute(
                "INSERT INTO custom_role_assignments (tenant_id, user_id, custom_role_id, assigned_by) VALUES (?, ?, ?, ?)",
                (TENANT_ID, user_id, custom_role_id, actor["id"]),
            )
        audit(tx, actor["id"], "ASSIGN_ROLE", "USER", user_id, f"Assigned role {data.role_code} to {target['display_name']}")
    return {"user_id": user_id, "role": data.role_code, "base_role": new_base_role}


@app.get("/api/blacklist")
def get_blacklist(actor: sqlite3.Row = Depends(current_user), connection: sqlite3.Connection = Depends(db_connection)):
    if actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Blacklist records are restricted to HR")
    return list_blacklist_entries(connection)


@app.post("/api/blacklist", status_code=201)
def post_blacklist(data: BlacklistInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return create_blacklist_entry(connection, actor, data.model_dump())


@app.post("/api/blacklist/{entry_id}/revoke")
def post_blacklist_revoke(entry_id: str, data: DecisionInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return revoke_blacklist_entry(connection, actor, entry_id, data.comment)


@app.get("/api/org-units")
def get_org_units(actor: sqlite3.Row = Depends(current_user), connection: sqlite3.Connection = Depends(db_connection)):
    companies = rows_as_dicts(connection.execute(
        "SELECT id, code, name, org_type FROM companies WHERE tenant_id = ? ORDER BY name", (TENANT_ID,),
    ).fetchall())
    departments = rows_as_dicts(connection.execute(
        "SELECT id, company_id, parent_id, code, unit_type, name FROM departments WHERE tenant_id = ? ORDER BY name", (TENANT_ID,),
    ).fetchall())
    company_nodes = {
        company["id"]: {**company, "type": company["org_type"], "parent_id": None, "level": 1, "children": []}
        for company in companies
    }
    unit_nodes = {
        unit["id"]: {**unit, "type": unit["unit_type"], "level": 2, "children": []}
        for unit in departments
    }
    units_by_id = {unit["id"]: unit for unit in departments}
    for node in unit_nodes.values():
        current = units_by_id[node["id"]]
        visited = {node["id"]}
        while current["parent_id"] and current["parent_id"] in units_by_id and current["parent_id"] not in visited:
            visited.add(current["parent_id"])
            current = units_by_id[current["parent_id"]]
            node["level"] += 1
        parent_id = units_by_id[node["id"]]["parent_id"]
        if parent_id and parent_id in unit_nodes:
            node["parent_id"] = parent_id
            unit_nodes[parent_id]["children"].append(node)
        elif node["company_id"] in company_nodes:
            node["parent_id"] = node["company_id"]
            company_nodes[node["company_id"]]["children"].append(node)
    return list(company_nodes.values())


@app.post("/api/org-units", status_code=201)
def post_org_unit(
    data: OrgUnitInput,
    actor: sqlite3.Row = Depends(current_user),
    connection: sqlite3.Connection = Depends(db_connection),
):
    company = require_row(connection, "SELECT id FROM companies WHERE tenant_id = ? AND id = ?", (TENANT_ID, data.company_id), "Company not found")
    if data.parent_id:
        parent = require_row(connection, "SELECT id, company_id FROM departments WHERE tenant_id = ? AND id = ?", (TENANT_ID, data.parent_id), "Parent organization not found")
        if parent["company_id"] != company["id"]:
            raise HTTPException(status_code=422, detail="Parent organization must belong to the selected company")
    unit_id = f"org-{uuid4().hex[:12]}"
    try:
        with transaction() as connection:
            connection.execute(
                "INSERT INTO departments (id, tenant_id, company_id, parent_id, code, unit_type, name) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (unit_id, TENANT_ID, company["id"], data.parent_id, data.code.strip(), data.unit_type, data.name.strip()),
            )
            audit(connection, actor["id"], "CREATE_ORG_UNIT", "DEPARTMENT", unit_id, f"Created {data.unit_type}: {data.name.strip()}")
    except sqlite3.IntegrityError as error:
        raise HTTPException(status_code=409, detail="Organization code already exists") from error
    return {"id": unit_id, "company_id": company["id"], "parent_id": data.parent_id, "code": data.code.strip(), "unit_type": data.unit_type, "name": data.name.strip()}


@app.patch("/api/org-units/{org_id}/metadata")
def patch_org_metadata(org_id: str, data: OrgMetadataInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        exists = connection.execute("SELECT id FROM departments WHERE tenant_id=? AND id=? UNION ALL SELECT id FROM companies WHERE tenant_id=? AND id=?", (TENANT_ID, org_id, TENANT_ID, org_id)).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail="组织不存在")
        for employee_id in [data.primary_employee_id, data.acting_employee_id]:
            if employee_id and not connection.execute("SELECT id FROM employees WHERE tenant_id=? AND id=? AND status IN ('ACTIVE','PENDING_EXIT')", (TENANT_ID,employee_id)).fetchone():
                raise HTTPException(status_code=422, detail="负责人必须为当前可用在职员工")
        connection.execute("""INSERT INTO organization_metadata (tenant_id,org_id,cost_center_code,cost_center_name,primary_employee_id,acting_employee_id,acting_from,acting_to)
            VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(tenant_id,org_id) DO UPDATE SET cost_center_code=excluded.cost_center_code,cost_center_name=excluded.cost_center_name,primary_employee_id=excluded.primary_employee_id,acting_employee_id=excluded.acting_employee_id,acting_from=excluded.acting_from,acting_to=excluded.acting_to""",
            (TENANT_ID,org_id,data.cost_center_code.strip(),data.cost_center_name.strip(),data.primary_employee_id,data.acting_employee_id,data.acting_from.isoformat() if data.acting_employee_id else None,data.acting_to.isoformat() if data.acting_employee_id else None))
        audit(connection,actor['id'],'UPDATE_ORG_METADATA','ORGANIZATION',org_id,'Updated cost center and formal/acting leaders')
    return {"id":org_id}


def organization_metadata(connection):
    entries = rows_as_dicts(connection.execute("SELECT * FROM organization_metadata WHERE tenant_id=?", (TENANT_ID,)).fetchall())
    people = {row['id']:dict(row) for row in connection.execute("SELECT id,full_name,status FROM employees WHERE tenant_id=?",(TENANT_ID,)).fetchall()}
    now = datetime.now(timezone.utc)
    for entry in entries:
        entry['primary_name'] = people.get(entry['primary_employee_id'],{}).get('full_name') if people.get(entry['primary_employee_id'],{}).get('status') in ('ACTIVE','PENDING_EXIT') else None
        entry['acting_name'] = None
        if entry['acting_employee_id'] and entry['acting_from'] and entry['acting_to'] and datetime.fromisoformat(entry['acting_from']) <= now < datetime.fromisoformat(entry['acting_to']) and people.get(entry['acting_employee_id'],{}).get('status') in ('ACTIVE','PENDING_EXIT'):
            entry['acting_name'] = people[entry['acting_employee_id']]['full_name']
    return entries


@app.get("/api/bootstrap")
def bootstrap(
    actor: sqlite3.Row = Depends(current_user),
    connection: sqlite3.Connection = Depends(db_connection),
):
    companies = rows_as_dicts(connection.execute(
        "SELECT id, code, name, org_type FROM companies WHERE tenant_id = ? ORDER BY name",
        (TENANT_ID,),
    ).fetchall())
    departments = rows_as_dicts(connection.execute(
        "SELECT id, company_id, parent_id, code, unit_type, name FROM departments WHERE tenant_id = ? ORDER BY name",
        (TENANT_ID,),
    ).fetchall())
    department_lookup = {department["id"]: department for department in departments}
    for department in departments:
        level = 2
        parent_id = department["parent_id"]
        visited = {department["id"]}
        while parent_id and parent_id in department_lookup and parent_id not in visited:
            visited.add(parent_id)
            level += 1
            parent_id = department_lookup[parent_id]["parent_id"]
        department["level"] = level
    positions = rows_as_dicts(connection.execute(
        "SELECT id, department_id, title FROM positions WHERE tenant_id = ? ORDER BY title",
        (TENANT_ID,),
    ).fetchall())
    users = rows_as_dicts(connection.execute(
        """SELECT u.id, u.display_name, u.role, u.department_id, COALESCE(cr.name,
                  CASE u.role WHEN 'admin' THEN '系统管理员' WHEN 'hr' THEN 'HR' WHEN 'manager' THEN '部门主管' WHEN 'approver' THEN '审批人' ELSE '员工' END) AS role_name
           FROM users u LEFT JOIN custom_role_assignments a ON a.user_id = u.id AND a.tenant_id = u.tenant_id
           LEFT JOIN custom_roles cr ON cr.id = a.custom_role_id AND cr.tenant_id = a.tenant_id AND cr.active = 1
           WHERE u.tenant_id = ? AND u.active = 1 ORDER BY u.display_name""",
        (TENANT_ID,),
    ).fetchall())
    leave_types = rows_as_dicts(connection.execute(
        "SELECT id, name FROM leave_types WHERE tenant_id = ? AND active = 1 ORDER BY name",
        (TENANT_ID,),
    ).fetchall())
    if actor["role"] in {"hr", "admin"}:
        budget_scope = None
    elif actor["role"] in {"manager", "approver"} and actor["department_id"]:
        budget_scope = [row["id"] for row in connection.execute(
            """WITH RECURSIVE tree(id) AS (
                   SELECT id FROM departments WHERE tenant_id = ? AND id = ?
                   UNION ALL SELECT d.id FROM departments d JOIN tree t ON d.parent_id = t.id WHERE d.tenant_id = ?
               ) SELECT id FROM tree""",
            (TENANT_ID, actor["department_id"], TENANT_ID),
        ).fetchall()]
    else:
        budget_scope = []
    query = """SELECT b.*, d.name AS department_name, p.title AS position_title
               FROM hc_budgets b JOIN departments d ON d.id = b.department_id
               JOIN positions p ON p.id = b.position_id
               WHERE b.tenant_id = ?"""
    params: list[str] = [TENANT_ID]
    if budget_scope is not None:
        if not budget_scope:
            rows = []
        else:
            placeholders = ",".join("?" for _ in budget_scope)
            query += f" AND b.department_id IN ({placeholders})"
            params.extend(budget_scope)
            rows = connection.execute(query + " ORDER BY d.name, p.title", params).fetchall()
    else:
        rows = connection.execute(query + " ORDER BY d.name, p.title", params).fetchall()
    budgets = []
    for row in rows:
        budget = as_dict(row)
        budget.update(budget_availability(connection, row["id"]))
        budgets.append(budget)
    custom_role = connection.execute(
        """SELECT r.id, r.name FROM custom_role_assignments a JOIN custom_roles r
             ON r.id = a.custom_role_id AND r.tenant_id = a.tenant_id
           WHERE a.tenant_id = ? AND a.user_id = ? AND r.active = 1""",
        (TENANT_ID, actor["id"]),
    ).fetchone()
    if custom_role:
        permissions = [row["permission_code"] for row in connection.execute(
            "SELECT permission_code FROM custom_role_permissions WHERE tenant_id = ? AND custom_role_id = ? AND enabled = 1 ORDER BY permission_code",
            (TENANT_ID, custom_role["id"]),
        ).fetchall()]
        active_role_name = custom_role["name"]
    else:
        permissions = [row["permission_code"] for row in connection.execute(
            "SELECT permission_code FROM role_permissions WHERE tenant_id = ? AND role_code = ? AND enabled = 1 ORDER BY permission_code",
            (TENANT_ID, actor["role"]),
        ).fetchall()]
        active_role_name = None
    return {"current_user": as_dict(actor), "active_role_name": active_role_name, "companies": companies, "departments": departments, "positions": positions, "users": users, "budgets": budgets, "leave_types": leave_types, "permissions": permissions, "organization_metadata": organization_metadata(connection), "organization_counts": rows_as_dicts(connection.execute("SELECT department_id, COUNT(*) AS count FROM employees WHERE tenant_id=? AND status IN ('ACTIVE','SUSPENDED','PENDING_EXIT') GROUP BY department_id", (TENANT_ID,)).fetchall())}


@app.get("/api/summary")
def summary(
    actor: sqlite3.Row = Depends(current_user),
    connection: sqlite3.Connection = Depends(db_connection),
):
    if actor["role"] in {"hr", "admin"}:
        pending = connection.execute("SELECT COUNT(*) n FROM hc_requests WHERE tenant_id = ? AND approval_status = 'PENDING'", (TENANT_ID,)).fetchone()["n"]
        active = connection.execute("SELECT COUNT(*) n FROM employees WHERE tenant_id = ? AND status = 'ACTIVE'", (TENANT_ID,)).fetchone()["n"]
        pre_onboarding = connection.execute("SELECT COUNT(*) n FROM employees WHERE tenant_id = ? AND status = 'PRE_ONBOARDING'", (TENANT_ID,)).fetchone()["n"]
        budget_rows = connection.execute("SELECT id FROM hc_budgets WHERE tenant_id = ?", (TENANT_ID,)).fetchall()
    else:
        pending = connection.execute("SELECT COUNT(*) n FROM hc_requests WHERE tenant_id = ? AND approval_status = 'PENDING' AND approver_user_id = ?", (TENANT_ID, actor["id"])).fetchone()["n"]
        if actor["role"] in {"manager", "approver"}:
            active = connection.execute("SELECT COUNT(*) n FROM employees WHERE tenant_id = ? AND status = 'ACTIVE' AND supervisor_user_id = ?", (TENANT_ID, actor["id"])).fetchone()["n"]
            pre_onboarding = connection.execute("SELECT COUNT(*) n FROM employees WHERE tenant_id = ? AND status = 'PRE_ONBOARDING' AND supervisor_user_id = ?", (TENANT_ID, actor["id"])).fetchone()["n"]
            budget_rows = connection.execute(
                """WITH RECURSIVE tree(id) AS (
                       SELECT id FROM departments WHERE tenant_id = ? AND id = ?
                       UNION ALL SELECT d.id FROM departments d JOIN tree t ON d.parent_id = t.id WHERE d.tenant_id = ?
                   ) SELECT b.id FROM hc_budgets b JOIN tree t ON t.id = b.department_id WHERE b.tenant_id = ?""",
                (TENANT_ID, actor["department_id"], TENANT_ID, TENANT_ID),
            ).fetchall() if actor["department_id"] else []
        else:
            employee = connection.execute("SELECT id FROM employees WHERE tenant_id = ? AND user_id = ?", (TENANT_ID, actor["id"])).fetchone()
            active = 1 if employee and connection.execute("SELECT 1 FROM employees WHERE tenant_id = ? AND id = ? AND status = 'ACTIVE'", (TENANT_ID, employee["id"])).fetchone() else 0
            pre_onboarding = 0
            budget_rows = []
    available = sum(budget_availability(connection, row["id"])["available_count"] for row in budget_rows)
    return {"pending_approvals": pending, "active_employees": active, "pre_onboarding": pre_onboarding, "available_hc": available}


@app.get("/api/hc-requests")
def list_hc_requests(
    status: str | None = Query(default=None),
    actor: sqlite3.Row = Depends(current_user),
    connection: sqlite3.Connection = Depends(db_connection),
):
    query = "SELECT id FROM hc_requests WHERE tenant_id = ?"
    params: list[str] = [TENANT_ID]
    if actor["role"] not in {"hr", "admin"}:
        query += " AND (requester_user_id = ? OR approver_user_id = ?)"
        params.extend([actor["id"], actor["id"]])
    if status:
        query += " AND approval_status = ?"
        params.append(status.upper())
    query += " ORDER BY created_at DESC"
    return [hc_detail(connection, row["id"]) for row in connection.execute(query, params).fetchall()]


@app.get("/api/hc-requests/{request_id}")
def get_hc_request(request_id: str, actor: sqlite3.Row = Depends(current_user), connection: sqlite3.Connection = Depends(db_connection)):
    request = connection.execute(
        "SELECT requester_user_id, approver_user_id FROM hc_requests WHERE tenant_id = ? AND id = ?",
        (TENANT_ID, request_id),
    ).fetchone()
    if request is None or (
        actor["role"] not in {"hr", "admin"}
        and actor["id"] not in {request["requester_user_id"], request["approver_user_id"]}
    ):
        raise HTTPException(status_code=404, detail="HC request not found")
    return hc_detail(connection, request_id)


@app.post("/api/hc-requests", status_code=201)
def post_hc_request(data: HCRequestInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return create_hc_request(connection, actor, data.model_dump())


@app.post("/api/hc-requests/{request_id}/submit")
def post_hc_submit(request_id: str, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return submit_hc_request(connection, actor, request_id)


@app.post("/api/hc-requests/{request_id}/approve")
def post_hc_approve(request_id: str, data: DecisionInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return decide_hc_request(connection, actor, request_id, "APPROVED", data.comment)


@app.post("/api/hc-requests/{request_id}/reject")
def post_hc_reject(request_id: str, data: DecisionInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return decide_hc_request(connection, actor, request_id, "REJECTED", data.comment)


@app.post("/api/hc-requests/{request_id}/withdraw")
def post_hc_withdraw(request_id: str, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return withdraw_hc_request(connection, actor, request_id)


@app.post("/api/hc-requests/{request_id}/close")
def post_hc_close(request_id: str, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return close_hc_request(connection, actor, request_id)


@app.get("/api/offers")
def list_offers(actor: sqlite3.Row = Depends(current_user), connection: sqlite3.Connection = Depends(db_connection)):
    if actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Candidate and Offer records are restricted to HR")
    ids = connection.execute("SELECT id FROM offers WHERE tenant_id = ? ORDER BY created_at DESC", (TENANT_ID,)).fetchall()
    return [offer_detail(connection, row["id"]) for row in ids]


@app.post("/api/offers", status_code=201)
def post_offer(data: OfferInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return create_offer(connection, actor, data.model_dump())


@app.patch("/api/offers/{offer_id}")
def patch_offer(offer_id: str, data: OfferStatusInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return update_offer_status(connection, actor, offer_id, data.status.upper())


@app.get("/api/employees")
def list_employees(
    status: str | None = Query(default=None),
    actor: sqlite3.Row = Depends(current_user),
    connection: sqlite3.Connection = Depends(db_connection),
):
    query = "SELECT id FROM employees WHERE tenant_id = ?"
    params: list[str] = [TENANT_ID]
    if actor["role"] == "employee":
        query += " AND user_id = ?"
        params.append(actor["id"])
    elif actor["role"] not in {"hr", "admin"}:
        query += " AND (supervisor_user_id = ? OR user_id = ?)"
        params.extend([actor["id"], actor["id"]])
    if status:
        query += " AND status = ?"
        params.append(status.upper())
    query += " ORDER BY created_at DESC, employee_no"
    return [employee_detail(connection, row["id"]) for row in connection.execute(query, params).fetchall()]


@app.get("/api/directory")
def employee_directory(actor: sqlite3.Row = Depends(current_user), connection: sqlite3.Connection = Depends(db_connection)):
    return rows_as_dicts(connection.execute(
        """SELECT e.id, e.full_name, d.name AS department_name, p.title AS position_title, e.work_location
           FROM employees e
           JOIN departments d ON d.id = e.department_id AND d.tenant_id = e.tenant_id
           JOIN positions p ON p.id = e.position_id AND p.tenant_id = e.tenant_id
           WHERE e.tenant_id = ? AND e.status = 'ACTIVE'
           ORDER BY d.name, e.full_name""",
        (TENANT_ID,),
    ).fetchall())


@app.post("/api/employees/{employee_id}/confirm-arrival")
def post_confirm_arrival(employee_id: str, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return confirm_arrival(connection, actor, employee_id)


@app.post("/api/employees/{employee_id}/transfer")
def post_employee_transfer(employee_id: str, data: EmployeeTransferInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return transfer_employee(connection, actor, employee_id, data.model_dump())


@app.post("/api/employees/{employee_id}/separation")
def post_employee_separation(employee_id: str, data: EmployeeSeparationInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return terminate_employee(connection, actor, employee_id, data.model_dump())


@app.get("/api/employees/{employee_id}/changes")
def get_employee_changes(employee_id: str, actor: sqlite3.Row = Depends(current_user), connection: sqlite3.Connection = Depends(db_connection)):
    return list_employee_changes(connection, actor, employee_id)


@app.get("/api/audit-logs")
def list_audit_logs(
    actor: sqlite3.Row = Depends(current_user),
    connection: sqlite3.Connection = Depends(db_connection),
):
    if actor["role"] not in {"admin", "hr"}:
        raise HTTPException(status_code=403, detail="Audit logs are restricted to HR and administrators")
    return rows_as_dicts(connection.execute(
        """SELECT a.*, u.display_name AS actor_name FROM audit_logs a
           JOIN users u ON u.id = a.actor_user_id AND u.tenant_id = a.tenant_id
           WHERE a.tenant_id = ? ORDER BY a.created_at DESC LIMIT 100""",
        (TENANT_ID,),
    ).fetchall())


@app.get("/api/attendance/punches")
def get_punches(actor: sqlite3.Row = Depends(current_user), connection: sqlite3.Connection = Depends(db_connection)):
    return list_punches(connection, actor)


@app.post("/api/attendance/punches", status_code=201)
def post_punch(data: AttendancePunchInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return punch_attendance(connection, actor, data.model_dump())


@app.get("/api/attendance/corrections")
def get_attendance_corrections(actor: sqlite3.Row = Depends(current_user), connection: sqlite3.Connection = Depends(db_connection)):
    return list_attendance_corrections(connection, actor)


@app.post("/api/attendance/corrections", status_code=201)
def post_attendance_correction(data: AttendanceCorrectionInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return create_attendance_correction(connection, actor, data.model_dump())


@app.post("/api/attendance/corrections/{correction_id}/approve")
def post_attendance_correction_approve(correction_id: str, data: DecisionInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return decide_attendance_correction(connection, actor, correction_id, "APPROVED", data.comment)


@app.post("/api/attendance/corrections/{correction_id}/reject")
def post_attendance_correction_reject(correction_id: str, data: DecisionInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return decide_attendance_correction(connection, actor, correction_id, "REJECTED", data.comment)


@app.get("/api/my/learning-plans")
def get_my_learning_plans(actor: sqlite3.Row = Depends(current_user), connection: sqlite3.Connection = Depends(db_connection)):
    return list_my_learning_plans(connection, actor)


@app.patch("/api/my/learning-plans/{assignment_id}")
def patch_my_learning_plan(assignment_id: str, data: LearningAssignmentStatusInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return update_my_learning_plan(connection, actor, assignment_id, data.status)


@app.get("/api/leave-requests")
def get_leave_requests(actor: sqlite3.Row = Depends(current_user), connection: sqlite3.Connection = Depends(db_connection)):
    return list_leave_requests(connection, actor)


@app.post("/api/leave-requests", status_code=201)
def post_leave_request(data: LeaveRequestInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return create_leave_request(connection, actor, data.model_dump())


@app.post("/api/leave-requests/{request_id}/approve")
def post_leave_approve(request_id: str, data: DecisionInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return decide_leave(connection, actor, request_id, "APPROVED", data.comment)


@app.post("/api/leave-requests/{request_id}/reject")
def post_leave_reject(request_id: str, data: DecisionInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return decide_leave(connection, actor, request_id, "REJECTED", data.comment)


@app.post("/api/leave-requests/{request_id}/withdraw")
def post_leave_withdraw(request_id: str, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return withdraw_leave(connection, actor, request_id)


@app.post("/api/payroll-batches/preview")
async def post_payroll_preview(file: UploadFile = File(...), actor: sqlite3.Row = Depends(current_user), connection: sqlite3.Connection = Depends(db_connection)):
    if actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Only HR can preview payroll imports")
    content = await file.read()
    return preview_payroll(connection, content)


@app.get("/api/payroll-template")
def get_payroll_template(actor: sqlite3.Row = Depends(current_user)):
    if actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Only HR can download the payroll template")
    workbook = Workbook()
    worksheet = workbook.active
    worksheet.title = "Payslips"
    worksheet.append(["employee_no", "period", "currency", "Base pay", "Allowance", "Deduction"])
    worksheet.freeze_panes = "A2"
    worksheet.auto_filter.ref = "A1:F1"
    stream = BytesIO()
    workbook.save(stream)
    stream.seek(0)
    return StreamingResponse(
        stream,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=hr-payslip-template.xlsx"},
    )


@app.post("/api/payroll-batches/import", status_code=201)
async def post_payroll_import(file: UploadFile = File(...), actor: sqlite3.Row = Depends(current_user)):
    if actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Only HR can import payroll results")
    content = await file.read()
    with transaction() as connection:
        return create_payroll_batch(connection, actor, file.filename or "payslips.xlsx", content)


@app.get("/api/payroll-batches")
def get_payroll_batches(actor: sqlite3.Row = Depends(current_user), connection: sqlite3.Connection = Depends(db_connection)):
    if actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Payroll batches are restricted to HR")
    return list_payroll_batches(connection)


@app.post("/api/payroll-batches/{batch_id}/publish")
def post_payroll_publish(batch_id: str, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return publish_payroll_batch(connection, actor, batch_id)


@app.get("/api/my/payslips")
def get_my_payslips(actor: sqlite3.Row = Depends(current_user), connection: sqlite3.Connection = Depends(db_connection)):
    return list_my_payslips(connection, actor)


@app.get("/api/my/payslips/{payslip_id}")
def get_my_payslip(payslip_id: str, actor: sqlite3.Row = Depends(current_user), connection: sqlite3.Connection = Depends(db_connection)):
    return payslip_detail(connection, payslip_id, actor)


@app.get("/api/salary-changes")
def get_salary_changes(actor: sqlite3.Row = Depends(current_user), connection: sqlite3.Connection = Depends(db_connection)):
    if actor["role"] not in {"hr", "admin", "approver", "manager"}:
        raise HTTPException(status_code=403, detail="Salary change records are restricted")
    return list_salary_changes(connection, actor)


@app.post("/api/salary-changes", status_code=201)
def post_salary_change(data: SalaryChangeInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return create_salary_change(connection, actor, data.model_dump())


@app.post("/api/salary-changes/{change_id}/approve")
def post_salary_change_approve(change_id: str, data: DecisionInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return decide_salary_change(connection, actor, change_id, "APPROVED", data.comment)


@app.post("/api/salary-changes/{change_id}/reject")
def post_salary_change_reject(change_id: str, data: DecisionInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return decide_salary_change(connection, actor, change_id, "REJECTED", data.comment)


@app.get("/api/messages")
def get_messages(actor: sqlite3.Row = Depends(current_user), connection: sqlite3.Connection = Depends(db_connection)):
    return user_messages(connection, actor["id"])


@app.post("/api/messages/{message_id}/read")
def post_message_read(message_id: str, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return mark_message_read(connection, actor["id"], message_id)


@app.get("/api/service-requests")
def get_service_requests(actor: sqlite3.Row = Depends(current_user), connection: sqlite3.Connection = Depends(db_connection)):
    return list_service_requests(connection, actor)


@app.post("/api/service-requests", status_code=201)
def post_service_request(data: ServiceRequestInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return create_service_request(connection, actor, data.model_dump())


@app.get("/api/service-requests/{request_id}")
def get_service_request(request_id: str, actor: sqlite3.Row = Depends(current_user), connection: sqlite3.Connection = Depends(db_connection)):
    return service_request_detail(connection, actor, request_id)


@app.post("/api/service-requests/{request_id}/messages")
def post_service_request_message(request_id: str, data: ServiceRequestMessageInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return add_service_request_message(connection, actor, request_id, data.body)


@app.patch("/api/service-requests/{request_id}")
def patch_service_request_status(request_id: str, data: ServiceRequestStatusInput, actor: sqlite3.Row = Depends(current_user)):
    with transaction() as connection:
        return update_service_request_status(connection, actor, request_id, data.status)
