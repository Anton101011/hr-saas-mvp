from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation

from fastapi import HTTPException

from .db import as_dict


TENANT_ID = "tenant-demo"


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def new_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:12]}"


def require_row(connection: sqlite3.Connection, query: str, params: tuple, detail: str) -> sqlite3.Row:
    row = connection.execute(query, params).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail=detail)
    return row


def audit(connection: sqlite3.Connection, actor_id: str, action: str, resource_type: str, resource_id: str, summary: str) -> None:
    connection.execute(
        "INSERT INTO audit_logs (id, tenant_id, actor_user_id, action, resource_type, resource_id, summary) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (new_id("audit"), TENANT_ID, actor_id, action, resource_type, resource_id, summary),
    )


def approval_action(connection: sqlite3.Connection, actor_id: str, business_type: str, business_id: str, action: str, comment: str = "") -> None:
    connection.execute(
        "INSERT INTO approval_actions (id, tenant_id, business_type, business_id, actor_user_id, action, comment) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (new_id("action"), TENANT_ID, business_type, business_id, actor_id, action, comment.strip() or None),
    )


def notify(connection: sqlite3.Connection, recipient_id: str, event_type: str, title: str, body: str, business_type: str, business_id: str) -> None:
    connection.execute(
        """INSERT INTO inbox_messages
           (id, tenant_id, recipient_user_id, event_type, title, body, business_type, business_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
        (new_id("message"), TENANT_ID, recipient_id, event_type, title, body, business_type, business_id),
    )


def budget_availability(connection: sqlite3.Connection, budget_id: str) -> dict:
    budget = require_row(
        connection,
        "SELECT * FROM hc_budgets WHERE tenant_id = ? AND id = ?",
        (TENANT_ID, budget_id),
        "HC budget not found",
    )
    active = connection.execute(
        "SELECT COUNT(*) AS count FROM employees WHERE tenant_id = ? AND department_id = ? AND position_id = ? AND status = 'ACTIVE'",
        (TENANT_ID, budget["department_id"], budget["position_id"]),
    ).fetchone()["count"]
    pre_onboarding = connection.execute(
        "SELECT COUNT(*) AS count FROM employees WHERE tenant_id = ? AND department_id = ? AND position_id = ? AND status = 'PRE_ONBOARDING'",
        (TENANT_ID, budget["department_id"], budget["position_id"]),
    ).fetchone()["count"]
    open_hc = connection.execute(
        "SELECT COALESCE(SUM(remaining_count), 0) AS count FROM hc_requests WHERE tenant_id = ? AND budget_id = ? AND approval_status = 'APPROVED' AND recruitment_status IN ('OPEN', 'RESERVED')",
        (TENANT_ID, budget_id),
    ).fetchone()["count"]
    committed = active + pre_onboarding + open_hc
    return {
        "planned_count": budget["planned_count"],
        "active_count": active,
        "pre_onboarding_count": pre_onboarding,
        "open_hc_count": open_hc,
        "available_count": max(0, budget["planned_count"] - committed),
    }


def set_recruitment_status(connection: sqlite3.Connection, request_id: str) -> None:
    request = require_row(
        connection,
        "SELECT remaining_count, reserved_count, recruitment_status FROM hc_requests WHERE tenant_id = ? AND id = ?",
        (TENANT_ID, request_id),
        "HC request not found",
    )
    if request["recruitment_status"] == "CLOSED":
        return
    if request["remaining_count"] > 0:
        status = "OPEN"
    elif request["reserved_count"] > 0:
        status = "RESERVED"
    else:
        status = "FILLED"
    connection.execute(
        "UPDATE hc_requests SET recruitment_status = ?, updated_at = ? WHERE tenant_id = ? AND id = ?",
        (status, now_iso(), TENANT_ID, request_id),
    )


def hc_detail(connection: sqlite3.Connection, request_id: str) -> dict:
    request = require_row(
        connection,
        """SELECT h.*, d.name AS department_name, p.title AS position_title,
                  requester.display_name AS requester_name, approver.display_name AS approver_name,
                  b.planned_count
           FROM hc_requests h
           JOIN departments d ON d.id = h.department_id AND d.tenant_id = h.tenant_id
           JOIN positions p ON p.id = h.position_id AND p.tenant_id = h.tenant_id
           JOIN users requester ON requester.id = h.requester_user_id AND requester.tenant_id = h.tenant_id
           JOIN users approver ON approver.id = h.approver_user_id AND approver.tenant_id = h.tenant_id
           JOIN hc_budgets b ON b.id = h.budget_id AND b.tenant_id = h.tenant_id
           WHERE h.tenant_id = ? AND h.id = ?""",
        (TENANT_ID, request_id),
        "HC request not found",
    )
    result = as_dict(request)
    result["budget"] = budget_availability(connection, request["budget_id"])
    result["approval_history"] = [
        dict(row)
        for row in connection.execute(
            """SELECT a.action, a.comment, a.created_at, u.display_name AS actor_name
               FROM approval_actions a JOIN users u ON u.id = a.actor_user_id AND u.tenant_id = a.tenant_id
               WHERE a.tenant_id = ? AND a.business_type = 'HC_REQUEST' AND a.business_id = ?
               ORDER BY a.created_at""",
            (TENANT_ID, request_id),
        ).fetchall()
    ]
    return result


def create_hc_request(connection: sqlite3.Connection, actor: sqlite3.Row, data: dict) -> dict:
    if actor["role"] not in {"manager", "hr", "admin"}:
        raise HTTPException(status_code=403, detail="Only a manager or HR can request headcount")

    department = require_row(
        connection,
        "SELECT * FROM departments WHERE tenant_id = ? AND id = ?",
        (TENANT_ID, data["department_id"]),
        "Department not found",
    )
    position = require_row(
        connection,
        "SELECT * FROM positions WHERE tenant_id = ? AND id = ?",
        (TENANT_ID, data["position_id"]),
        "Position not found",
    )
    if position["department_id"] != department["id"]:
        raise HTTPException(status_code=422, detail="Position must belong to the selected department")
    if actor["role"] == "manager":
        visible = connection.execute(
            """WITH RECURSIVE tree(id) AS (
                   SELECT id FROM departments WHERE id = ? AND tenant_id = ?
                   UNION ALL
                   SELECT d.id FROM departments d JOIN tree t ON d.parent_id = t.id WHERE d.tenant_id = ?
               ) SELECT 1 FROM tree WHERE id = ?""",
            (actor["department_id"], TENANT_ID, TENANT_ID, department["id"]),
        ).fetchone()
        if visible is None:
            raise HTTPException(status_code=403, detail="Managers can only request HC for their department tree")
    budget = connection.execute(
        "SELECT * FROM hc_budgets WHERE tenant_id = ? AND department_id = ? AND position_id = ?",
        (TENANT_ID, department["id"], position["id"]),
    ).fetchone()
    if budget is None:
        raise HTTPException(status_code=409, detail="No HC budget is configured for this position")
    approver = require_row(
        connection,
        "SELECT * FROM users WHERE tenant_id = ? AND id = ? AND active = 1",
        (TENANT_ID, data["approver_user_id"]),
        "Approver not found",
    )
    if approver["role"] not in {"approver", "manager", "hr", "admin"}:
        raise HTTPException(status_code=422, detail="Selected user cannot approve HC requests")
    if approver["id"] == actor["id"]:
        raise HTTPException(status_code=422, detail="The requester cannot approve their own HC request")
    needed_by = date.fromisoformat(data["needed_by"])
    if needed_by < date.today():
        raise HTTPException(status_code=422, detail="Needed-by date cannot be in the past")

    request_id = new_id("hc")
    request_no = f"HC-{datetime.now().strftime('%y%m%d')}-{uuid.uuid4().hex[:4].upper()}"
    connection.execute(
        """INSERT INTO hc_requests
           (id, tenant_id, request_no, budget_id, company_id, department_id, position_id,
            requested_count, reason, work_location, needed_by, requester_user_id, approver_user_id, approval_status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT')""",
        (
            request_id, TENANT_ID, request_no, budget["id"], department["company_id"], department["id"],
            position["id"], data["requested_count"], data["reason"].strip(), data["work_location"].strip(),
            data["needed_by"], actor["id"], approver["id"],
        ),
    )
    audit(connection, actor["id"], "CREATE", "HC_REQUEST", request_id, f"Created {request_no}")
    return hc_detail(connection, request_id)


def submit_hc_request(connection: sqlite3.Connection, actor: sqlite3.Row, request_id: str) -> dict:
    request = require_row(
        connection,
        "SELECT * FROM hc_requests WHERE tenant_id = ? AND id = ?",
        (TENANT_ID, request_id),
        "HC request not found",
    )
    if actor["id"] != request["requester_user_id"] and actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="You cannot submit this request")
    if request["approval_status"] != "DRAFT":
        raise HTTPException(status_code=409, detail="Only draft HC requests can be submitted")
    connection.execute(
        "UPDATE hc_requests SET approval_status = 'PENDING', updated_at = ? WHERE tenant_id = ? AND id = ?",
        (now_iso(), TENANT_ID, request_id),
    )
    approval_action(connection, actor["id"], "HC_REQUEST", request_id, "SUBMITTED")
    notify(connection, request["approver_user_id"], "HC_APPROVAL", "新的 HC 审批", f"{request['request_no']} 等待你审批", "HC_REQUEST", request_id)
    audit(connection, actor["id"], "SUBMIT", "HC_REQUEST", request_id, "Submitted for approval")
    return hc_detail(connection, request_id)


