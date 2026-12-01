from __future__ import annotations

import re
import sqlite3
from decimal import Decimal, InvalidOperation
from pathlib import PurePath

from fastapi import HTTPException
from openpyxl import load_workbook
from openpyxl.utils.exceptions import InvalidFileException

from .db import as_dict
from .domain import TENANT_ID, audit, approval_action, new_id, now_iso, notify, require_row


REQUIRED_HEADERS = {
    "employee_no": {"employee_no", "工号", "员工工号"},
    "period": {"period", "工资周期", "周期"},
    "currency": {"currency", "币种"},
}


def amount_text(value, row_number: int, field: str) -> tuple[str | None, str | None]:
    if value is None or str(value).strip() == "":
        return None, None
    try:
        amount = Decimal(str(value).replace(",", "").strip())
        if not amount.is_finite():
            raise InvalidOperation
        return format(amount, "f"), None
    except (InvalidOperation, ValueError):
        return None, f"第 {row_number} 行“{field}”不是有效金额"


def parse_xlsx(content: bytes) -> list[dict]:
    try:
        workbook = load_workbook(filename=__import__("io").BytesIO(content), read_only=True, data_only=True)
    except (InvalidFileException, OSError, ValueError) as error:
        raise HTTPException(status_code=422, detail="无法读取 Excel 文件，请上传有效的 .xlsx 文件") from error
    worksheet = workbook.active
    rows = worksheet.iter_rows(values_only=True)
    headers = next(rows, None)
    if not headers:
        raise HTTPException(status_code=422, detail="Excel 工作表没有表头")
    normalized_headers = [str(value).strip().lower() if value is not None else "" for value in headers]
    positions: dict[str, int] = {}
    for canonical, aliases in REQUIRED_HEADERS.items():
        match = next((index for index, header in enumerate(normalized_headers) if header in aliases), None)
        if match is None:
            raise HTTPException(status_code=422, detail=f"Excel 缺少必需列：{canonical} / {', '.join(sorted(aliases))}")
        positions[canonical] = match
    item_columns = [(index, str(header).strip()) for index, header in enumerate(headers) if str(header or "").strip() and index not in positions.values()]
    if not item_columns:
        raise HTTPException(status_code=422, detail="至少需要一个工资项目列")

    result = []
    for row_number, values in enumerate(rows, start=2):
        if not any(value is not None and str(value).strip() for value in values):
            continue
        items = {}
        errors = []
        for index, name in item_columns:
            value = values[index] if index < len(values) else None
            amount, error = amount_text(value, row_number, name)
            if error:
                errors.append(error)
            elif amount is not None:
                items[name] = amount
        result.append({
            "row_number": row_number,
            "employee_no": str(values[positions["employee_no"]] or "").strip(),
            "period": str(values[positions["period"]] or "").strip(),
            "currency": str(values[positions["currency"]] or "").strip().upper(),
            "items": items,
            "errors": errors,
        })
    workbook.close()
    return result


def validate_rows(connection: sqlite3.Connection, rows: list[dict]) -> tuple[list[dict], list[str]]:
    errors: list[str] = []
    normalized: list[dict] = []
    seen_employee_nos: set[str] = set()
    batch_period = None
    batch_currency = None
    for row in rows:
        row_errors = list(row.get("errors", []))
        employee_no = row["employee_no"]
        period = row["period"]
        currency = row["currency"]
        if not employee_no:
            row_errors.append(f"第 {row['row_number']} 行缺少员工工号")
        elif employee_no in seen_employee_nos:
            row_errors.append(f"第 {row['row_number']} 行员工工号重复：{employee_no}")
        else:
            seen_employee_nos.add(employee_no)
        if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", period):
            row_errors.append(f"第 {row['row_number']} 行工资周期必须为 YYYY-MM")
        if not re.fullmatch(r"[A-Z]{3}", currency):
            row_errors.append(f"第 {row['row_number']} 行币种必须为三位大写代码")
        if batch_period is None:
            batch_period, batch_currency = period, currency
        elif period != batch_period or currency != batch_currency:
            row_errors.append(f"第 {row['row_number']} 行工资周期和币种必须与批次一致")
        employee = connection.execute(
            "SELECT id, company_id FROM employees WHERE tenant_id = ? AND employee_no = ?",
            (TENANT_ID, employee_no),
        ).fetchone()
        if employee is None:
            row_errors.append(f"第 {row['row_number']} 行找不到员工工号：{employee_no}")
        if not row["items"]:
            row_errors.append(f"第 {row['row_number']} 行没有可导入的工资项目金额")
        errors.extend(row_errors)
        normalized.append({**row, "employee": as_dict(employee), "errors": row_errors})
    if not rows:
        errors.append("Excel 中没有工资数据行")
    return normalized, errors


