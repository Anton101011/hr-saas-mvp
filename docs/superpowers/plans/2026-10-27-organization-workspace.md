# Organization Workspace Implementation Plan

**Goal:** Deliver cost centers, effective leaders, employment counts, organization chart and scoped Web/iOS HC requests.
**Architecture:** Prisma/Nest authoritative records; action-specific HC scope; React SVG layout and shared contracts. Current SQLite prototype gets compatible organization preview only. No Git repository is present.
**Tech Stack:** PostgreSQL/Prisma, Nest, Next/React, Expo.

- [x] Write failing organization counts and HC scope tests; verify excluded statuses, subtree totals, action scope and permission isolation.
- [x] Add CostCenter/OrgLeadership, OrgUnit.costCenterId and SUSPENDED migration; PostgreSQL composite FKs and leadership overlap/range constraints. Preserve prior migrations.
- [x] Add organization details/maintenance APIs, effective leaders and counts; wire suspended capacity. Keep leader display separate from authorization.
- [x] Scope HC reads/writes by action and organization; validate remaining capacity on draft and submit in serializable transactions; test over-capacity rollback.
- [x] Update OpenAPI/types. Implement Web API session, organization/HC management and SVG chart (orientation, subtree, collapse, zoom, full screen, SVG/PNG).
- [x] Implement mobile HC draft/submit and organization metadata, unify mobile theme; update legacy prototype preview.
- [x] Compile/test/migrate in isolated database, verify browser interactions and iOS export. Record exact limits and run instructions.


## Verification record

2026-10-27: 42 API regressions, 2 SVG layout tests and all 3 isolated PostgreSQL WASM migration suites passed. Prisma validation, API/Web/iOS TypeScript checks, Next production build and iOS Hermes export (1,158 modules / 2.5 MB) passed. Prototype metadata integration checks passed on a temporary SQLite database, including permission/expiry/FK checks.

Chrome checked live 8000 organization diagram direction, scale, full screen/Escape, local subtree, SVG/PNG downloads, metadata form and 390px layout without script errors. Next browser checked the demo, API login and HC save/submit/refresh using explicitly mocked responses; a delayed response after logout initially restored old data, the session-generation guard fixed it, and regression passed.

Local 8000 was restarted after backing up its SQLite data. The old database needed a composite employee identity index for metadata FKs; the final integration check and real service startup passed. Local 3000 serves the current built Next preview. Canonical OpenAPI now has 64 paths / 90 operations, covering all 64 annotated API operations.

No business PostgreSQL migration, actual-new-DB end-to-end deployment, native device run or iOS signing was performed. Existing business modules outside this requested increment remain governed by the prior migration status. See `docs/组织工作区与双端HC交付说明.md` for details and commands.
