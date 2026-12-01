# Employee Service Center Implementation Plan

> **For agentic workers:** Execute this plan inline in the current workspace. The user has already asked to keep the product work moving.

**Goal:** Add a small employee service center so employees can create and track HR requests while HR can reply and update request status on Web.

**Architecture:** Store a tenant-scoped service request and append-only public conversation entries. The API exposes requester-owned rows to employees and the full queue to HR/admin. The Web console handles queue triage; iOS exposes create, view, and reply from the existing home screen without adding another bottom tab.

**Tech Stack:** FastAPI, SQLite, vanilla JavaScript, existing HTML/CSS, SwiftUI.

---

## Scope and contract

- Categories: `PEOPLE`, `PAYROLL`, `ATTENDANCE`, `BENEFITS`, `OTHER`.
- Statuses: `OPEN`, `IN_PROGRESS`, `WAITING_EMPLOYEE`, `RESOLVED`, `CLOSED`.
- `GET /api/service-requests`: requester sees own requests; HR/admin sees the tenant queue.
- `POST /api/service-requests`: `category`, `subject`, `body`; creates an OPEN request and first public conversation entry.
- `GET /api/service-requests/{id}`: same ownership checks; returns request plus chronological public messages.
- `POST /api/service-requests/{id}/messages`: `body`; requester can reply and reopen RESOLVED requests; HR/admin can reply; CLOSED is final.
- `PATCH /api/service-requests/{id}`: HR/admin only, body `status`; updates status and audit history; CLOSED is final.
- New public replies notify the opposite side using existing inbox messages; all status/reply actions are audited.
- No knowledge base, attachments, internal-only notes, SLA timers, service automation or configurable category builder in this slice.

## Files and responsibilities

- `server/app/schema.sql`: tenant-scoped requests and append-only public messages.
- `server/app/permissions.py`: add view/create/reply permissions and map all service request routes.
- `server/app/domain.py`: creation, list/detail ownership, append/reopen/status rules, inbox notifications and audit.
- `server/app/main.py`: request schemas and five API route bindings.
- `web/index.html`, `web/app.js`, `web/styles.css`: HR queue and employee-owned list/detail/reply flow.
- `ios/ContentView.swift`: home-sheet service center with create, list, thread, and reply.
- `README.md`: demo flow and API listing.

## Tasks

### Task 1: Add persistence and permissions

1. Add `service_requests` with `tenant_id`, `requester_user_id`, category, subject, status, timestamps, and a constrained status/category.
2. Add `service_request_messages` with `tenant_id`, request, sender, body, and timestamp; index both by tenant and request.
3. Add `helpdesk.view`, `helpdesk.create`, and `helpdesk.reply` to employee/manager/approver defaults; add `helpdesk.manage` to HR/admin defaults.
4. Map list/detail to `helpdesk.view`, create to `helpdesk.create`, message append to `helpdesk.reply`, and status updates to `helpdesk.manage`.

### Task 2: Implement API and workflow rules

1. Add Pydantic inputs with body/subject lengths and the five fixed categories.
2. Implement requester-vs-HR list filtering and detail authorization in the domain layer.
3. Implement append-only public replies, employee reopen from RESOLVED, and a separate HR-only status endpoint that rejects reopening CLOSED.
4. Notify active HR/admin users of new employee requests; notify the requester for HR replies; write audit rows for create, reply, status change, and close.
5. Bind list/create/detail/reply/status endpoints in `main.py` and return stable JSON shapes for Web and iOS.

### Task 3: Add Web service queue

1. Add a permission-gated Service Center navigation item.
2. Load service request rows only for users with `helpdesk.view`.
3. Render HR/admin's queue with category, requester, status, updated time, and a detail/reply action; ordinary users see their own rows and a create action.
4. In the detail modal show chronological public messages and a reply form; HR/admin can choose an allowed status. Employees cannot set status.
5. Keep forms keyboard accessible, labels visible, status text explicit, and use existing page/modal patterns.

### Task 4: Add iOS employee service center

1. Add an HR service entry to the Home quick actions; present as a sheet to keep the existing tab count unchanged.
2. Show the employee's requests, create form, public thread, status, and reply input.
3. Refresh after each write; show API errors using the existing app alert.
4. Use labeled controls and system navigation so VoiceOver and Dynamic Type work with native components.

### Task 5: Document and verify statically

1. Add service request endpoints and the demo employee-to-HR conversation to `README.md`.
2. Check Python syntax, run schema creation in an in-memory SQLite database, import FastAPI routes, run `node --check web/app.js`, and inspect the final diff/files.
3. Do not claim iOS compilation unless Xcode is available; record that limitation if no compiler is installed.

## Acceptance criteria

- Employee can submit a request, see only their own requests, read HR replies, and reply while the request is open.
- HR/admin can see the tenant queue, reply, and move an OPEN request through the defined status set.
- A reply appears as a conversation entry, a counterpart inbox message is created, and the action is audited.
- Unauthorized users cannot read another employee's request by guessing its ID.
- Web and iOS both use the same API state; the iOS home screen gains access without increasing tab count.

## Completion

- [x] Tenant-scoped persistence and role permissions.
- [x] Request creation, ownership checks, public replies, status transitions, notifications, and audit events.
- [x] Web HR queue and request thread.
- [x] iOS home-sheet request list, creation, and conversation.
- [x] README and full product architecture updated.
- [x] Python, SQLite schema, API route mapping, JavaScript, and Swift syntax checks completed.