def decide_hc_request(connection: sqlite3.Connection, actor: sqlite3.Row, request_id: str, decision: str, comment: str) -> dict:
    request = require_row(
        connection,
        "SELECT * FROM hc_requests WHERE tenant_id = ? AND id = ?",
        (TENANT_ID, request_id),
        "HC request not found",
    )
    if actor["id"] != request["approver_user_id"] and actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="This request is assigned to another approver")
    if request["approval_status"] != "PENDING":
        raise HTTPException(status_code=409, detail="This HC request is no longer pending")
    if decision == "REJECTED" and not comment.strip():
        raise HTTPException(status_code=422, detail="A rejection reason is required")

    if decision == "APPROVED":
        availability = budget_availability(connection, request["budget_id"])
        if availability["available_count"] < request["requested_count"]:
            raise HTTPException(status_code=409, detail="Not enough HC budget remains for this request")
        recruitment_status = "OPEN"
        remaining = request["requested_count"]
    else:
        recruitment_status = None
        remaining = 0

    connection.execute(
        """UPDATE hc_requests
           SET approval_status = ?, recruitment_status = ?, remaining_count = ?, approval_comment = ?, updated_at = ?
           WHERE tenant_id = ? AND id = ?""",
        (decision, recruitment_status, remaining, comment.strip() or None, now_iso(), TENANT_ID, request_id),
    )
    approval_action(connection, actor["id"], "HC_REQUEST", request_id, decision, comment)
    notify(connection, request["requester_user_id"], "HC_RESULT", "HC 审批已完成", f"{request['request_no']}：{'已批准' if decision == 'APPROVED' else '已驳回'}", "HC_REQUEST", request_id)
    audit(connection, actor["id"], decision, "HC_REQUEST", request_id, comment.strip() or f"HC request {decision.lower()}")
    return hc_detail(connection, request_id)


def withdraw_hc_request(connection: sqlite3.Connection, actor: sqlite3.Row, request_id: str) -> dict:
    request = require_row(connection, "SELECT * FROM hc_requests WHERE tenant_id = ? AND id = ?", (TENANT_ID, request_id), "HC request not found")
    if actor["id"] != request["requester_user_id"] and actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="You cannot withdraw this request")
    if request["approval_status"] not in {"DRAFT", "PENDING"}:
        raise HTTPException(status_code=409, detail="Only a draft or pending request can be withdrawn")
    connection.execute(
        "UPDATE hc_requests SET approval_status = 'WITHDRAWN', updated_at = ? WHERE tenant_id = ? AND id = ?",
        (now_iso(), TENANT_ID, request_id),
    )
    approval_action(connection, actor["id"], "HC_REQUEST", request_id, "WITHDRAWN")
    audit(connection, actor["id"], "WITHDRAW", "HC_REQUEST", request_id, "Request withdrawn")
    return hc_detail(connection, request_id)


def close_hc_request(connection: sqlite3.Connection, actor: sqlite3.Row, request_id: str) -> dict:
    if actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Only HR can close HC recruitment")
    request = require_row(connection, "SELECT * FROM hc_requests WHERE tenant_id = ? AND id = ?", (TENANT_ID, request_id), "HC request not found")
    if request["approval_status"] != "APPROVED" or request["recruitment_status"] in {"FILLED", "CLOSED"}:
        raise HTTPException(status_code=409, detail="This HC request cannot be closed")
    if request["reserved_count"] > 0:
        raise HTTPException(status_code=409, detail="Cancel accepted Offers before closing this HC request")
    connection.execute(
        "UPDATE hc_requests SET remaining_count = 0, recruitment_status = 'CLOSED', updated_at = ? WHERE tenant_id = ? AND id = ?",
        (now_iso(), TENANT_ID, request_id),
    )
    audit(connection, actor["id"], "CLOSE_RECRUITING", "HC_REQUEST", request_id, "Closed remaining HC slots")
    return hc_detail(connection, request_id)


