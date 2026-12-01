# Leave and attendance configuration implementation plan

This plan executes the approved configuration design in `docs/superpowers/specs/2026-11-29-hr-saas-configurability-design.md`.

## Completion criteria

- Tenant administrators can draft, preview, publish, and audit versioned work calendars and leave policies with tenant, org-unit, and position scopes.
- Employees can see their own balance and ledger, and can submit leave only when a published policy resolves unambiguously and its calendar/rules validate the request.
- Manual balance adjustments are immutable, tenant-scoped, authorized, idempotent, and reasoned; requests reserve in the same transaction, approval converts reservation to consumption, rejection/withdrawal releases it.
- Historical requests keep the policy/calendar version and calculated units used at submission; no invented backfill is applied to existing requests.
- Calendar holidays and work schedules are administrator-maintained. No external Brazilian holiday feed, statutory accrual, payroll effect, required attachments, or irregular multi-shift rules are implied.

## Work sequence

1. **Schema and migration:** typed calendar/version/day/holiday, leave policy/version/scope, and append-only balance-ledger models; tenant composite foreign keys and unique idempotency/source keys. Add snapshots on new leave requests without fabricating values for old rows.
2. **Domain calculations:** pure functions for resolving scope precedence, finding ambiguity, parsing tenant-local dates, and calculating workday/half-day/hour usage from a versioned calendar. Cover boundaries, DST, weekends, holidays, and invalid hours first.
3. **Admin API:** scoped calendar and policy draft/read/update/preview/publish routes with optimistic version checks, audit entries, publish effective dates, and impact/conflict diagnostics.
4. **Ledger API:** permission-checked balance/history reads; reasoned manual credits/debits with idempotency and no direct balance overwrite. Add self-only reads and scope-filtered admin reads.
5. **Request lifecycle:** resolve policy server-side; validate overlap, notice, max units, and balance; reserve atomically with request/workflow creation; connect approval/rejection/withdrawal effects with exact-once transactional ledger entries.
6. **Admin and employee UI:** policy/calendar management and preview; manual adjustment and history; employee balance, calculated usage, and request form. Use current locale resources, accessible labels, narrow layouts, and clear unavailable/unconfigured states.
7. **Initial-balance import:** CSV/XLSX preview with employee/type/unit/duplicate validation and all-or-nothing confirmation, then idempotent ledger postings.
8. **Verification:** targeted service/DTO/route/database tests, real tenant-scope checks, approval/rejection/withdrawal concurrency tests, browser workflows, API regressions, Web production build, and iOS bundle export.

Each behavior change follows test-first red/green verification. Run only the touched test set while iterating, then the full relevant suite before considering this phase complete.
