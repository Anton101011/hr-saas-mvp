# Learning Nomination Approval Implementation Plan

> **For agentic workers:** Execute inline in this session. Keep existing worktree changes; do not commit, deploy, or apply migrations.

**Goal:** Let a manager nominate an in-scope employee for a published course version, route the nomination through the tenant's configured approval workflow, and create a learning assignment only after approval.

**Architecture:** Store a versioned nomination record in the learning domain and use the existing `WorkflowTemplate` / `WorkflowInstance` engine with a new `LEARNING_NOMINATION` business type. `learning.assign` employee scope constrains nomination targets; workflow templates determine approvers; approval, assignment creation, status transition, notifications, and audit entries happen transactionally.

**Tech Stack:** Prisma/PostgreSQL, NestJS, existing workflow engine, Next.js Web UI, Expo iOS UI.

---

## File map

- `packages/database/prisma/schema.prisma`: add workflow business type, nomination status/model, and relations.
- `packages/database/prisma/migrations/20261202110000_learning_nominations/migration.sql`: create the enum value, status enum, and tenant-scoped nomination table/indexes.
- `apps/api/src/learning/learning-module.dto.ts`: validate nomination input.
- `apps/api/src/learning/learning-module.controller.ts`: expose submit/list routes under learning permissions.
- `apps/api/src/learning/learning-module.service.ts`: enforce employee scope and published course version; persist nomination; start configured workflow; list mine/team records.
- `apps/api/src/workflows/workflow.service.ts`: resolve nomination data for reviewers and finalize nomination plus assignment in the existing decision transaction.
- `apps/api/src/learning/learning.module.ts`: import the exported workflows module.
- `apps/web/components/LearningManagement.tsx`: add manager nomination form and status list.
- `apps/web/components/Learning.tsx`: show the employee their nomination status.
- `apps/mobile/components/LearningScreen.tsx`: show the employee their nomination status.
- `docs/learning-and-training.md` and `reports/培训模块 竞品能力 现状复核.md`: document the workflow and remaining boundaries.

## Task 1: Persist nominations and establish the approval business type

- Add `LEARNING_NOMINATION` to `BusinessType` and a `LearningNominationStatus` enum (`PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`).
- Add a nomination model with tenant, employee, published course version, requester, optional due date, required rationale, status, workflow ID, created/reviewed timestamps, reviewer, and review note. Enforce tenant-scoped uniqueness for workflow ID, one pending nomination per employee/course version, and index tenant/status/created time and employee/created time.
- Add explicit SQL migration; do not apply it to any database.
- Verify Prisma schema with the local Prisma CLI if available; otherwise inspect migration/schema consistency and record the limitation.

## Task 2: Submit and read nominations with employee scope

- Add a DTO requiring UUID employee and course-version IDs, 3–2,000 character rationale, and optional ISO due date.
- `POST /v1/learning/nominations` requires `learning.assign`; require employee scope, active employee, published course version, and an active `LEARNING_NOMINATION` workflow template. In one transaction persist the nomination and call `WorkflowService.startInTransaction`.
- Add `GET /v1/learning/nominations/mine` for the authenticated employee and `GET /v1/learning/nominations` for the submitter's `learning.assign` employee scope. Return only workflow/status metadata and course/employee projections.
- Verify APIs with local TypeScript compilation; do not run database migrations or tests.

## Task 3: Complete nominations through configurable workflows

- Map `LEARNING_NOMINATION` to `learning.assign` in `WorkflowService.businessPermissions` so existing workflow template role validation and approver authorization apply.
- Return only nominee, course title/version, due date, rationale, and requester label in the workflow task projection.
- On terminal decision, transactionally update nomination status/reviewer/note; allow the requester to withdraw a pending nomination atomically with its workflow and tasks. On approval, create one `LearningAssignment` with the requested employee, exact course version, rationale in its summary, due date, and workflow approver as `assignedByUserId`; notify the nominee. Rejecting leaves no assignment.
- Preserve existing requester self-approval block, multi-step template routing, audit, notifications, and concurrency handling.

## Task 4: Add Web/iOS visibility and manager entry point

- Add a manager form using the existing employee-scope and published course-version data sources; show submitted nomination statuses, and withdraw a requester-owned pending nomination.
- Add employee “my nominations” status to Web/iOS, including pending, approved, rejected, due date, and reviewer note where present.
- Show a clear setup error when the tenant has not configured a nomination workflow; do not silently create an unreviewed assignment.
- Verify API/Web/iOS with local TypeScript compilation, build the iOS bundle, and run `git diff --check`.

## Task 5: Document scope and rollout

- Document that nomination workflows use existing configurable approval templates and that the migration must be applied in a test environment before use.
- Update the competitive gap report to distinguish manager nomination from direct assignment and list any unimplemented policy variants.
- Do not apply migrations, commit, push, or deploy.