def create_offer(connection: sqlite3.Connection, actor: sqlite3.Row, data: dict) -> dict:
    if actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Only HR can create an Offer")
    request = require_row(
        connection,
        "SELECT * FROM hc_requests WHERE tenant_id = ? AND id = ?",
        (TENANT_ID, data["hc_request_id"]),
        "HC request not found",
    )
    if request["approval_status"] != "APPROVED" or request["recruitment_status"] in {"FILLED", "CLOSED"}:
        raise HTTPException(status_code=409, detail="Offer must be linked to an open approved HC request")
    if request["remaining_count"] <= 0:
        raise HTTPException(status_code=409, detail="No unreserved HC slot remains for this request")
    prevent_blacklisted_offer(connection, data)

    candidate_id = new_id("candidate")
    offer_id = new_id("offer")
    connection.execute(
        """INSERT INTO candidates
           (id, tenant_id, hc_request_id, full_name, phone, email, recruiter_user_id, note)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
        (candidate_id, TENANT_ID, request["id"], data["full_name"].strip(), data.get("phone"), data.get("email"), actor["id"], data.get("note")),
    )
    connection.execute(
        """INSERT INTO offers
           (id, tenant_id, candidate_id, hc_request_id, planned_hire_date, work_location, employment_type, status, sent_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'SENT', ?)""",
        (offer_id, TENANT_ID, candidate_id, request["id"], data["planned_hire_date"], data["work_location"], data["employment_type"], now_iso()),
    )
    audit(connection, actor["id"], "CREATE", "OFFER", offer_id, f"Offer sent to {data['full_name'].strip()}")
    return offer_detail(connection, offer_id)


def offer_detail(connection: sqlite3.Connection, offer_id: str) -> dict:
    row = require_row(
        connection,
        """SELECT o.*, c.full_name, c.phone, c.email, h.request_no, h.position_id,
                  p.title AS position_title, h.department_id, d.name AS department_name
           FROM offers o
           JOIN candidates c ON c.id = o.candidate_id AND c.tenant_id = o.tenant_id
           JOIN hc_requests h ON h.id = o.hc_request_id AND h.tenant_id = o.tenant_id
           JOIN positions p ON p.id = h.position_id AND p.tenant_id = h.tenant_id
           JOIN departments d ON d.id = h.department_id AND d.tenant_id = h.tenant_id
           WHERE o.tenant_id = ? AND o.id = ?""",
        (TENANT_ID, offer_id),
        "Offer not found",
    )
    return as_dict(row)


def update_offer_status(connection: sqlite3.Connection, actor: sqlite3.Row, offer_id: str, status: str) -> dict:
    if actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Only HR can update Offer status")
    offer = require_row(connection, "SELECT * FROM offers WHERE tenant_id = ? AND id = ?", (TENANT_ID, offer_id), "Offer not found")
    if offer["status"] not in {"SENT", "DRAFT", "ACCEPTED"}:
        raise HTTPException(status_code=409, detail="This Offer can no longer be updated")
    if offer["status"] == "ACCEPTED" and status != "CANCELLED":
        raise HTTPException(status_code=409, detail="An accepted Offer can only be cancelled")
    if status not in {"ACCEPTED", "DECLINED", "EXPIRED", "CANCELLED"}:
        raise HTTPException(status_code=422, detail="Unsupported Offer status")

    if status == "ACCEPTED":
        request = require_row(connection, "SELECT * FROM hc_requests WHERE tenant_id = ? AND id = ?", (TENANT_ID, offer["hc_request_id"]), "HC request not found")
        if request["approval_status"] != "APPROVED" or request["remaining_count"] <= 0:
            raise HTTPException(status_code=409, detail="No unreserved HC slot remains")
        candidate = require_row(connection, "SELECT * FROM candidates WHERE tenant_id = ? AND id = ?", (TENANT_ID, offer["candidate_id"]), "Candidate not found")
        prevent_blacklisted_offer(connection, dict(candidate))
        employee_id = new_id("employee")
        employee_user_id = new_id("user")
        employee_no = f"NS-{connection.execute('SELECT COUNT(*) AS n FROM employees WHERE tenant_id = ?', (TENANT_ID,)).fetchone()['n'] + 1001}"
        connection.execute(
            "INSERT INTO users (id, tenant_id, display_name, role, department_id, active) VALUES (?, ?, ?, 'employee', ?, 1)",
            (employee_user_id, TENANT_ID, candidate["full_name"], request["department_id"]),
        )
        connection.execute(
            """INSERT INTO employees
               (id, tenant_id, company_id, employee_no, user_id, full_name, phone, email, department_id, position_id,
                supervisor_user_id, work_location, employment_type, hire_date, status, source_offer_id)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PRE_ONBOARDING', ?)""",
            (
                employee_id, TENANT_ID, request["company_id"], employee_no, employee_user_id, candidate["full_name"], candidate["phone"],
                candidate["email"], request["department_id"], request["position_id"], request["approver_user_id"],
                offer["work_location"], offer["employment_type"], offer["planned_hire_date"], offer_id,
            ),
        )
        connection.execute(
            "UPDATE hc_requests SET remaining_count = remaining_count - 1, reserved_count = reserved_count + 1 WHERE tenant_id = ? AND id = ?",
            (TENANT_ID, request["id"]),
        )
        connection.execute(
            "UPDATE offers SET status = 'ACCEPTED', accepted_at = ?, employee_id = ? WHERE tenant_id = ? AND id = ?",
            (now_iso(), employee_id, TENANT_ID, offer_id),
        )
        set_recruitment_status(connection, request["id"])
        audit(connection, actor["id"], "ACCEPT", "OFFER", offer_id, f"Created pre-onboarding employee {employee_no}")
        notify(connection, employee_user_id, "EMPLOYEE_ACCOUNT_CREATED", "员工自助账号已创建", "你可以在本地演示环境切换到员工身份，体验员工自助功能。", "EMPLOYEE", employee_id)
    elif offer["status"] == "ACCEPTED" and status == "CANCELLED":
        request = require_row(connection, "SELECT * FROM hc_requests WHERE tenant_id = ? AND id = ?", (TENANT_ID, offer["hc_request_id"]), "HC request not found")
        if offer["employee_id"]:
            employee = connection.execute("SELECT user_id FROM employees WHERE tenant_id = ? AND id = ?", (TENANT_ID, offer["employee_id"])).fetchone()
            connection.execute(
                "UPDATE employees SET status = 'CANCELLED' WHERE tenant_id = ? AND id = ? AND status = 'PRE_ONBOARDING'",
                (TENANT_ID, offer["employee_id"]),
            )
            if employee and employee["user_id"]:
                connection.execute("UPDATE users SET active = 0 WHERE tenant_id = ? AND id = ?", (TENANT_ID, employee["user_id"]))
        connection.execute(
            "UPDATE hc_requests SET reserved_count = reserved_count - 1, remaining_count = remaining_count + 1 WHERE tenant_id = ? AND id = ? AND reserved_count > 0 AND recruitment_status != 'CLOSED'",
            (TENANT_ID, request["id"]),
        )
        connection.execute("UPDATE offers SET status = 'CANCELLED' WHERE tenant_id = ? AND id = ?", (TENANT_ID, offer_id))
        set_recruitment_status(connection, request["id"])
        audit(connection, actor["id"], "CANCELLED", "OFFER", offer_id, "Cancelled accepted Offer and released HC reservation")
    else:
        connection.execute("UPDATE offers SET status = ? WHERE tenant_id = ? AND id = ?", (status, TENANT_ID, offer_id))
        audit(connection, actor["id"], status, "OFFER", offer_id, f"Offer marked {status.lower()}")

    return offer_detail(connection, offer_id)


def confirm_arrival(connection: sqlite3.Connection, actor: sqlite3.Row, employee_id: str) -> dict:
    if actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Only HR can confirm arrival")
    employee = require_row(
        connection,
        "SELECT * FROM employees WHERE tenant_id = ? AND id = ?",
        (TENANT_ID, employee_id),
        "Employee not found",
    )
    if employee["status"] != "PRE_ONBOARDING":
        raise HTTPException(status_code=409, detail="Only a pre-onboarding employee can be activated")
    offer = require_row(
        connection,
        "SELECT * FROM offers WHERE tenant_id = ? AND id = ?",
        (TENANT_ID, employee["source_offer_id"]),
        "Source Offer not found",
    )
    request = require_row(connection, "SELECT * FROM hc_requests WHERE tenant_id = ? AND id = ?", (TENANT_ID, offer["hc_request_id"]), "HC request not found")
    connection.execute("UPDATE employees SET status = 'ACTIVE' WHERE tenant_id = ? AND id = ?", (TENANT_ID, employee_id))
    connection.execute(
        "UPDATE hc_requests SET reserved_count = reserved_count - 1 WHERE tenant_id = ? AND id = ? AND reserved_count > 0",
        (TENANT_ID, request["id"]),
    )
    set_recruitment_status(connection, request["id"])
    audit(connection, actor["id"], "CONFIRM_ARRIVAL", "EMPLOYEE", employee_id, f"Confirmed arrival for {employee['employee_no']}")
    return employee_detail(connection, employee_id)


