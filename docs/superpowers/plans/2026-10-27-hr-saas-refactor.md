# HR SaaS MVP Architecture Refactor Implementation Plan

> **For agentic workers:** Execute inline in the current workspace; preserve the legacy prototype until replacement flows are available. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the HR SaaS MVP from FastAPI/SQLite/vanilla Web/SwiftUI to a separated Next.js + NestJS + PostgreSQL/Prisma + Expo TypeScript workspace while preserving the approved HR workflows.

**Architecture:** Use a pnpm monorepo with apps for Web, API, and iOS plus a shared package generated from OpenAPI. NestJS is a modular monolith; Prisma/PostgreSQL owns tenant-scoped persistence. Keep the old implementation as a migration reference until functional parity is reached.

**Tech Stack:** pnpm workspace, Next.js, NestJS, OpenAPI 3.1, PostgreSQL, Prisma, React Native, Expo, TypeScript.

---

## Target file structure

- `package.json`, `pnpm-workspace.yaml`, `turbo.json`: workspace commands and package graph.
- `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/nest-cli.json`, `apps/api/src/main.ts`, `apps/api/src/app.module.ts`: API app scaffold and OpenAPI publication.
- `apps/web/package.json`, `apps/web/next.config.ts`, `apps/web/tsconfig.json`, `apps/web/app/layout.tsx`, `apps/web/app/page.tsx`: Web app scaffold.
- `apps/mobile/package.json`, `apps/mobile/app.json`, `apps/mobile/tsconfig.json`, `apps/mobile/app/_layout.tsx`, `apps/mobile/app/index.tsx`: Expo iOS app scaffold.
- `packages/contracts/openapi.yaml`: canonical REST contract for both clients.
- `packages/contracts/package.json`: generated-client/types package boundary.
- `packages/database/package.json`, `packages/database/prisma/schema.prisma`: Prisma schema and migration commands.
- `docs/superpowers/specs/2026-10-27-hr-saas-refactor-design.md`: approved architecture and invariants.
- `README.md`: target workspace setup, service commands, and migration status.
- Existing `server/`, `web/`, and `ios/` remain untouched during the scaffold phase.

## Execution phases

### Phase 1: Contract and workspace foundation

- [x] Add workspace manifest and root scripts for `dev`, `build`, `lint`, and Prisma commands.
- [x] Add shared OpenAPI 3.1 YAML covering auth, dashboard, organization, employees, RBAC, HC, recruiting, workflows, attendance/leave, learning, payroll result display, notifications, service desk, blacklist, and audit.
- [x] Add Prisma package and PostgreSQL schema for tenant, users, organization, employees, role/permission/data scope, HC, candidates/offers, generic workflow, attendance/leave, learning, payroll results, messages, service desk, blacklist, and audit.
- [x] Add NestJS bootstrap with health endpoint and Swagger document at `/docs` using the checked-in contract.
- [x] Add Next.js route shell and Expo employee app shell.
- [x] Update README with commands, API contract location, PostgreSQL configuration, and legacy-prototype status.
- [x] Run static validation: package JSON parsing and OpenAPI YAML/reference validation. Prisma CLI and TypeScript dependencies are not installed in this environment, so schema/compiler validation awaits dependency installation; do not claim app builds.

### Phase 2: API platform foundation

- [x] Add environment validation, Prisma connection, request ID, authenticated tenant context, and consistent API error mapping.
- [x] Add user login/session boundary and `GET /v1/me`; never accept tenant ID from ordinary client input as authorization.
- [x] Add permission catalog, role assignment, organization subtree data-scope checks, and audit helper.
- [ ] Add generic workflow template/instance/task/action services with sequential approvals and atomic domain/workflow updates. (Template, task, decision, and transaction-scoped start services exist; connect each domain transition atomically during Phases 3–4.)
- [ ] Add transactional outbox and in-app notification persistence; do not add third-party HR integrations.

### Phase 3: Organization, HC, recruiting, and core people

- [ ] Implement organization unit and position read/write APIs with tenant checks and parent-cycle rejection. (Organization list/create and position list are in place; position writes and cycle-aware moves remain.)
- [ ] Implement employees and employee changes (transfer/separation) with before/after snapshots and workflow links. (Scoped list, detail, and pre-onboarding profile creation are in place.)
- [ ] Implement HC budget and request lifecycle: draft, submit, approve/reject, withdraw, and remaining-count checks.
- [ ] Implement candidate and Offer lifecycle, blacklist exact-contact checks, accepted Offer to pre-onboarding employee conversion, and arrival confirmation.

### Phase 4: Attendance, leave, learning, payroll results, messaging

- [ ] Implement immutable punches, leave type/request lifecycle, and supervisor-approved correction requests.
- [ ] Implement employee-owned learning assignments and status updates.
- [ ] Implement spreadsheet result import, row validation, draft batch, publish, employee payslip list/detail, and publish notification; no calculation engine.
- [ ] Implement notification inbox/read state and employee service request/thread/status APIs.
- [ ] Implement scoped audit-log query for HR/admin.

### Phase 5: Web and iOS migration

- [ ] Build Web login, dashboard, organization/employee, HC/recruiting, core HR, attendance, payroll import, role, service desk, and audit screens against the generated client.
- [ ] Build Expo iOS employee home, punch/calendar, leave/correction request, approvals, directory, learning, payslips, notifications, and service requests.
- [ ] Confirm both clients use the same API contract and server-side authorization; keep iOS free of admin bulk/configuration actions.

### Phase 6: Cutover readiness

- [ ] Document data migration/export from SQLite demo data to PostgreSQL only if user wants existing demo records retained.
- [ ] Compare all README demo flows against the TypeScript implementation.
- [ ] Retire Python/vanilla-Web/SwiftUI source only after the replacement is accepted and any required data has been migrated.

## Static verification commands

- `node -e "for (const f of ['package.json','apps/api/package.json','apps/web/package.json','apps/mobile/package.json','packages/database/package.json','packages/contracts/package.json']) JSON.parse(require('fs').readFileSync(f,'utf8')); console.log('package JSON: OK')"`
- `pnpm --filter @northstar/api exec tsc --noEmit` when packages are installed.
- `pnpm --filter @northstar/database exec prisma validate` with `DATABASE_URL` configured and Prisma CLI installed.
- `pnpm --filter @northstar/web build` and Expo platform build after dependency installation and Xcode availability.

## Scope note

This plan is intentionally staged: the initial scaffold is useful on its own, but does not replace domain functionality. Do not delete the prototype or claim full refactor completion before Phases 2–6 are implemented and verified.
