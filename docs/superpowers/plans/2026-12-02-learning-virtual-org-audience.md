# Virtual Organization Audience Rules Implementation Plan

> **For agentic workers:** This is an in-session implementation plan for the active learning-module goal. Execute inline in the current feature branch. Do not deploy or publish from this plan.

**Goal:** Let training administrators include or exclude employees by currently effective virtual-organization membership in course, path, saved-segment, and campaign audience rules.

**Architecture:** Reuse `VirtualOrgMembership` and the existing tenant-scoped `learning.assign` employee scope. The API will expose only active virtual organizations with current members inside the caller's eligible employee scope; matching will use current, non-cancelled, effective memberships. The Web form will save the selected IDs in named rules and present explicit preview explanations.

**Tech Stack:** NestJS, Prisma/PostgreSQL, Next.js client component, OpenAPI and generated TypeScript contracts.

---

### Task 1: Add tenant-scoped virtual-organization matching

**Files:**
- Modify: `apps/api/src/learning/learning-module.dto.ts`
- Modify: `apps/api/src/learning/learning-module.service.ts`

- [x] Add `virtualOrgIds` and `excludedVirtualOrgIds` UUID arrays to the assignment rule type.
- [x] Include both fields in the allowed rule-field set and UUID validation; reject an ID present in both arrays.
- [x] Validate each selected organization belongs to the tenant and is active.
- [x] Add current membership `some` matching as an include criterion and current membership `none` matching as an exclusion, using `cancelledAt: null`, `effectiveAt(now)`, and an active virtual organization.
- [x] Extend assignment options with virtual organizations that have effective memberships among employees matching the caller's current `learning.assign` scope and eligible employee statuses.
- [x] Add `VIRTUAL_ORG` and `EXCLUDED_VIRTUAL_ORGS` preview reason codes.

### Task 2: Add Web rule controls and reusable-rule summaries

**Files:**
- Modify: `apps/web/components/LearningManagement.tsx`

- [x] Add include/exclude multi-select state and controls backed by the scoped assignment-options response.
- [x] Include those IDs in the rule object, load them from saved segments, and clear conflicting selections when an ID moves between include and exclude lists.
- [x] Explain virtual-organization include/exclude reasons in preview and campaign summaries.

### Task 3: Document and verify the rule

**Files:**
- Modify: `docs/learning-and-training.md`
- Modify: `reports/培训模块 竞品能力 现状复核.md`

- [x] Document that membership is evaluated as of the server's current time, inactive organizations and ended/cancelled membership rows do not match, and tenant employee scope remains mandatory.
- [x] Run API/Web/contracts TypeScript checks, API/Web production builds, and `git diff --check`; no tests were run.