def employee_detail(connection: sqlite3.Connection, employee_id: str) -> dict:
    row = require_row(
        connection,
        """SELECT e.*, d.name AS department_name, p.title AS position_title,
                  s.display_name AS supervisor_name
           FROM employees e
           JOIN departments d ON d.id = e.department_id AND d.tenant_id = e.tenant_id
           JOIN positions p ON p.id = e.position_id AND p.tenant_id = e.tenant_id
           LEFT JOIN users s ON s.id = e.supervisor_user_id AND s.tenant_id = e.tenant_id
           WHERE e.tenant_id = ? AND e.id = ?""",
        (TENANT_ID, employee_id),
        "Employee not found",
    )
    return as_dict(row)


def transfer_employee(connection: sqlite3.Connection, actor: sqlite3.Row, employee_id: str, data: dict) -> dict:
    if actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Only HR can transfer an employee")
    employee = require_row(connection, "SELECT * FROM employees WHERE tenant_id = ? AND id = ?", (TENANT_ID, employee_id), "Employee not found")
    if employee["status"] != "ACTIVE":
        raise HTTPException(status_code=409, detail="Only active employees can be transferred")
    department = require_row(connection, "SELECT * FROM departments WHERE tenant_id = ? AND id = ?", (TENANT_ID, data["department_id"]), "Department not found")
    position = require_row(connection, "SELECT * FROM positions WHERE tenant_id = ? AND id = ?", (TENANT_ID, data["position_id"]), "Position not found")
    if position["department_id"] != department["id"]:
        raise HTTPException(status_code=422, detail="Position must belong to the selected department")
    approver_id = data.get("supervisor_user_id") or employee["supervisor_user_id"]
    if approver_id:
        supervisor = require_row(connection, "SELECT * FROM users WHERE tenant_id = ? AND id = ? AND active = 1", (TENANT_ID, approver_id), "Supervisor not found")
        if supervisor["id"] == employee["user_id"]:
            raise HTTPException(status_code=422, detail="An employee cannot supervise themselves")
        if supervisor["role"] not in {"manager", "approver", "hr", "admin"}:
            raise HTTPException(status_code=422, detail="Selected user cannot be a supervisor")
    try:
        effective_date = date.fromisoformat(data["effective_date"])
    except ValueError as error:
        raise HTTPException(status_code=422, detail="Effective date must use YYYY-MM-DD") from error
    if effective_date > date.today():
        raise HTTPException(status_code=422, detail="Future-dated transfers are not supported in this MVP")

    before = {
        "department_id": employee["department_id"], "position_id": employee["position_id"],
        "supervisor_user_id": employee["supervisor_user_id"], "work_location": employee["work_location"],
    }
    after = {
        "department_id": department["id"], "position_id": position["id"],
        "supervisor_user_id": approver_id, "work_location": data["work_location"].strip(),
    }
    connection.execute(
        """UPDATE employees SET department_id = ?, position_id = ?, supervisor_user_id = ?, work_location = ?
           WHERE tenant_id = ? AND id = ?""",
        (after["department_id"], after["position_id"], after["supervisor_user_id"], after["work_location"], TENANT_ID, employee_id),
    )
    if employee["user_id"]:
        connection.execute("UPDATE users SET department_id = ? WHERE tenant_id = ? AND id = ?", (department["id"], TENANT_ID, employee["user_id"]))
    change_id = new_id("employee-change")
    connection.execute(
        """INSERT INTO employee_changes
           (id, tenant_id, employee_id, change_type, effective_date, reason, before_json, after_json, actor_user_id)
           VALUES (?, ?, ?, 'TRANSFER', ?, ?, ?, ?, ?)""",
        (change_id, TENANT_ID, employee_id, effective_date.isoformat(), data["reason"].strip(), json.dumps(before), json.dumps(after), actor["id"]),
    )
    audit(connection, actor["id"], "TRANSFER", "EMPLOYEE", employee_id, f"Transferred {employee['employee_no']} to {department['name']} / {position['title']}")
    if employee["user_id"]:
        notify(connection, employee["user_id"], "EMPLOYEE_TRANSFER", "人事信息已更新", f"你的部门或岗位信息已于 {effective_date.isoformat()} 更新。", "EMPLOYEE", employee_id)
    return employee_detail(connection, employee_id)


def terminate_employee(connection: sqlite3.Connection, actor: sqlite3.Row, employee_id: str, data: dict) -> dict:
    if actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Only HR can record an employee separation")
    employee = require_row(connection, "SELECT * FROM employees WHERE tenant_id = ? AND id = ?", (TENANT_ID, employee_id), "Employee not found")
    if employee["status"] != "ACTIVE":
        raise HTTPException(status_code=409, detail="Only active employees can be separated")
    try:
        effective_date = date.fromisoformat(data["effective_date"])
    except ValueError as error:
        raise HTTPException(status_code=422, detail="Effective date must use YYYY-MM-DD") from error
    if effective_date > date.today():
        raise HTTPException(status_code=422, detail="Future-dated separations are not supported in this MVP")
    before = {"status": employee["status"], "department_id": employee["department_id"], "position_id": employee["position_id"]}
    after = {"status": "SEPARATED", "department_id": employee["department_id"], "position_id": employee["position_id"]}
    connection.execute("UPDATE employees SET status = 'SEPARATED' WHERE tenant_id = ? AND id = ?", (TENANT_ID, employee_id))
    if employee["user_id"]:
        connection.execute("UPDATE users SET active = 0 WHERE tenant_id = ? AND id = ?", (TENANT_ID, employee["user_id"]))
    connection.execute(
        """INSERT INTO employee_changes
           (id, tenant_id, employee_id, change_type, separation_type, effective_date, reason, before_json, after_json, actor_user_id)
           VALUES (?, ?, ?, 'SEPARATION', ?, ?, ?, ?, ?, ?)""",
        (new_id("employee-change"), TENANT_ID, employee_id, data["separation_type"], effective_date.isoformat(), data["reason"].strip(), json.dumps(before), json.dumps(after), actor["id"]),
    )
    audit(connection, actor["id"], "SEPARATION", "EMPLOYEE", employee_id, f"Separated {employee['employee_no']} effective {effective_date.isoformat()}")
    return employee_detail(connection, employee_id)


def list_employee_changes(connection: sqlite3.Connection, actor: sqlite3.Row, employee_id: str) -> list[dict]:
    if actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Employee change history is restricted to HR")
    require_row(connection, "SELECT id FROM employees WHERE tenant_id = ? AND id = ?", (TENANT_ID, employee_id), "Employee not found")
    rows = connection.execute(
        """SELECT c.*, u.display_name AS actor_name FROM employee_changes c
           JOIN users u ON u.id = c.actor_user_id AND u.tenant_id = c.tenant_id
           WHERE c.tenant_id = ? AND c.employee_id = ? ORDER BY c.effective_date DESC, c.created_at DESC""",
        (TENANT_ID, employee_id),
    ).fetchall()
    result = []
    for row in rows:
        item = as_dict(row)
        item["before"] = json.loads(item.pop("before_json"))
        item["after"] = json.loads(item.pop("after_json"))
        result.append(item)
    return result


def normalize_blacklist_phone(phone: str | None) -> str:
    return "".join(character for character in (phone or "") if character.isdigit())


def normalize_blacklist_email(email: str | None) -> str:
    return (email or "").strip().lower()