def preview_payroll(connection: sqlite3.Connection, content: bytes) -> dict:
    rows = parse_xlsx(content)
    normalized, errors = validate_rows(connection, rows)
    return {
        "period": rows[0]["period"] if rows else None,
        "currency": rows[0]["currency"] if rows else None,
        "employee_count": len(rows),
        "errors": errors,
        "rows": [
            {"row_number": row["row_number"], "employee_no": row["employee_no"], "employee_name": row["employee"]["full_name"] if row["employee"] else None, "item_count": len(row["items"]), "errors": row["errors"]}
            for row in normalized
        ],
    }


def create_payroll_batch(connection: sqlite3.Connection, actor: sqlite3.Row, filename: str, content: bytes) -> dict:
    if actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Only HR can import payroll results")
    rows = parse_xlsx(content)
    normalized, errors = validate_rows(connection, rows)
    if errors:
        raise HTTPException(status_code=422, detail={"message": "工资单校验失败，批次未保存", "errors": errors})
    period = rows[0]["period"]
    currency = rows[0]["currency"]
    company_ids = {row["employee"]["company_id"] for row in normalized}
    if len(company_ids) != 1:
        raise HTTPException(status_code=422, detail="一个工资批次只能包含同一公司员工")
    company_id = next(iter(company_ids))
    duplicate = connection.execute(
        "SELECT 1 FROM payroll_batches WHERE tenant_id = ? AND company_id = ? AND period = ? AND currency = ? AND status != 'WITHDRAWN'",
        (TENANT_ID, company_id, period, currency),
    ).fetchone()
    if duplicate:
        raise HTTPException(status_code=409, detail="该公司周期和币种已有工资批次，请先撤回旧批次")

    batch_id = new_id("payroll")
    connection.execute(
        """INSERT INTO payroll_batches
           (id, tenant_id, company_id, period, currency, status, source_filename, uploaded_by)
           VALUES (?, ?, ?, ?, ?, 'VALIDATED', ?, ?)""",
        (batch_id, TENANT_ID, company_id, period, currency, PurePath(filename).name[:180], actor["id"]),
    )
    for row in normalized:
        employee = row["employee"]
        payslip_id = new_id("payslip")
        connection.execute(
            "INSERT INTO payslips (id, tenant_id, batch_id, employee_id, period, currency) VALUES (?, ?, ?, ?, ?, ?)",
            (payslip_id, TENANT_ID, batch_id, employee["id"], period, currency),
        )
        for order, (item_name, amount) in enumerate(row["items"].items()):
            connection.execute(
                "INSERT INTO payslip_items (id, tenant_id, payslip_id, item_name, amount, sort_order) VALUES (?, ?, ?, ?, ?, ?)",
                (new_id("item"), TENANT_ID, payslip_id, item_name, amount, order),
            )
    audit(connection, actor["id"], "IMPORT_VALIDATED", "PAYROLL_BATCH", batch_id, f"Validated {len(rows)} employee payslips for {period}")
    return payroll_batch_detail(connection, batch_id)


def payroll_batch_detail(connection: sqlite3.Connection, batch_id: str) -> dict:
    batch = require_row(connection, "SELECT * FROM payroll_batches WHERE tenant_id = ? AND id = ?", (TENANT_ID, batch_id), "Payroll batch not found")
    result = as_dict(batch)
    result["employee_count"] = connection.execute("SELECT COUNT(*) AS n FROM payslips WHERE tenant_id = ? AND batch_id = ?", (TENANT_ID, batch_id)).fetchone()["n"]
    return result


