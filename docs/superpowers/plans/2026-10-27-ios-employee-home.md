# iOS Employee Home Implementation Plan

> **For agentic workers:** Execute inline in the current workspace. The user authorized continuing the product build.

**Goal:** Make the iOS employee home a working daily hub for clock-in/out, attendance dates, learning plans, leave, and missed-punch requests.

**Architecture:** Use the existing SwiftUI client and FastAPI API. Add a tenant-scoped correction request with supervisor approval and a personal learning assignment endpoint; keep the home page read/write against the same records as existing Web flows. Add a minimal Xcode project and local-development Info.plist so the app source has a native project container.

**Tech Stack:** SwiftUI, FastAPI, SQLite, Xcode project format.

---

## Interaction contract

- The home screen shows two clock buttons, today's date, a month calendar with punch/correction markers, selected-day records, learning assignments, and direct leave/correction actions.
- Leave remains the existing one-step supervisor flow and is launched from the home screen.
- Missed punch requests contain one work date, IN/OUT type, requested time, and reason. They are approved or rejected by the recorded supervisor. Approved corrections remain separate audit records; they do not rewrite raw punch events.
- Learning plans are employee-specific title/summary/due date/estimated time/status records. Employees can mark ASSIGNED as IN_PROGRESS and mark IN_PROGRESS as COMPLETED.
- Existing six-tab navigation stays unchanged; the home screen holds the new daily tools.

## Files

- `server/app/schema.sql`: add learning assignments and attendance correction requests.
- `server/app/db.py`: idempotently seed one demo learning assignment for the demo employee.
- `server/app/domain.py`: ownership-scoped learning operations and correction create/list/decision flows with notifications and audit.
- `server/app/main.py`: request models and APIs.
- `server/app/permissions.py`: self-learning and correction permissions mapped to each API.
- `ios/ContentView.swift`: home dashboard, calendar, leave/correction forms, learning cards, and correction approval list.
- `ios/NorthstarHR.xcodeproj/project.pbxproj`, `ios/Info.plist`: native app target and development-only local-network HTTP setting.
- `ios/README.md`, `README.md`: Xcode setup and demo flow.

## Tasks

### Task 1: Add learning plan data and API

1. Create `learning_assignments` with tenant, employee, title, summary, due date, estimated minutes, status (`ASSIGNED`, `IN_PROGRESS`, `COMPLETED`), and completion timestamp.
2. Seed a single demo assignment for `emp-1002` using `INSERT OR IGNORE`.
3. Add `GET /api/my/learning-plans` and `PATCH /api/my/learning-plans/{id}`; enforce employee ownership and the forward-only status transitions.
4. Add the matching permission codes to the role catalog and route map.

### Task 2: Add missed-punch request workflow

1. Create `attendance_corrections` with employee, correction date, punch type, requested local time, reason, supervisor snapshot, status, approver comment, and timestamps.
2. Add self/approver/HR-scoped list, create, approve, and reject APIs.
3. Reject future dates, mismatched date/time values, missing supervisor, and duplicate pending requests for the same employee/date/type.
4. Notify the supervisor on submit and the employee on decision; audit submission and decisions.
5. Keep approved corrections distinct from raw punches; expose the requested corrected time/status to the employee calendar.

### Task 3: Build the iOS employee home

1. Replace the greeting-only home with a date header and two large, accessible punch actions that submit server-time records and refresh the state.
2. Add a native month grid. Days with punches/correction requests show a marker; selecting a day filters that day's records.
3. Add home actions for leave and missed-punch forms using existing leave types and the new correction API.
4. Add learning assignment cards with due date, duration, status, and start/complete actions.
5. Keep HR service center and message shortcuts; preserve the existing bottom tab count.

### Task 4: Expose correction approvals in iOS

1. Add a missed-punch approvals section to the existing Approval tab for requests assigned to the current approver.
2. Show employee, work date, punch type, requested time, and reason; require a rejection comment.
3. Refresh approval and employee views after decisions.

### Task 5: Add an Xcode project container and docs

1. Add one iOS app target containing `NorthstarHRApp.swift` and `ContentView.swift`, deployment target iOS 17, and generated Info.plist settings.
2. Add an Info.plist permitting local-network HTTP only for development and explaining local-network access; production must use HTTPS.
3. Document opening the `.xcodeproj`, configuring the API host, and the user-facing demo flows.

### Task 6: Static verification

1. Parse Python sources, execute the SQL schema in memory, import FastAPI routes, and confirm every API route has a permission mapping.
2. Run `node --check web/app.js` to ensure existing web assets remain valid.
3. Parse Swift source if the Swift frontend is available. Attempt an Xcode build only if the full Xcode developer directory is installed; do not imply a build succeeded when only Command Line Tools are present.

## Acceptance criteria

- Employee can punch in/out from Home, navigate attendance dates, inspect daily records, and open leave/correction requests.
- Learning plans load from the backend and completion updates persist.
- Missed-punch requests appear only to the employee, assigned approver, and HR/admin; approval decisions create audit and inbox notifications.
- Approval of a correction does not mutate the original punch log.
- The Xcode project opens as an iOS 17 SwiftUI app target when Xcode is installed.