def list_blacklist_entries(connection: sqlite3.Connection) -> list[dict]:
    return rows_to_dicts(connection.execute(
        """SELECT b.*, c.display_name AS created_by_name, r.display_name AS revoked_by_name
           FROM blacklist_entries b
           JOIN users c ON c.id = b.created_by AND c.tenant_id = b.tenant_id
           LEFT JOIN users r ON r.id = b.revoked_by AND r.tenant_id = b.tenant_id
           WHERE b.tenant_id = ? ORDER BY b.created_at DESC""",
        (TENANT_ID,),
    ).fetchall())


def create_blacklist_entry(connection: sqlite3.Connection, actor: sqlite3.Row, data: dict) -> dict:
    if actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Only HR can manage the blacklist")
    phone = normalize_blacklist_phone(data.get("phone")) or None
    email = normalize_blacklist_email(data.get("email")) or None
    if not phone and not email:
        raise HTTPException(status_code=422, detail="Provide a valid phone number or email address")
    expires_on = data.get("expires_on") or None
    if expires_on:
        try:
            date.fromisoformat(expires_on)
        except ValueError as error:
            raise HTTPException(status_code=422, detail="Expiry date must use YYYY-MM-DD") from error
    existing = connection.execute(
        """SELECT id FROM blacklist_entries WHERE tenant_id = ? AND status = 'ACTIVE'
           AND ((? IS NOT NULL AND phone = ?) OR (? IS NOT NULL AND email = ?))
           AND (expires_on IS NULL OR expires_on >= ?) LIMIT 1""",
        (TENANT_ID, phone, phone, email, email, date.today().isoformat()),
    ).fetchone()
    if existing:
        raise HTTPException(status_code=409, detail="An active blacklist record already matches this contact")
    entry_id = new_id("blacklist")
    connection.execute(
        """INSERT INTO blacklist_entries
           (id, tenant_id, full_name, phone, email, subject_type, reason, status, expires_on, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)""",
        (entry_id, TENANT_ID, data["full_name"].strip(), phone, email, data["subject_type"], data["reason"].strip(), expires_on, actor["id"]),
    )
    audit(connection, actor["id"], "CREATE", "BLACKLIST_ENTRY", entry_id, f"Added blacklist record for {data['full_name'].strip()}")
    return dict(connection.execute("SELECT * FROM blacklist_entries WHERE id = ?", (entry_id,)).fetchone())


def revoke_blacklist_entry(connection: sqlite3.Connection, actor: sqlite3.Row, entry_id: str, reason: str) -> dict:
    if actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Only HR can manage the blacklist")
    entry = require_row(connection, "SELECT * FROM blacklist_entries WHERE tenant_id = ? AND id = ?", (TENANT_ID, entry_id), "Blacklist record not found")
    if entry["status"] != "ACTIVE":
        raise HTTPException(status_code=409, detail="Blacklist record is already revoked")
    connection.execute(
        "UPDATE blacklist_entries SET status = 'REVOKED', revoked_by = ?, revoked_at = ? WHERE tenant_id = ? AND id = ?",
        (actor["id"], now_iso(), TENANT_ID, entry_id),
    )
    audit(connection, actor["id"], "REVOKE", "BLACKLIST_ENTRY", entry_id, reason.strip() or "Revoked blacklist record")
    return dict(connection.execute("SELECT * FROM blacklist_entries WHERE id = ?", (entry_id,)).fetchone())


def prevent_blacklisted_offer(connection: sqlite3.Connection, candidate_data: dict) -> None:
    phone = normalize_blacklist_phone(candidate_data.get("phone"))
    email = normalize_blacklist_email(candidate_data.get("email"))
    if not phone and not email:
        return
    rows = connection.execute(
        """SELECT id, phone, email FROM blacklist_entries WHERE tenant_id = ? AND status = 'ACTIVE'
           AND (expires_on IS NULL OR expires_on >= ?)""",
        (TENANT_ID, date.today().isoformat()),
    ).fetchall()
    for entry in rows:
        if (phone and entry["phone"] == phone) or (email and entry["email"] == email):
            raise HTTPException(status_code=409, detail="Candidate matches an active HR blacklist record; review it before creating an Offer")


def employee_for_user(connection: sqlite3.Connection, actor_id: str) -> sqlite3.Row:
    row = connection.execute(
        "SELECT * FROM employees WHERE tenant_id = ? AND user_id = ? AND status = 'ACTIVE'",
        (TENANT_ID, actor_id),
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=403, detail="This demo user has no active employee profile")
    return row