def list_payroll_batches(connection: sqlite3.Connection) -> list[dict]:
    ids = connection.execute("SELECT id FROM payroll_batches WHERE tenant_id = ? ORDER BY created_at DESC", (TENANT_ID,)).fetchall()
    return [payroll_batch_detail(connection, row["id"]) for row in ids]


def publish_payroll_batch(connection: sqlite3.Connection, actor: sqlite3.Row, batch_id: str) -> dict:
    if actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Only HR can publish payroll results")
    batch = require_row(connection, "SELECT * FROM payroll_batches WHERE tenant_id = ? AND id = ?", (TENANT_ID, batch_id), "Payroll batch not found")
    if batch["status"] != "VALIDATED":
        raise HTTPException(status_code=409, detail="Only a validated batch can be published")
    connection.execute("UPDATE payroll_batches SET status = 'PUBLISHED', published_at = ? WHERE tenant_id = ? AND id = ?", (now_iso(), TENANT_ID, batch_id))
    employees = connection.execute(
        """SELECT DISTINCT e.user_id FROM payslips p JOIN employees e ON e.id = p.employee_id AND e.tenant_id = p.tenant_id
           WHERE p.tenant_id = ? AND p.batch_id = ? AND e.user_id IS NOT NULL""",
        (TENANT_ID, batch_id),
    ).fetchall()
    for employee in employees:
        notify(connection, employee["user_id"], "PAYSLIP_PUBLISHED", "工资单已发布", f"{batch['period']} 的工资单已发布，可在员工自助中查看。", "PAYROLL_BATCH", batch_id)
    audit(connection, actor["id"], "PUBLISH", "PAYROLL_BATCH", batch_id, f"Published payroll for {batch['period']}")
    return payroll_batch_detail(connection, batch_id)


def list_my_payslips(connection: sqlite3.Connection, actor: sqlite3.Row) -> list[dict]:
    employee = connection.execute("SELECT id FROM employees WHERE tenant_id = ? AND user_id = ?", (TENANT_ID, actor["id"])).fetchone()
    if employee is None:
        return []
    ids = connection.execute(
        """SELECT p.id FROM payslips p JOIN payroll_batches b ON b.id = p.batch_id AND b.tenant_id = p.tenant_id
           WHERE p.tenant_id = ? AND p.employee_id = ? AND b.status = 'PUBLISHED' ORDER BY p.period DESC""",
        (TENANT_ID, employee["id"]),
    ).fetchall()
    return [payslip_detail(connection, row["id"]) for row in ids]


def payslip_detail(connection: sqlite3.Connection, payslip_id: str, actor: sqlite3.Row | None = None) -> dict:
    row = require_row(
        connection,
        """SELECT p.*, b.status AS batch_status, e.employee_no, e.full_name
           FROM payslips p JOIN payroll_batches b ON b.id = p.batch_id AND b.tenant_id = p.tenant_id
           JOIN employees e ON e.id = p.employee_id AND e.tenant_id = p.tenant_id
           WHERE p.tenant_id = ? AND p.id = ?""",
        (TENANT_ID, payslip_id),
        "Payslip not found",
    )
    if actor is not None:
        if row["batch_status"] != "PUBLISHED":
            raise HTTPException(status_code=404, detail="Payslip is not published")
        employee = connection.execute("SELECT id FROM employees WHERE tenant_id = ? AND user_id = ?", (TENANT_ID, actor["id"])).fetchone()
        if employee is None or employee["id"] != row["employee_id"]:
            raise HTTPException(status_code=404, detail="Payslip not found")
    result = as_dict(row)
    result["items"] = [dict(item) for item in connection.execute(
        "SELECT item_name, amount, sort_order FROM payslip_items WHERE tenant_id = ? AND payslip_id = ? ORDER BY sort_order",
        (TENANT_ID, payslip_id),
    ).fetchall()]
    return result


