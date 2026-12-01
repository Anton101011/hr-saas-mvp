# Position Ledger Implementation Plan

**Goal:** Implement the approved Job/Position staffing model with dated definitions, HC/FTE capacity, reporting relations and onboarding reservations.

**Architecture:** Stable Job/Position IDs; non-overlapping effective definition and capacity periods; dated assignments remain staffing facts. Shared ledger validates assignments and reservations in serializable transactions. Existing position/profile fields remain compatibility projections. Full organization moves, arbitrary historical corrections, approval designers and activation infrastructure remain separate work.

**Tech stack:** Prisma/PostgreSQL, NestJS, OpenAPI, Expo/React Native.

- [x] Add JobVersion, PositionVersion, PositionCapacity, PositionReportingRelation, AssignmentReportingOverride and PositionReservation with tenant-composite foreign keys. Add assignment workloadFte/hcUnits. Generate a separate additive migration with baseline records and interval constraints; preserve the already delivered initial migration.
- [x] Add regression tests for HC/FTE peaks, capacity gaps and changes, effective reporting cycles and override resolution. Run failing tests before implementation.
- [x] Implement a shared ledger for effective snapshots and interval capacity checks. Wire initial Job/Position creation, version/capacity append APIs, assignment creation, employee provisioning, Offer acceptance and arrival conversion through it.
- [x] Implement read/write APIs for dated reporting lines and personal overrides, and employee self-service history/reporting reads. Enforce tenant authorization, non-overlap, self-reporting and time-aware solid-line cycle rules.
- [x] Update the canonical OpenAPI, shared types and iOS employment screen for historical date queries, FTE and real reporting lines.
- [x] Validate migration against PostgreSQL WASM, compile API and mobile, run focused regressions and export the iOS bundle. Record implementation limits and reproducible commands.

## Explicit semantics

- Periods are half-open `[from,to)`. New definition/capacity publication is append-only, immediate or scheduled; backdated correction is rejected. Pre-baseline history is reported unavailable.
- Position definition publication supports name/status changes. Reparenting/reclassification of occupied positions requires the future coordinated organization-change command; it is not silently enabled here.
- Capacity publication checks all current/future staffing and accepted-Offer reservations. Manual pre-onboarding employees reserve capacity too. PRE_ONBOARDING assignments do not additionally consume staffed capacity.
- PRIMARY assignments default to 1 HC/1 FTE; SECONDARY defaults to 0 HC/1 FTE for backward compatibility. Explicit FTE is supported; combined employee workload is displayed, not silently forced to 100%.
- Only active/pending-exit assignments count as staffing. Accepted Offers/manual onboarding reserve capacity until arrival; arrival atomically converts the reservation to effective staffing. No double counting.
- Organizational history names are outside this increment; position/job definitions are time-aware, organization paths use current organization master data and are labelled accordingly.
- Reporting rules affect displayed reporting relationships only; they do not expand role/data scopes or change workflow templates automatically.

## Verification — 2026-10-27

- Prisma schema validation passed; generated client and API TypeScript compilation passed.
- 33 authorization, staffing policy and service regressions passed against the freshly emitted API build.
- Both PostgreSQL WASM migration suites passed: initial constraints and additive migration/data preservation. This verifies isolated SQL execution, not production deployment.
- Canonical OpenAPI contains 59 paths / 83 operations; all 57 annotated controller operations are covered and schema references resolve. Generated contract types refreshed.
- iOS strict TypeScript check passed. Expo iOS export produced a 2.5 MB Hermes bundle from 1,157 modules using Node 24. No native Xcode build, device run or signing was performed.
- Business PostgreSQL was not migrated; port 8000 remains the previous prototype.

Reproduce after workspace dependencies and Prisma client generation: run API TypeScript compilation, then `HR_API_BUILD=<compiled-api-directory> node --experimental-strip-types --test apps/api/test/*.test.mjs`; run `pnpm --filter @northstar/database test:constraints`, Prisma validate, the mobile TypeScript check and `expo export --platform ios`. This session used isolated tools under `/tmp/hr-org-tools`, `/tmp/hr-db-check` and `/tmp/hr-mobile-tools` rather than altering workspace dependency installations.