def punch_attendance(connection: sqlite3.Connection, actor: sqlite3.Row, data: dict) -> dict:
    employee = employee_for_user(connection, actor["id"])
    punch_type = data["punch_type"].upper()
    if punch_type not in {"IN", "OUT"}:
        raise HTTPException(status_code=422, detail="punch_type must be IN or OUT")
    try:
        if data.get("client_at"):
            datetime.fromisoformat(data["client_at"].replace("Z", "+00:00"))
    except ValueError as error:
        raise HTTPException(status_code=422, detail="client_at must be an ISO 8601 date-time") from error
    key = data.get("idempotency_key") or new_id("punch")
    existing = connection.execute(
        "SELECT * FROM attendance_punches WHERE tenant_id = ? AND employee_id = ? AND idempotency_key = ?",
        (TENANT_ID, employee["id"], key),
    ).fetchone()
    if existing:
        return as_dict(existing)
    punch_id = new_id("punch")
    connection.execute(
        """INSERT INTO attendance_punches
           (id, tenant_id, employee_id, punch_type, server_at, client_at, device_id,
            location_lat, location_lng, idempotency_key)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (
            punch_id, TENANT_ID, employee["id"], punch_type, now_iso(), data.get("client_at"),
            data.get("device_id"), data.get("location_lat"), data.get("location_lng"), key,
        ),
    )
    audit(connection, actor["id"], "PUNCH", "ATTENDANCE_PUNCH", punch_id, f"Recorded {punch_type} punch")
    return as_dict(connection.execute("SELECT * FROM attendance_punches WHERE id = ?", (punch_id,)).fetchone())


def list_punches(connection: sqlite3.Connection, actor: sqlite3.Row) -> list[dict]:
    if actor["role"] in {"hr", "admin"}:
        condition = "a.tenant_id = ?"
        params = [TENANT_ID]
    elif actor["role"] in {"manager", "approver"}:
        condition = "a.tenant_id = ? AND e.supervisor_user_id = ?"
        params = [TENANT_ID, actor["id"]]
    else:
        employee = employee_for_user(connection, actor["id"])
        condition = "a.tenant_id = ? AND a.employee_id = ?"
        params = [TENANT_ID, employee["id"]]
    rows = connection.execute(
        f"""SELECT a.*, e.employee_no, e.full_name, d.name AS department_name
            FROM attendance_punches a JOIN employees e ON e.id = a.employee_id AND e.tenant_id = a.tenant_id
            JOIN departments d ON d.id = e.department_id AND d.tenant_id = e.tenant_id
            WHERE {condition} ORDER BY a.server_at DESC LIMIT 300""",
        params,
    ).fetchall()
    return [dict(row) for row in rows]


def attendance_correction_detail(connection: sqlite3.Connection, correction_id: str) -> dict:
    return dict(require_row(
        connection,
        """SELECT c.*, e.full_name, e.employee_no, e.user_id AS employee_user_id,
                  u.display_name AS approver_name
           FROM attendance_corrections c
           JOIN employees e ON e.id = c.employee_id AND e.tenant_id = c.tenant_id
           JOIN users u ON u.id = c.approver_user_id AND u.tenant_id = c.tenant_id
           WHERE c.tenant_id = ? AND c.id = ?""",
        (TENANT_ID, correction_id), "Correction request not found",
    ))


def list_attendance_corrections(connection: sqlite3.Connection, actor: sqlite3.Row) -> list[dict]:
    if actor["role"] in {"hr", "admin"}:
        query, params = "SELECT id FROM attendance_corrections WHERE tenant_id = ? ORDER BY created_at DESC", (TENANT_ID,)
    else:
        employee = connection.execute("SELECT id FROM employees WHERE tenant_id = ? AND user_id = ?", (TENANT_ID, actor["id"])).fetchone()
        if employee:
            query = "SELECT id FROM attendance_corrections WHERE tenant_id = ? AND (employee_id = ? OR approver_user_id = ?) ORDER BY created_at DESC"
            params = (TENANT_ID, employee["id"], actor["id"])
        else:
            query, params = "SELECT id FROM attendance_corrections WHERE tenant_id = ? AND approver_user_id = ? ORDER BY created_at DESC", (TENANT_ID, actor["id"])
    return [attendance_correction_detail(connection, row["id"]) for row in connection.execute(query, params).fetchall()]


def create_attendance_correction(connection: sqlite3.Connection, actor: sqlite3.Row, data: dict) -> dict:
    employee = employee_for_user(connection, actor["id"])
    try:
        correction_date = date.fromisoformat(data["correction_date"])
        requested_at = datetime.fromisoformat(data["requested_at"].replace("Z", "+00:00"))
    except ValueError as error:
        raise HTTPException(status_code=422, detail="Use ISO date and date-time values") from error
    if correction_date > date.today() or requested_at.date() != correction_date:
        raise HTTPException(status_code=422, detail="Correction time must be on a past or current work date")
    punch_type = data["punch_type"]
    if punch_type not in {"IN", "OUT"}:
        raise HTTPException(status_code=422, detail="punch_type must be IN or OUT")
    approver_id = employee["supervisor_user_id"]
    if not approver_id:
        raise HTTPException(status_code=409, detail="No supervisor is assigned to this employee")
    duplicate = connection.execute(
        "SELECT 1 FROM attendance_corrections WHERE tenant_id = ? AND employee_id = ? AND correction_date = ? AND punch_type = ? AND status = 'PENDING'",
        (TENANT_ID, employee["id"], correction_date.isoformat(), punch_type),
    ).fetchone()
    if duplicate:
        raise HTTPException(status_code=409, detail="A pending correction already exists for this date and punch")
    correction_id = new_id("correction")
    connection.execute(
        """INSERT INTO attendance_corrections
           (id, tenant_id, employee_id, correction_date, punch_type, requested_at, reason, approver_user_id, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')""",
        (correction_id, TENANT_ID, employee["id"], correction_date.isoformat(), punch_type, requested_at.isoformat(), data["reason"].strip(), approver_id),
    )
    approval_action(connection, actor["id"], "ATTENDANCE_CORRECTION", correction_id, "SUBMITTED")
    notify(connection, approver_id, "ATTENDANCE_CORRECTION", "新的补卡审批", f"{employee['full_name']} 申请补{('上班' if punch_type == 'IN' else '下班')}卡", "ATTENDANCE_CORRECTION", correction_id)
    audit(connection, actor["id"], "SUBMIT", "ATTENDANCE_CORRECTION", correction_id, "Submitted attendance correction")
    return attendance_correction_detail(connection, correction_id)


def decide_attendance_correction(connection: sqlite3.Connection, actor: sqlite3.Row, correction_id: str, decision: str, comment: str) -> dict:
    request = require_row(connection, "SELECT * FROM attendance_corrections WHERE tenant_id = ? AND id = ?", (TENANT_ID, correction_id), "Correction request not found")
    if actor["id"] != request["approver_user_id"] and actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="This request is assigned to another approver")
    if request["status"] != "PENDING":
        raise HTTPException(status_code=409, detail="This correction is no longer pending")
    if decision == "REJECTED" and not comment.strip():
        raise HTTPException(status_code=422, detail="A rejection reason is required")
    connection.execute("UPDATE attendance_corrections SET status = ?, approval_comment = ?, updated_at = ? WHERE tenant_id = ? AND id = ?", (decision, comment.strip() or None, now_iso(), TENANT_ID, correction_id))
    approval_action(connection, actor["id"], "ATTENDANCE_CORRECTION", correction_id, decision, comment)
    correction = attendance_correction_detail(connection, correction_id)
    notify(connection, correction["employee_user_id"], "ATTENDANCE_CORRECTION_RESULT", "补卡审批已完成", "补卡申请已批准" if decision == "APPROVED" else f"补卡申请已驳回：{comment.strip()}", "ATTENDANCE_CORRECTION", correction_id)
    audit(connection, actor["id"], decision, "ATTENDANCE_CORRECTION", correction_id, comment.strip() or f"Correction {decision.lower()}")
    return correction


def list_my_learning_plans(connection: sqlite3.Connection, actor: sqlite3.Row) -> list[dict]:
    employee = employee_for_user(connection, actor["id"])
    return [dict(row) for row in connection.execute("SELECT * FROM learning_assignments WHERE tenant_id = ? AND employee_id = ? ORDER BY due_date, created_at DESC", (TENANT_ID, employee["id"])).fetchall()]


def update_my_learning_plan(connection: sqlite3.Connection, actor: sqlite3.Row, assignment_id: str, status: str) -> dict:
    employee = employee_for_user(connection, actor["id"])
    row = require_row(connection, "SELECT * FROM learning_assignments WHERE tenant_id = ? AND employee_id = ? AND id = ?", (TENANT_ID, employee["id"], assignment_id), "Learning assignment not found")
    if status not in {"IN_PROGRESS", "COMPLETED"} or row["status"] == "COMPLETED":
        raise HTTPException(status_code=409, detail="This learning status transition is not allowed")
    if status == "IN_PROGRESS" and row["status"] != "ASSIGNED":
        raise HTTPException(status_code=409, detail="This learning status transition is not allowed")
    connection.execute("UPDATE learning_assignments SET status = ?, completed_at = ?, updated_at = ? WHERE tenant_id = ? AND id = ?", (status, now_iso() if status == "COMPLETED" else None, now_iso(), TENANT_ID, assignment_id))
    audit(connection, actor["id"], "UPDATE", "LEARNING_ASSIGNMENT", assignment_id, f"Learning status changed to {status}")
    return dict(connection.execute("SELECT * FROM learning_assignments WHERE tenant_id = ? AND id = ?", (TENANT_ID, assignment_id)).fetchone())


