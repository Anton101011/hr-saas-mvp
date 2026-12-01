# Enterprise Organization and Position Implementation Plan

> **For agentic workers:** Execute inline with executing-plans. User has authorized continuous implementation. Do not dispatch subagents.

**Goal:** Deliver employment-aware authorization and employee mobile organization/approval flows, backed by a complete enterprise design.

**Architecture:** Keep stable organization and position identifiers. Add Job, dated EmploymentAssignment and dated PositionRoleMapping to the current modular API. Preserve role-bound permissions and scopes in request context. Enterprise bitemporal graph publication and export execution remain explicitly planned in the design.

**Tech Stack:** NestJS, Prisma/PostgreSQL, OpenAPI, Expo/React Native.

## 1. Design and contract

- [x] Write `docs/企业级组织职位权限设计.md` with organization, time semantics, leaders/delegates, Job/Position, four-layer authorization, event matrix, API principles, export formats and implementation limits.
- [x] Extend `packages/database/prisma/schema.prisma`: Job; dated assignment (kind, start/end, position/employee); dated position-role mapping (start/end, reason). Preserve current employee organization/position columns as a migration projection; assignments are the source for new position-derived grants.
- [x] Update canonical `packages/contracts/openapi.yaml` and exported shared TypeScript types for implemented endpoints. Keep planned enterprise endpoints only in the design until implemented.

## 2. Authorization and employment APIs

- [x] Add source metadata and permissionCodes to each ActorRole. EmployeeScopeService accepts a required permission, filters roles by that permission, then computes scoped employee predicates. This prevents one role's function from borrowing another role's data scope.
- [x] Resolve active employment and valid position-role mappings on every authenticated request. Ignore PRE_ONBOARDING/SEPARATED employee position grants; never infer grants from a title. Position-derived selected/subtree roots bind to the actual assigned position organization. Refuse tenant-wide default position roles.
- [x] Add tenant-scoped Job list/create; assignment list/create; position default-role mapping list/create with separate security permission. Validate periods, single primary, duplicate/overlapping assignments, one occupied position by default, active positions and employee tenant. Serialize competing writes.
- [x] Add authenticated `/me/employment` and permission-controlled paginated `/directory`, with public-work fields and organization paths; do not expose personal contact or salary data.
- [x] Reject self-approval during task assignment and decision. Preserve the workflow requester when resolving later steps.

## 3. iOS employee application

- [x] Replace placeholder home with a configurable API login/session and actual organization, employment and approval screens in `apps/mobile`.
- [x] Keep home attendance/learning/leave/correction entry points visible and clearly identify migration status when their target API is not implemented.
- [x] Handle request errors, expired sessions, loading/refresh, empty states and decision confirmation. Never store Bearer tokens in unprotected persistent storage.

## 4. Verification and documentation

- [x] Add meaningful isolated regression tests for role-scope binding, half-open validity and self-approval candidate exclusion; demonstrate failure before implementation.
- [x] Run OpenAPI local-reference/operation-ID checks and JS/TS syntax checks. Use Prisma/TypeScript validation when dependencies are available, and explicitly report unavailable builds.
- [x] Update README and mobile runbook with implemented features, API URL, login requirements and migration limits.

## Follow-on enterprise delivery (not claimed by this implementation)

1. Bitemporal OrgUnitVersion/OrgRelation/PositionVersion, PostgreSQL overlap constraints, baseline migration and snapshot queries.
2. ChangeSet approval, serializable publication, Outbox, event consumers, activation and compensation.
3. Leadership/delegation resolution, role-version bundles, row-rule AST, field projection/write controls and historical authorization explanation.
4. Web graph/version editors and asynchronous PNG/SVG/PDF/PPTX/XLSX/CSV/JSON export jobs.

Acceptance cases for those stages are specified in the design: exact boundary-time snapshots, future grants inactive before start, same-tenant references, cycle rejection across effective intervals, no self-approval via delegation, frozen/closed position capacity, immediate revocation, and permission recheck at export download.

## Verification record

- Prisma 6.19 schema validation: passed. Initial SQL migration generated; period checks and GiST exclusion constraints added. The complete migration executed successfully in isolated PostgreSQL WASM (PGlite + btree_gist), with 9 constraint checks. No actual PostgreSQL server deployment was performed.
- API TypeScript checking and temporary CommonJS compilation: passed with generated Prisma client and declared NestJS dependencies.
- Policy regression checks: 6 passed; service/guard regression checks: 7 passed. Tests cover scope mixing, half-open periods, requester/beneficiary exclusion, capacity intervals, role-based business-organization matching, primary-transfer protection and security-template separation.
- Shared OpenAPI type generation: passed.
- Mobile dependency installation, strict TypeScript check and Expo iOS Hermes export: passed in isolated temporary folders; no Xcode build, signing or device UI verification performed.
- Expo dependencies corrected using SDK 58.0.19 bundledNativeModules.json; Node 24.22.1 used for mobile checking/export.

Follow-on enterprise items above remain unimplemented. This checklist tracks only this plan's scoped implementation tasks; it does not mark the whole enterprise design as delivered.

Database regression test: `pnpm --filter @northstar/database test:constraints`. PGlite is a development-only verification dependency; the application still uses PostgreSQL/Prisma.
