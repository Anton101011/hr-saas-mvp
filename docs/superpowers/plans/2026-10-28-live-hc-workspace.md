# Live HC Workspace Implementation Plan

**Goal:** Run the new architecture on an isolated persistent local PostgreSQL and deliver missing Web configuration/approval screens.
**Architecture:** Existing Nest/Prisma workflow and capacity ledger remain authoritative. Add a security-scoped account lookup, small Web screens and reproducible local setup. Preserve SQLite prototype.
**Tech Stack:** PostgreSQL16, NestJS, Prisma6, Next16, Expo58.

- [x] Start isolated loopback PostgreSQL, generate private local credentials, deploy the existing migrations and bootstrap a local tenant/admin; verify real SQL state.
- [x] Add tenant-isolated work-account lookup under existing security-management permission; test projection, validation and isolation before exposing in UI.
- [x] Add Web position/capacity and annual-budget configuration with permission-specific reads and existing endpoints; validate boundary and disabled states.
- [x] Add single-step HC template configuration and assigned-task approval UI using existing workflow routes; verify invalid/self/stale tasks remain rejected.
- [x] Start real API and Web, seed explicit development actors, execute HTTP and browser end-to-end HC submission/approval and negative checks; repair actual integration defects.
- [x] Verify API/mobile/Web types, existing regressions, production build and record exact local startup/login paths and limitations.


## Verification

2026-10-28: native PostgreSQL16 installed and running on 127.0.0.1:55432 with isolated data and private credentials. All three existing migrations deployed. Real HTTP tests passed approval/rejection, quota release, scope/tenant isolation, self/duplicate rejection, serializable concurrent submit and budget rollback. Real three-account Chrome flow passed Job/Position/budget/template creation and request submission/approval; no page script errors. The exact mobile ApiClient passed a real request/approval flow (not native UI).

44 API regressions + 2 diagram tests, API/Web/mobile TypeScript, canonical refs/operation coverage (65 paths / 91 operations / 65 annotations), Next production build passed. Fixed real-integration defects in login/submit status codes and first-budget empty UUID. Kept prior SQLite data separate. No production deployment, iOS native run/signing or unrelated module expansion.