def create_leave_request(connection: sqlite3.Connection, actor: sqlite3.Row, data: dict) -> dict:
    employee = employee_for_user(connection, actor["id"])
    start_at = data["start_at"].strip()
    end_at = data["end_at"].strip()
    try:
        start_value = datetime.fromisoformat(start_at)
        end_value = datetime.fromisoformat(end_at)
    except ValueError as error:
        raise HTTPException(status_code=422, detail="Leave dates must use ISO 8601 format") from error
    if start_value > end_value:
        raise HTTPException(status_code=422, detail="Leave end must be after leave start")
    leave_type = require_row(
        connection,
        "SELECT * FROM leave_types WHERE tenant_id = ? AND id = ? AND active = 1",
        (TENANT_ID, data["leave_type_id"]),
        "Leave type not found",
    )
    overlap = connection.execute(
        """SELECT 1 FROM leave_requests WHERE tenant_id = ? AND employee_id = ?
           AND status IN ('PENDING', 'APPROVED') AND start_at <= ? AND end_at >= ? LIMIT 1""",
        (TENANT_ID, employee["id"], end_at, start_at),
    ).fetchone()
    if overlap:
        raise HTTPException(status_code=409, detail="This leave overlaps another pending or approved request")
    approver_id = employee["supervisor_user_id"]
    if not approver_id:
        raise HTTPException(status_code=409, detail="No supervisor is assigned to this employee")
    request_id = new_id("leave")
    connection.execute(
        """INSERT INTO leave_requests
           (id, tenant_id, employee_id, leave_type_id, start_at, end_at, reason, approver_user_id, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')""",
        (request_id, TENANT_ID, employee["id"], leave_type["id"], start_at, end_at, data["reason"].strip(), approver_id),
    )
    approval_action(connection, actor["id"], "LEAVE_REQUEST", request_id, "SUBMITTED")
    notify(connection, approver_id, "LEAVE_APPROVAL", "新的请假审批", f"{employee['full_name']} 提交了{leave_type['name']}申请", "LEAVE_REQUEST", request_id)
    audit(connection, actor["id"], "SUBMIT", "LEAVE_REQUEST", request_id, f"Submitted {leave_type['name']} request")
    return leave_detail(connection, request_id)


def leave_detail(connection: sqlite3.Connection, request_id: str) -> dict:
    row = require_row(
        connection,
        """SELECT r.*, e.employee_no, e.full_name, e.user_id, d.name AS department_name,
                  t.name AS leave_type_name, u.display_name AS approver_name
           FROM leave_requests r JOIN employees e ON e.id = r.employee_id AND e.tenant_id = r.tenant_id
           JOIN departments d ON d.id = e.department_id AND d.tenant_id = e.tenant_id
           JOIN leave_types t ON t.id = r.leave_type_id AND t.tenant_id = r.tenant_id
           JOIN users u ON u.id = r.approver_user_id AND u.tenant_id = r.tenant_id
           WHERE r.tenant_id = ? AND r.id = ?""",
        (TENANT_ID, request_id),
        "Leave request not found",
    )
    return as_dict(row)


def list_leave_requests(connection: sqlite3.Connection, actor: sqlite3.Row) -> list[dict]:
    if actor["role"] in {"hr", "admin"}:
        ids = connection.execute("SELECT id FROM leave_requests WHERE tenant_id = ? ORDER BY created_at DESC", (TENANT_ID,)).fetchall()
    else:
        employee = connection.execute("SELECT id FROM employees WHERE tenant_id = ? AND user_id = ?", (TENANT_ID, actor["id"])).fetchone()
        if employee:
            ids = connection.execute(
                "SELECT id FROM leave_requests WHERE tenant_id = ? AND (employee_id = ? OR approver_user_id = ?) ORDER BY created_at DESC",
                (TENANT_ID, employee["id"], actor["id"]),
            ).fetchall()
        else:
            ids = connection.execute(
                "SELECT id FROM leave_requests WHERE tenant_id = ? AND approver_user_id = ? ORDER BY created_at DESC",
                (TENANT_ID, actor["id"]),
            ).fetchall()
    return [leave_detail(connection, row["id"]) for row in ids]


def decide_leave(connection: sqlite3.Connection, actor: sqlite3.Row, request_id: str, decision: str, comment: str) -> dict:
    request = require_row(connection, "SELECT * FROM leave_requests WHERE tenant_id = ? AND id = ?", (TENANT_ID, request_id), "Leave request not found")
    if actor["id"] != request["approver_user_id"] and actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="This request is assigned to another approver")
    if request["status"] != "PENDING":
        raise HTTPException(status_code=409, detail="This leave request is no longer pending")
    if decision == "REJECTED" and not comment.strip():
        raise HTTPException(status_code=422, detail="A rejection reason is required")
    connection.execute(
        "UPDATE leave_requests SET status = ?, approval_comment = ?, updated_at = ? WHERE tenant_id = ? AND id = ?",
        (decision, comment.strip() or None, now_iso(), TENANT_ID, request_id),
    )
    approval_action(connection, actor["id"], "LEAVE_REQUEST", request_id, decision, comment)
    leave = leave_detail(connection, request_id)
    notify(connection, leave["user_id"], "LEAVE_RESULT", "请假审批已完成", f"{leave['leave_type_name']}：{'已批准' if decision == 'APPROVED' else '已驳回'}", "LEAVE_REQUEST", request_id)
    audit(connection, actor["id"], decision, "LEAVE_REQUEST", request_id, comment.strip() or f"Leave request {decision.lower()}")
    return leave


def withdraw_leave(connection: sqlite3.Connection, actor: sqlite3.Row, request_id: str) -> dict:
    request = require_row(connection, "SELECT * FROM leave_requests WHERE tenant_id = ? AND id = ?", (TENANT_ID, request_id), "Leave request not found")
    employee = employee_for_user(connection, actor["id"])
    if employee["id"] != request["employee_id"]:
        raise HTTPException(status_code=403, detail="You can only withdraw your own leave request")
    if request["status"] != "PENDING":
        raise HTTPException(status_code=409, detail="Only a pending leave request can be withdrawn")
    connection.execute("UPDATE leave_requests SET status = 'WITHDRAWN', updated_at = ? WHERE tenant_id = ? AND id = ?", (now_iso(), TENANT_ID, request_id))
    approval_action(connection, actor["id"], "LEAVE_REQUEST", request_id, "WITHDRAWN")
    audit(connection, actor["id"], "WITHDRAW", "LEAVE_REQUEST", request_id, "Leave request withdrawn")
    return leave_detail(connection, request_id)


def user_messages(connection: sqlite3.Connection, actor_id: str) -> list[dict]:
    return rows_to_dicts(connection.execute(
        "SELECT * FROM inbox_messages WHERE tenant_id = ? AND recipient_user_id = ? ORDER BY created_at DESC LIMIT 100",
        (TENANT_ID, actor_id),
    ).fetchall())


def rows_to_dicts(rows) -> list[dict]:
    return [dict(row) for row in rows]


def mark_message_read(connection: sqlite3.Connection, actor_id: str, message_id: str) -> dict:
    message = require_row(
        connection,
        "SELECT * FROM inbox_messages WHERE tenant_id = ? AND recipient_user_id = ? AND id = ?",
        (TENANT_ID, actor_id, message_id),
        "Message not found",
    )
    connection.execute("UPDATE inbox_messages SET read_at = COALESCE(read_at, ?) WHERE tenant_id = ? AND id = ?", (now_iso(), TENANT_ID, message_id))
    return as_dict(message)


SERVICE_REQUEST_STATUSES = {"OPEN", "IN_PROGRESS", "WAITING_EMPLOYEE", "RESOLVED", "CLOSED"}


def list_service_requests(connection: sqlite3.Connection, actor: sqlite3.Row) -> list[dict]:
    base_query = """SELECT r.*, requester.display_name AS requester_name,
                      (SELECT m.body FROM service_request_messages m
                       WHERE m.tenant_id = r.tenant_id AND m.request_id = r.id
                       ORDER BY m.created_at DESC LIMIT 1) AS latest_message
               FROM service_requests r
               JOIN users requester ON requester.id = r.requester_user_id AND requester.tenant_id = r.tenant_id
               WHERE r.tenant_id = ?"""
    params: tuple = (TENANT_ID,)
    if actor["role"] not in {"hr", "admin"}:
        base_query += " AND r.requester_user_id = ?"
        params = (TENANT_ID, actor["id"])
    base_query += " ORDER BY r.updated_at DESC"
    return rows_to_dicts(connection.execute(base_query, params).fetchall())