def create_salary_change(connection: sqlite3.Connection, actor: sqlite3.Row, data: dict) -> dict:
    if actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="Only HR can submit a salary change")
    old_amount, old_error = amount_text(data["old_amount"], 0, "old_amount")
    new_amount, new_error = amount_text(data["new_amount"], 0, "new_amount")
    if old_error or new_error or old_amount is None or new_amount is None:
        raise HTTPException(status_code=422, detail="Old and new amounts must be valid numbers")
    employee = require_row(connection, "SELECT * FROM employees WHERE tenant_id = ? AND id = ?", (TENANT_ID, data["employee_id"]), "Employee not found")
    approver = require_row(connection, "SELECT * FROM users WHERE tenant_id = ? AND id = ? AND active = 1", (TENANT_ID, data["approver_user_id"]), "Approver not found")
    if approver["id"] == actor["id"]:
        raise HTTPException(status_code=422, detail="The requester cannot approve their own salary change")
    change_id = new_id("salary-change")
    connection.execute(
        """INSERT INTO salary_changes
           (id, tenant_id, employee_id, old_amount, new_amount, currency, effective_date, reason,
            requester_user_id, approver_user_id, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')""",
        (change_id, TENANT_ID, employee["id"], old_amount, new_amount, data["currency"].upper(), data["effective_date"], data["reason"].strip(), actor["id"], approver["id"]),
    )
    approval_action(connection, actor["id"], "SALARY_CHANGE", change_id, "SUBMITTED")
    notify(connection, approver["id"], "SALARY_CHANGE_APPROVAL", "新的调薪审批", f"{employee['employee_no']} 有一条调薪申请待审批", "SALARY_CHANGE", change_id)
    audit(connection, actor["id"], "SUBMIT", "SALARY_CHANGE", change_id, "Submitted salary change for approval")
    return salary_change_detail(connection, change_id)


def salary_change_detail(connection: sqlite3.Connection, change_id: str) -> dict:
    row = require_row(
        connection,
        """SELECT s.*, e.employee_no, e.full_name, d.name AS department_name,
                  requester.display_name AS requester_name, approver.display_name AS approver_name
           FROM salary_changes s JOIN employees e ON e.id = s.employee_id AND e.tenant_id = s.tenant_id
           JOIN departments d ON d.id = e.department_id AND d.tenant_id = e.tenant_id
           JOIN users requester ON requester.id = s.requester_user_id AND requester.tenant_id = s.tenant_id
           JOIN users approver ON approver.id = s.approver_user_id AND approver.tenant_id = s.tenant_id
           WHERE s.tenant_id = ? AND s.id = ?""",
        (TENANT_ID, change_id),
        "Salary change not found",
    )
    return as_dict(row)


def list_salary_changes(connection: sqlite3.Connection, actor: sqlite3.Row) -> list[dict]:
    if actor["role"] in {"hr", "admin"}:
        ids = connection.execute("SELECT id FROM salary_changes WHERE tenant_id = ? ORDER BY created_at DESC", (TENANT_ID,)).fetchall()
    else:
        ids = connection.execute("SELECT id FROM salary_changes WHERE tenant_id = ? AND approver_user_id = ? ORDER BY created_at DESC", (TENANT_ID, actor["id"])).fetchall()
    return [salary_change_detail(connection, row["id"]) for row in ids]


def decide_salary_change(connection: sqlite3.Connection, actor: sqlite3.Row, change_id: str, decision: str, comment: str) -> dict:
    change = require_row(connection, "SELECT * FROM salary_changes WHERE tenant_id = ? AND id = ?", (TENANT_ID, change_id), "Salary change not found")
    if actor["id"] != change["approver_user_id"] and actor["role"] not in {"hr", "admin"}:
        raise HTTPException(status_code=403, detail="This request is assigned to another approver")
    if change["status"] != "PENDING":
        raise HTTPException(status_code=409, detail="This salary change is no longer pending")
    if decision == "REJECTED" and not comment.strip():
        raise HTTPException(status_code=422, detail="A rejection reason is required")
    connection.execute("UPDATE salary_changes SET status = ?, approval_comment = ? WHERE tenant_id = ? AND id = ?", (decision, comment.strip() or None, TENANT_ID, change_id))
    approval_action(connection, actor["id"], "SALARY_CHANGE", change_id, decision, comment)
    notify(connection, change["requester_user_id"], "SALARY_CHANGE_RESULT", "调薪审批已完成", f"调薪申请：{'已批准' if decision == 'APPROVED' else '已驳回'}", "SALARY_CHANGE", change_id)
    audit(connection, actor["id"], decision, "SALARY_CHANGE", change_id, comment.strip() or f"Salary change {decision.lower()}")
    return salary_change_detail(connection, change_id)
