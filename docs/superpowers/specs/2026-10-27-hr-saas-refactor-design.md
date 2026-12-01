# HR SaaS MVP Architecture Refactor Design

## Goal

Refactor the existing local prototype into a separated, TypeScript-based HR SaaS MVP with a Web administration app, an iOS employee app, a NestJS REST API, and PostgreSQL persistence.

## Approved architecture

- Web: Next.js + TypeScript.
- API: NestJS modular monolith with REST and an OpenAPI 3.1 contract.
- Database: PostgreSQL, modeled and migrated with Prisma.
- iOS: React Native + Expo + TypeScript. Share generated API types and validation contracts with Web; keep native navigation and interaction conventions.
- Repository: pnpm workspace; shared contracts package.
- Business scope: tenant-scoped organization, users/RBAC/data scope, HC/budget, candidate/Offer/onboarding, employee changes, attendance/leave/corrections, learning assignments, payroll result import/display, notifications, employee service desk, and audit logs.
- Payroll boundary: imported result display only; no payroll calculation, tax, or payment.
- Workflow: reusable template, instance, task, and action records. Initial implementation supports sequential single-person approvals; multi-approver and conditional workflow designer are out of scope.
- Existing FastAPI/SQLite/vanilla-Web/SwiftUI prototype stays available during migration and is removed only after the TypeScript applications cover its demonstrated workflows.

## Data and API invariants

- Every tenant-owned record carries `tenantId`; API data access derives tenant identity from the authenticated session and enforces tenant and organization scope server-side.
- Organization is a tenant-scoped parent/child tree: group/company roots can contain BU or business divisions, departments can nest without a fixed depth (一级、二级、三级及更深), and positions/employees/HC budgets attach to an organization node. MVP uses one administrative tree; multiple functional reporting relationships and matrix organizations are deferred. Role data scope can target an organization subtree.
- Generic workflow instances reference business records by business type and ID; domain services own business status transitions.
- Approval decisions are immutable actions, auditable, and idempotent. Domain mutation and workflow decision must commit in one database transaction.
- Payroll imports create draft batches and line-level result data; publish makes employee payslips visible and emits notifications.
- Attendance punches are immutable events. Corrections are separate approval records and never rewrite punch history.
- API uses JSON, ISO 8601 dates/times, UUID identifiers, consistent paginated lists, and standard 401/403/404/409/422 errors.

## Migration approach

1. Add workspace, shared OpenAPI contract, Prisma schema, and application scaffolds without deleting the prototype.
2. Implement API foundation: configuration, database, authentication boundary, tenant context, permissions, audit, notifications, and generic workflow.
3. Port domain modules in dependency order: organization/people and HC/recruiting; attendance/leave/learning; payroll result display; service desk and audit.
4. Build Web management and Expo iOS against the shared contract.
5. Verify parity of key demo flows, update runbooks, and then decide whether to retire the prototype.

## Out of scope

Payroll calculation, tax filing, bank payment, external DingTalk/WeCom business integrations, multi-country policy packs, complex scheduling, conditional workflow designers, and production infrastructure rollout.