def service_request_detail(connection: sqlite3.Connection, actor: sqlite3.Row, request_id: str) -> dict:
    request = require_row(
        connection,
        """SELECT r.*, requester.display_name AS requester_name
           FROM service_requests r JOIN users requester
             ON requester.id = r.requester_user_id AND requester.tenant_id = r.tenant_id
           WHERE r.tenant_id = ? AND r.id = ?""",
        (TENANT_ID, request_id),
        "Service request not found",
    )
    if actor["role"] not in {"hr", "admin"} and request["requester_user_id"] != actor["id"]:
        raise HTTPException(status_code=403, detail="You can only view your own service requests")
    messages = rows_to_dicts(connection.execute(
        """SELECT m.id, m.sender_user_id, m.body, m.created_at, u.display_name AS sender_name
           FROM service_request_messages m JOIN users u
             ON u.id = m.sender_user_id AND u.tenant_id = m.tenant_id
           WHERE m.tenant_id = ? AND m.request_id = ? ORDER BY m.created_at, m.id""",
        (TENANT_ID, request_id),
    ).fetchall())
    result = dict(request)
    result["messages"] = messages
    return result


def create_service_request(connection: sqlite3.Connection, actor: sqlite3.Row, data: dict) -> dict:
    category = data["category"]
    if category not in {"PEOPLE", "PAYROLL", "ATTENDANCE", "BENEFITS", "OTHER"}:
        raise HTTPException(status_code=422, detail="Unsupported service request category")
    if len(data["subject"].strip()) < 2 or len(data["body"].strip()) < 2:
        raise HTTPException(status_code=422, detail="Subject and request description must contain at least two non-space characters")
    request_id = new_id("service")
    request_no = f"SR-{date.today():%Y%m%d}-{uuid.uuid4().hex[:6].upper()}"
    connection.execute(
        """INSERT INTO service_requests
           (id, tenant_id, request_no, requester_user_id, category, subject, status)
           VALUES (?, ?, ?, ?, ?, ?, 'OPEN')""",
        (request_id, TENANT_ID, request_no, actor["id"], category, data["subject"].strip()),
    )
    connection.execute(
        """INSERT INTO service_request_messages
           (id, tenant_id, request_id, sender_user_id, body) VALUES (?, ?, ?, ?, ?)""",
        (new_id("service-message"), TENANT_ID, request_id, actor["id"], data["body"].strip()),
    )
    support_users = connection.execute(
        "SELECT id FROM users WHERE tenant_id = ? AND active = 1 AND role IN ('hr', 'admin')",
        (TENANT_ID,),
    ).fetchall()
    for user in support_users:
        notify(connection, user["id"], "SERVICE_REQUEST_CREATED", "收到新的员工服务请求", f"请求编号 {request_no}", "SERVICE_REQUEST", request_id)
    audit(connection, actor["id"], "CREATE", "SERVICE_REQUEST", request_id, f"Created service request {request_no}")
    return service_request_detail(connection, actor, request_id)


def add_service_request_message(connection: sqlite3.Connection, actor: sqlite3.Row, request_id: str, body: str) -> dict:
    request = require_row(
        connection,
        "SELECT * FROM service_requests WHERE tenant_id = ? AND id = ?",
        (TENANT_ID, request_id),
        "Service request not found",
    )
    is_support = actor["role"] in {"hr", "admin"}
    if not is_support and request["requester_user_id"] != actor["id"]:
        raise HTTPException(status_code=403, detail="You can only reply to your own service requests")
    if request["status"] == "CLOSED":
        raise HTTPException(status_code=409, detail="Closed service requests cannot be changed")
    if len(body.strip()) < 2:
        raise HTTPException(status_code=422, detail="Reply must contain at least two non-space characters")
    status = request["status"]
    if not is_support and request["status"] == "RESOLVED":
        status = "OPEN"
    elif not is_support and request["status"] == "WAITING_EMPLOYEE":
        status = "IN_PROGRESS"
    elif is_support and request["status"] in {"OPEN", "WAITING_EMPLOYEE", "RESOLVED"}:
        status = "IN_PROGRESS"
    now = now_iso()
    connection.execute(
        """INSERT INTO service_request_messages
           (id, tenant_id, request_id, sender_user_id, body) VALUES (?, ?, ?, ?, ?)""",
        (new_id("service-message"), TENANT_ID, request_id, actor["id"], body.strip()),
    )
    connection.execute(
        """UPDATE service_requests SET status = ?, updated_at = ?,
             resolved_at = CASE WHEN ? = 'RESOLVED' THEN COALESCE(resolved_at, ?) WHEN ? = 'OPEN' THEN NULL ELSE resolved_at END,
             closed_at = CASE WHEN ? = 'CLOSED' THEN ? ELSE closed_at END
           WHERE tenant_id = ? AND id = ?""",
        (status, now, status, now, status, status, now, TENANT_ID, request_id),
    )
    if is_support:
        notify(connection, request["requester_user_id"], "SERVICE_REQUEST_REPLY", "HR 回复了你的服务请求", f"请求编号 {request['request_no']}", "SERVICE_REQUEST", request_id)
    else:
        support_users = connection.execute(
            "SELECT id FROM users WHERE tenant_id = ? AND active = 1 AND role IN ('hr', 'admin')",
            (TENANT_ID,),
        ).fetchall()
        for user in support_users:
            notify(connection, user["id"], "SERVICE_REQUEST_REPLY", "员工补充了服务请求", f"请求编号 {request['request_no']}", "SERVICE_REQUEST", request_id)
    audit(connection, actor["id"], "REPLY", "SERVICE_REQUEST", request_id, f"Replied to service request {request['request_no']}")
    if status != request["status"]:
        audit(connection, actor["id"], f"STATUS_{status}", "SERVICE_REQUEST", request_id, f"Changed service request {request['request_no']} to {status}")
    return service_request_detail(connection, actor, request_id)


def update_service_request_status(connection: sqlite3.Connection, actor: sqlite3.Row, request_id: str, status: str) -> dict:
    if actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Only HR can update service request status")
    if status not in SERVICE_REQUEST_STATUSES:
        raise HTTPException(status_code=422, detail="Unsupported service request status")
    request = require_row(
        connection,
        "SELECT * FROM service_requests WHERE tenant_id = ? AND id = ?",
        (TENANT_ID, request_id),
        "Service request not found",
    )
    if request["status"] == "CLOSED" and status != "CLOSED":
        raise HTTPException(status_code=409, detail="Closed service requests cannot be reopened")
    now = now_iso()
    connection.execute(
        """UPDATE service_requests SET status = ?, updated_at = ?,
             resolved_at = CASE WHEN ? = 'RESOLVED' THEN COALESCE(resolved_at, ?) WHEN ? IN ('OPEN', 'IN_PROGRESS', 'WAITING_EMPLOYEE') THEN NULL ELSE resolved_at END,
             closed_at = CASE WHEN ? = 'CLOSED' THEN COALESCE(closed_at, ?) ELSE closed_at END
           WHERE tenant_id = ? AND id = ?""",
        (status, now, status, now, status, status, now, TENANT_ID, request_id),
    )
    audit(connection, actor["id"], f"STATUS_{status}", "SERVICE_REQUEST", request_id, f"Changed service request {request['request_no']} to {status}")
    if status != request["status"]:
        notify(connection, request["requester_user_id"], "SERVICE_REQUEST_STATUS", "服务请求状态已更新", f"请求编号 {request['request_no']}", "SERVICE_REQUEST", request_id)
    return service_request_detail(connection, actor, request_id)
