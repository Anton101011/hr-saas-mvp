# Flow Canvas and RBAC Plan

**Goal:** Deliver an executable serial HC flow canvas and versioned role CRUD/account authorization with real action-level UI guards.
**Architecture:** Existing templates/steps and RBAC grants remain authoritative. Add optimistic versions, protected CRUD APIs and typed Web editors. Native local PostgreSQL already runs in isolation.

- [x] Failing regressions: stale flow publication, system/referenced role protection, role update and account authorization version conflicts.
- [x] Add Role.version/User.accessVersion migration; implement role update/delete/direct-grant lookup, audit, constraints and action permissions; validate real DB migration.
- [x] Add serial canvas state operations/validation tests; implement node editor, ordering, zoom/fullscreen, undo/redo and version-aware publication.
- [x] Implement role/account UI with permission catalog, scoped role definitions and checked direct grants; hide unauthorized menus/actions and refresh current permissions after writes.
- [x] Update canonical OpenAPI/shared types; run API/UI tests, type checks, production build and real browser/API verification of multi-step workflow + role CRUD/revocation; document limits.


## Verified

2026-10-28: 50 API regressions, 8 Web state/layout/permission regressions, 4 SQL migration suites passed; API/Web/mobile TypeScript checks, canonical references/types and Next production build passed. Contract now 66 paths/95 operations, covering 69 annotated operations. Native PostgreSQL increment applied; seeded existing admin with separate users.read, roles.update/delete permissions without password reset.

Real HTTP passed CRUD, system/last-admin and referenced-role protection, stale role/grant/flow conflicts, position-template scope restriction policy, immediate revocation/restoration with old JWTs, and user→role serial HC approval. Real Chrome passed drag order, insert/copy/delete, undo/redo, validation, publication, role CRUD/permission controls, direct grant save, unauthorized navigation/create-button hiding and 390px layout without page errors. Fixed Role nested composite-tenant create duplication found during native verification; cleaned its unused diagnostic role through the audited API.

Boundary: serial HC flows only; role steps are any-one decisions; in-module drafts are not server draft storage; no native iOS admin canvas or production deployment. See delivery note for commands and retained explicit development fixtures.

Independent requesting-code-review found one Important UI auth-refresh ordering defect. Verified red with a mocked browser scenario, then committed /me context before business loads, made toolbar refresh read /me first, aligned tenant-only menu/load checks, and restored login/cache cleanup on401. Reviewer confirmed source fix; browser regression recorded below after verification.

Final browser rerun passed on rebuilt Web: mocked narrow-scope/401 permission-refresh regression; real connector insertion, copy/delete, drag, undo/redo, publication, role CRUD and direct grants, hidden unauthorized menus/create action and 390px layout. No page errors. Final preview remains on3000, API on4000, native DB on55432.
