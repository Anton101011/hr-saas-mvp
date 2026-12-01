from __future__ import annotations

import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

from .permissions import DEFAULT_ROLE_PERMISSIONS, PERMISSION_CATALOG

BASE_DIR = Path(__file__).resolve().parents[2]
DB_PATH = Path(os.environ.get("HR_MVP_DB", BASE_DIR / "data" / "hr_saas.sqlite3"))
SCHEMA_PATH = Path(__file__).with_name("schema.sql")


def connect() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(DB_PATH, timeout=10, isolation_level=None, check_same_thread=False)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    connection.execute("PRAGMA busy_timeout = 10000")
    return connection


@contextmanager
def transaction() -> Iterator[sqlite3.Connection]:
    connection = connect()
    try:
        connection.execute("BEGIN IMMEDIATE")
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def initialize() -> None:
    with connect() as connection:
        connection.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))
        company_columns = {row["name"] for row in connection.execute("PRAGMA table_info(companies)").fetchall()}
        if "code" not in company_columns:
            connection.execute("ALTER TABLE companies ADD COLUMN code TEXT NOT NULL DEFAULT ''")
        if "org_type" not in company_columns:
            connection.execute("ALTER TABLE companies ADD COLUMN org_type TEXT NOT NULL DEFAULT 'COMPANY' CHECK (org_type IN ('GROUP', 'COMPANY'))")
        connection.execute("UPDATE companies SET code = 'CMP-' || upper(substr(id, 1, 8)) WHERE code = ''")
        department_columns = {row["name"] for row in connection.execute("PRAGMA table_info(departments)").fetchall()}
        if "code" not in department_columns:
            connection.execute("ALTER TABLE departments ADD COLUMN code TEXT NOT NULL DEFAULT ''")
        if "unit_type" not in department_columns:
            connection.execute("ALTER TABLE departments ADD COLUMN unit_type TEXT NOT NULL DEFAULT 'DEPARTMENT' CHECK (unit_type IN ('BUSINESS_UNIT', 'BUSINESS_DIVISION', 'DEPARTMENT', 'TEAM', 'OTHER'))")
        connection.execute("UPDATE departments SET code = 'ORG-' || upper(substr(id, 1, 8)) WHERE code = ''")
        connection.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_company_tenant_code ON companies(tenant_id, code)")
        connection.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_department_tenant_code ON departments(tenant_id, code)")
        if connection.execute("SELECT 1 FROM tenants WHERE id = 'tenant-demo'").fetchone():
            connection.execute("UPDATE departments SET unit_type = 'BUSINESS_UNIT' WHERE tenant_id = 'tenant-demo' AND id = 'dept-ops' AND parent_id IS NULL")
            connection.executemany(
                "INSERT OR IGNORE INTO departments (id, tenant_id, company_id, parent_id, code, unit_type, name) VALUES (?, 'tenant-demo', 'company-demo', ?, ?, 'DEPARTMENT', ?)",
                [
                    ("dept-ops-l1", "dept-ops", "ORG-OPS-L1", "Operations"),
                    ("dept-ops-l2", "dept-ops-l1", "ORG-OPS-L2", "Fulfillment"),
                ],
            )
            connection.execute(
                "UPDATE departments SET parent_id = 'dept-ops-l2' WHERE tenant_id = 'tenant-demo' AND id = 'dept-support' AND parent_id = 'dept-ops'"
            )
        employee_change_columns = {row["name"] for row in connection.execute("PRAGMA table_info(employee_changes)").fetchall()}
        if "separation_type" not in employee_change_columns:
            connection.execute(
                """ALTER TABLE employee_changes ADD COLUMN separation_type TEXT
                   CHECK (separation_type IS NULL OR separation_type IN ('VOLUNTARY', 'INVOLUNTARY', 'OTHER'))"""
            )
        connection.execute("UPDATE employee_changes SET separation_type = 'OTHER' WHERE change_type = 'SEPARATION' AND separation_type IS NULL")
        if connection.execute("SELECT 1 FROM tenants WHERE id = 'tenant-demo'").fetchone():
            connection.execute("UPDATE employees SET user_id = 'u-employee' WHERE tenant_id = 'tenant-demo' AND id = 'emp-1002' AND user_id IS NULL")
            for leave_id, name in [("leave-annual", "Annual leave"), ("leave-sick", "Sick leave"), ("leave-personal", "Personal leave"), ("leave-unpaid", "Unpaid leave")]:
                connection.execute(
                    "INSERT OR IGNORE INTO leave_types (id, tenant_id, name) VALUES (?, 'tenant-demo', ?)",
                    (leave_id, name),
                )
            seed_learning_assignment(connection)
            seed_role_permissions(connection)
            return

        connection.execute("INSERT INTO tenants (id, name) VALUES (?, ?)", ("tenant-demo", "Northstar Demo"))
        connection.execute(
            "INSERT INTO companies (id, tenant_id, name, code, org_type) VALUES (?, ?, ?, ?, ?)",
            ("company-demo", "tenant-demo", "Northstar", "CMP-NORTHSTAR", "COMPANY"),
        )

        departments = [
            ("dept-ops", "Operations BU", None, "BUSINESS_UNIT"),
            ("dept-ops-l1", "Operations", "dept-ops", "DEPARTMENT"),
            ("dept-ops-l2", "Fulfillment", "dept-ops-l1", "DEPARTMENT"),
            ("dept-support", "Customer Support", "dept-ops-l2", "DEPARTMENT"),
            ("dept-people", "People", None, "BUSINESS_DIVISION"),
        ]
        for department_id, name, parent_id, unit_type in departments:
            connection.execute(
                "INSERT INTO departments (id, tenant_id, company_id, parent_id, code, unit_type, name) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (department_id, "tenant-demo", "company-demo", parent_id, f"ORG-{department_id.upper()}", unit_type, name),
            )

        users = [
            ("u-admin", "Workspace Admin", "admin", "dept-people"),
            ("u-hr", "Alex Morgan", "hr", "dept-people"),
            ("u-manager", "Jamie Chen", "manager", "dept-ops"),
            ("u-approver", "Taylor Reed", "approver", "dept-ops"),
            ("u-employee", "Jordan Lee", "employee", "dept-support"),
        ]
        connection.executemany(
            "INSERT INTO users (id, tenant_id, display_name, role, department_id) VALUES (?, 'tenant-demo', ?, ?, ?)",
            users,
        )

        positions = [
            ("pos-ops", "dept-ops", "Operations Associate"),
            ("pos-support", "dept-support", "Customer Support Specialist"),
            ("pos-people", "dept-people", "People Partner"),
        ]
        connection.executemany(
            "INSERT INTO positions (id, tenant_id, department_id, title) VALUES (?, 'tenant-demo', ?, ?)",
            positions,
        )

        connection.execute(
            "INSERT INTO hc_budgets (id, tenant_id, company_id, department_id, position_id, planned_count) VALUES (?, 'tenant-demo', 'company-demo', 'dept-support', 'pos-support', 6)",
            ("budget-support",),
        )

        employees = [
            ("emp-1001", "1001", "Jamie Chen", "dept-ops", "pos-ops", "u-approver"),
            ("emp-1002", "1002", "Jordan Lee", "dept-support", "pos-support", "u-manager"),
        ]
        for employee_id, employee_no, name, department_id, position_id, supervisor_id in employees:
            connection.execute(
                """INSERT INTO employees
                   (id, tenant_id, company_id, employee_no, full_name, department_id, position_id,
                    supervisor_user_id, work_location, employment_type, hire_date, status)
                   VALUES (?, 'tenant-demo', 'company-demo', ?, ?, ?, ?, ?, 'Head Office', 'Full-time', '2024-01-15', 'ACTIVE')""",
                (employee_id, employee_no, name, department_id, position_id, supervisor_id),
            )
        connection.execute("UPDATE employees SET user_id = 'u-employee' WHERE tenant_id = 'tenant-demo' AND id = 'emp-1002'")
        for leave_id, name in [("leave-annual", "Annual leave"), ("leave-sick", "Sick leave"), ("leave-personal", "Personal leave"), ("leave-unpaid", "Unpaid leave")]:
            connection.execute(
                "INSERT OR IGNORE INTO leave_types (id, tenant_id, name) VALUES (?, 'tenant-demo', ?)",
                (leave_id, name),
            )
        seed_learning_assignment(connection)
        seed_role_permissions(connection)


def seed_learning_assignment(connection: sqlite3.Connection) -> None:
    connection.execute(
        """INSERT OR IGNORE INTO learning_assignments
           (id, tenant_id, employee_id, title, summary, due_date, estimated_minutes, status, assigned_by)
           VALUES ('learning-security-emp-1002', 'tenant-demo', 'emp-1002', ?, ?, ?, 20, 'ASSIGNED', 'u-hr')""",
        ("信息安全与个人信息保护", "完成员工信息安全基础学习计划。", "2026-11-15"),
    )


def seed_role_permissions(connection: sqlite3.Connection) -> None:
    for role_code, allowed in DEFAULT_ROLE_PERMISSIONS.items():
        for permission_code in PERMISSION_CATALOG:
            connection.execute(
                """INSERT OR IGNORE INTO role_permissions (tenant_id, role_code, permission_code, enabled)
                   VALUES ('tenant-demo', ?, ?, ?)""",
                (role_code, permission_code, int(permission_code in allowed)),
            )


def as_dict(row: sqlite3.Row | None) -> dict | None:
    return dict(row) if row is not None else None


def rows_as_dicts(rows: list[sqlite3.Row]) -> list[dict]:
    return [dict(row) for row in rows]
