PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS tenants (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS companies (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    name TEXT NOT NULL,
    code TEXT NOT NULL,
    org_type TEXT NOT NULL DEFAULT 'COMPANY' CHECK (org_type IN ('GROUP', 'COMPANY')),
    UNIQUE (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'hr', 'manager', 'approver', 'employee')),
    department_id TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    UNIQUE (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS role_permissions (
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    role_code TEXT NOT NULL CHECK (role_code IN ('admin', 'hr', 'manager', 'approver', 'employee')),
    permission_code TEXT NOT NULL,
    enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    updated_by TEXT REFERENCES users(id),
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (tenant_id, role_code, permission_code)
);

CREATE TABLE IF NOT EXISTS custom_roles (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    name TEXT NOT NULL,
    base_role TEXT NOT NULL CHECK (base_role IN ('hr', 'manager', 'approver', 'employee')),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (tenant_id, name)
);

CREATE TABLE IF NOT EXISTS custom_role_permissions (
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    custom_role_id TEXT NOT NULL REFERENCES custom_roles(id),
    permission_code TEXT NOT NULL,
    enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    updated_by TEXT REFERENCES users(id),
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (tenant_id, custom_role_id, permission_code)
);

CREATE TABLE IF NOT EXISTS custom_role_assignments (
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    user_id TEXT NOT NULL REFERENCES users(id),
    custom_role_id TEXT NOT NULL REFERENCES custom_roles(id),
    assigned_by TEXT NOT NULL REFERENCES users(id),
    assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (tenant_id, user_id)
);

CREATE TABLE IF NOT EXISTS blacklist_entries (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    full_name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    subject_type TEXT NOT NULL CHECK (subject_type IN ('CANDIDATE', 'FORMER_EMPLOYEE', 'OTHER')),
    reason TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'REVOKED')),
    expires_on TEXT,
    created_by TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_by TEXT REFERENCES users(id),
    revoked_at TEXT,
    CHECK (phone IS NOT NULL OR email IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS service_requests (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    request_no TEXT NOT NULL,
    requester_user_id TEXT NOT NULL REFERENCES users(id),
    category TEXT NOT NULL CHECK (category IN ('PEOPLE', 'PAYROLL', 'ATTENDANCE', 'BENEFITS', 'OTHER')),
    subject TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('OPEN', 'IN_PROGRESS', 'WAITING_EMPLOYEE', 'RESOLVED', 'CLOSED')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_at TEXT,
    closed_at TEXT,
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, request_no)
);

CREATE TABLE IF NOT EXISTS service_request_messages (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    request_id TEXT NOT NULL,
    sender_user_id TEXT NOT NULL REFERENCES users(id),
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (tenant_id, request_id) REFERENCES service_requests(tenant_id, id)
);

CREATE TABLE IF NOT EXISTS departments (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    company_id TEXT NOT NULL REFERENCES companies(id),
    parent_id TEXT REFERENCES departments(id),
    code TEXT NOT NULL,
    unit_type TEXT NOT NULL DEFAULT 'DEPARTMENT' CHECK (unit_type IN ('BUSINESS_UNIT', 'BUSINESS_DIVISION', 'DEPARTMENT', 'TEAM', 'OTHER')),
    name TEXT NOT NULL,
    UNIQUE (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS positions (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    department_id TEXT NOT NULL REFERENCES departments(id),
    title TEXT NOT NULL,
    UNIQUE (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS employees (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    company_id TEXT NOT NULL REFERENCES companies(id),
    employee_no TEXT NOT NULL,
    user_id TEXT REFERENCES users(id),
    full_name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    department_id TEXT NOT NULL REFERENCES departments(id),
    position_id TEXT NOT NULL REFERENCES positions(id),
    supervisor_user_id TEXT REFERENCES users(id),
    work_location TEXT NOT NULL,
    employment_type TEXT NOT NULL,
    hire_date TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('PRE_ONBOARDING', 'ACTIVE', 'PENDING_EXIT', 'SEPARATED', 'CANCELLED')),
    source_offer_id TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (tenant_id, employee_no),
    UNIQUE (tenant_id, user_id)
);

CREATE TABLE IF NOT EXISTS employee_changes (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    employee_id TEXT NOT NULL REFERENCES employees(id),
    change_type TEXT NOT NULL CHECK (change_type IN ('TRANSFER', 'SEPARATION')),
    separation_type TEXT CHECK (separation_type IS NULL OR separation_type IN ('VOLUNTARY', 'INVOLUNTARY', 'OTHER')),
    effective_date TEXT NOT NULL,
    reason TEXT NOT NULL,
    before_json TEXT NOT NULL,
    after_json TEXT NOT NULL,
    actor_user_id TEXT NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS hc_budgets (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    company_id TEXT NOT NULL REFERENCES companies(id),
    department_id TEXT NOT NULL REFERENCES departments(id),
    position_id TEXT NOT NULL REFERENCES positions(id),
    planned_count INTEGER NOT NULL CHECK (planned_count >= 0),
    period_label TEXT NOT NULL DEFAULT '年度计划',
    UNIQUE (tenant_id, company_id, department_id, position_id, period_label)
);

CREATE TABLE IF NOT EXISTS hc_requests (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    request_no TEXT NOT NULL,
    budget_id TEXT NOT NULL REFERENCES hc_budgets(id),
    company_id TEXT NOT NULL REFERENCES companies(id),
    department_id TEXT NOT NULL REFERENCES departments(id),
    position_id TEXT NOT NULL REFERENCES positions(id),
    requested_count INTEGER NOT NULL CHECK (requested_count > 0),
    remaining_count INTEGER NOT NULL DEFAULT 0 CHECK (remaining_count >= 0),
    reserved_count INTEGER NOT NULL DEFAULT 0 CHECK (reserved_count >= 0),
    reason TEXT NOT NULL,
    work_location TEXT NOT NULL,
    needed_by TEXT NOT NULL,
    requester_user_id TEXT NOT NULL REFERENCES users(id),
    approver_user_id TEXT NOT NULL REFERENCES users(id),
    approval_status TEXT NOT NULL CHECK (approval_status IN ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN')),
    recruitment_status TEXT CHECK (recruitment_status IN ('OPEN', 'RESERVED', 'FILLED', 'CLOSED')),
    approval_comment TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (tenant_id, request_no)
);

CREATE TABLE IF NOT EXISTS candidates (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    hc_request_id TEXT NOT NULL REFERENCES hc_requests(id),
    full_name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    recruiter_user_id TEXT NOT NULL REFERENCES users(id),
    note TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS offers (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    candidate_id TEXT NOT NULL REFERENCES candidates(id),
    hc_request_id TEXT NOT NULL REFERENCES hc_requests(id),
    planned_hire_date TEXT NOT NULL,
    work_location TEXT NOT NULL,
    employment_type TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('DRAFT', 'SENT', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'CANCELLED')),
    employee_id TEXT REFERENCES employees(id),
    sent_at TEXT,
    accepted_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS approval_actions (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    business_type TEXT NOT NULL,
    business_id TEXT NOT NULL,
    actor_user_id TEXT NOT NULL REFERENCES users(id),
    action TEXT NOT NULL,
    comment TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    actor_user_id TEXT NOT NULL REFERENCES users(id),
    action TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    resource_id TEXT NOT NULL,
    summary TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS attendance_punches (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    employee_id TEXT NOT NULL REFERENCES employees(id),
    punch_type TEXT NOT NULL CHECK (punch_type IN ('IN', 'OUT')),
    server_at TEXT NOT NULL,
    client_at TEXT,
    device_id TEXT,
    location_lat REAL,
    location_lng REAL,
    idempotency_key TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (tenant_id, employee_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS attendance_corrections (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    employee_id TEXT NOT NULL REFERENCES employees(id),
    correction_date TEXT NOT NULL,
    punch_type TEXT NOT NULL CHECK (punch_type IN ('IN', 'OUT')),
    requested_at TEXT NOT NULL,
    reason TEXT NOT NULL,
    approver_user_id TEXT NOT NULL REFERENCES users(id),
    status TEXT NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    approval_comment TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS learning_assignments (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    employee_id TEXT NOT NULL REFERENCES employees(id),
    title TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    due_date TEXT,
    estimated_minutes INTEGER NOT NULL DEFAULT 0 CHECK (estimated_minutes >= 0),
    status TEXT NOT NULL CHECK (status IN ('ASSIGNED', 'IN_PROGRESS', 'COMPLETED')),
    assigned_by TEXT REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TEXT
);

CREATE TABLE IF NOT EXISTS leave_types (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    name TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    UNIQUE (tenant_id, name)
);

CREATE TABLE IF NOT EXISTS leave_requests (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    employee_id TEXT NOT NULL REFERENCES employees(id),
    leave_type_id TEXT NOT NULL REFERENCES leave_types(id),
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    reason TEXT NOT NULL,
    approver_user_id TEXT NOT NULL REFERENCES users(id),
    status TEXT NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN')),
    approval_comment TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS payroll_batches (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    company_id TEXT NOT NULL REFERENCES companies(id),
    period TEXT NOT NULL,
    currency TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('DRAFT', 'VALIDATED', 'PUBLISHED', 'WITHDRAWN')),
    source_filename TEXT NOT NULL,
    uploaded_by TEXT NOT NULL REFERENCES users(id),
    published_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS payslips (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    batch_id TEXT NOT NULL REFERENCES payroll_batches(id),
    employee_id TEXT NOT NULL REFERENCES employees(id),
    period TEXT NOT NULL,
    currency TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (tenant_id, batch_id, employee_id)
);

CREATE TABLE IF NOT EXISTS payslip_items (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    payslip_id TEXT NOT NULL REFERENCES payslips(id),
    item_name TEXT NOT NULL,
    amount TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS salary_changes (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    employee_id TEXT NOT NULL REFERENCES employees(id),
    old_amount TEXT NOT NULL,
    new_amount TEXT NOT NULL,
    currency TEXT NOT NULL,
    effective_date TEXT NOT NULL,
    reason TEXT NOT NULL,
    requester_user_id TEXT NOT NULL REFERENCES users(id),
    approver_user_id TEXT NOT NULL REFERENCES users(id),
    status TEXT NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN')),
    approval_comment TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS inbox_messages (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    recipient_user_id TEXT NOT NULL REFERENCES users(id),
    event_type TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    business_type TEXT,
    business_id TEXT,
    read_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_hc_tenant_status ON hc_requests(tenant_id, approval_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_employee_tenant_status ON employees(tenant_id, status, department_id);
CREATE INDEX IF NOT EXISTS idx_offers_tenant_status ON offers(tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_punches_tenant_employee ON attendance_punches(tenant_id, employee_id, server_at DESC);
CREATE INDEX IF NOT EXISTS idx_corrections_employee_date ON attendance_corrections(tenant_id, employee_id, correction_date DESC);
CREATE INDEX IF NOT EXISTS idx_corrections_approver_status ON attendance_corrections(tenant_id, approver_user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_learning_employee_status ON learning_assignments(tenant_id, employee_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_leave_tenant_status ON leave_requests(tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payslip_tenant_employee ON payslips(tenant_id, employee_id, period DESC);
CREATE INDEX IF NOT EXISTS idx_inbox_tenant_recipient ON inbox_messages(tenant_id, recipient_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_blacklist_tenant_status ON blacklist_entries(tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_service_requests_tenant_status ON service_requests(tenant_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_service_requests_requester ON service_requests(tenant_id, requester_user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_service_request_messages_request ON service_request_messages(tenant_id, request_id, created_at);

-- Compatibility metadata for the original demonstration UI. The Prisma model
-- is the authoritative production architecture.
CREATE UNIQUE INDEX IF NOT EXISTS idx_employee_tenant_identity ON employees(tenant_id,id);
CREATE TABLE IF NOT EXISTS organization_metadata (
    tenant_id TEXT NOT NULL REFERENCES tenants(id),
    org_id TEXT NOT NULL,
    cost_center_code TEXT NOT NULL DEFAULT '',
    cost_center_name TEXT NOT NULL DEFAULT '',
    primary_employee_id TEXT,
    acting_employee_id TEXT,
    acting_from TEXT,
    acting_to TEXT,
    PRIMARY KEY (tenant_id, org_id),
    FOREIGN KEY (tenant_id, primary_employee_id) REFERENCES employees(tenant_id, id),
    FOREIGN KEY (tenant_id, acting_employee_id) REFERENCES employees(tenant_id, id)
);
