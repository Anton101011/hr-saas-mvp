# Learning and Training Module Implementation Plan

> **For agentic workers:** Execute the tasks in order. Keep the module on a feature branch, preserve current untracked Render/research files, and do not merge or deploy without an explicit request.

**Goal:** Implement the full HR SaaS learning and training module for Web admins and iOS learners.

**Architecture:** Extend the existing NestJS/Prisma learning and training domain with tenant-scoped courseware, immutable course versions, audience assignment runs, sessions, attendance, assessments, surveys, notes, and reporting. Web handles authoring and operations; iOS handles learner progress and QR attendance.

**Tech Stack:** Next.js, Expo React Native, NestJS, Prisma, PostgreSQL, existing workspace contracts and permission system.

---

### Task 1: Establish isolated implementation branch and dependency baseline

**Files/areas:** Git worktree or feature branch; existing workspace manifests.

- [ ] Preserve the current `main` checkout and untracked `render.yaml`, `reports/`, and `research_notes/` artifacts.
- [ ] Create the feature workspace/branch after worktree preference is resolved.
- [ ] Read `apps/web/AGENTS.md` and the relevant installed Next.js guides before editing Web code.
- [ ] Record existing `pnpm db:generate`, API build, Web build, and mobile type-check outcomes before module changes; do not run or add tests unless the user requests test verification.

### Task 2: Add tenant-scoped persistence for courseware and versioned courses

**Files:** `packages/database/prisma/schema.prisma`, new migration under `packages/database/prisma/migrations/`, shared contracts under `packages/contracts/`.

- [ ] Add configurable courseware categories, asset metadata/versions, storage provider references, and access visibility.
- [ ] Add courses, immutable course versions, ordered sections/activities, learning paths, and path-course prerequisites.
- [ ] Link existing learning assignments to a course/path version while keeping title-only legacy assignments readable.
- [ ] Add tenant-scoped unique/index constraints and migration-safe defaults for existing training records.
- [ ] Generate Prisma client and validate the schema/migration build.

### Task 3: Implement secure courseware storage and preview metadata

**Files:** `apps/api/src/learning/` storage service/controller/DTOs, configuration docs and `.env.example` placeholders, shared contracts.

- [ ] Implement local development storage and an S3-compatible provider adapter with signed upload/read URLs.
- [ ] Validate file type, size, declared MIME type, tenant ownership, and courseware visibility on every operation.
- [ ] Return preview capabilities for PDF/images, Office download/open, audio, and external video links.
- [ ] Add category/tag/visibility management and asset replacement by creating a new asset version.

### Task 4: Implement course authoring, publishing, and audience assignment API

**Files:** `apps/api/src/learning/`, `apps/api/src/learning/training.*`, permission seed/catalog, contracts/OpenAPI.

- [ ] Add draft course/version editing, ordered content activities, and publish validation.
- [ ] Add course and learning-path catalogs, required/optional activities, prerequisites, and completion policies.
- [ ] Add audience rules for explicit employees, organization scope, job/position, status, manager scope, and hire-date bounds.
- [ ] Add audience preview with match explanations and a publish-run recipient snapshot.
- [ ] Preserve existing endpoints and map legacy course/session records without destructive conversion.

### Task 5: Implement sessions, enrollment, attendance, assessments, surveys, and trainer notes

**Files:** new/extended API modules in `apps/api/src/learning/`, Prisma migration, shared contracts and OpenAPI.

- [ ] Add async, live-online, in-person, and hybrid session modes, time zone, instructor, location/link, capacity, enrollment, and waitlist.
- [ ] Add manual attendance and short-lived QR check-in with actor/method/time audit fields.
- [ ] Add reusable question bank and immutable assessment versions for single choice, multiple choice, true/false, fill-in-the-blank, and written response.
- [ ] Add server-side scoring, attempts, pass thresholds, and manual review for written responses.
- [ ] Add separate surveys with choice, multi-choice, scale, and open-text items; support anonymous and identified response modes.
- [ ] Add trainer-only notes and separately controlled learner-visible feedback.

### Task 6: Build Web admin authoring and operations

**Files:** `apps/web/app/learning/`, `apps/web/app/training/`, `apps/web/components/Learning.tsx`, `apps/web/components/Training.tsx`, new focused components and locale resources.

- [ ] Add courseware library, category/tag filters, upload progress, preview/download, and visibility controls.
- [ ] Add course builder, version publishing, learning paths, assignment-rule preview, and assignment batches.
- [ ] Add sessions, roster/waitlist, attendance and QR presentation, assessment/survey authoring, and trainer-note views.
- [ ] Add permission-scoped dashboards for progress, completion/overdue, attendance, assessment, and survey distributions.
- [ ] Add Chinese and Portuguese labels and accessible loading/error/empty states.

### Task 7: Build iOS learner journey and check-in

**Files:** `apps/mobile/components/LearningScreen.tsx`, `apps/mobile/components/TrainingScreen.tsx`, navigation, locale resources, required Expo configuration/dependencies only if needed.

- [ ] Add assigned courses, optional catalog, learning paths, progress, due dates, resume points, and course detail.
- [ ] Add PDF/image preview or safe system open, Office download/open, and external video links.
- [ ] Add live-session links, in-person details, learner self-enrollment, and QR check-in.
- [ ] Add assessment attempts, surveys, learner-visible feedback, and notifications/state refresh.
- [ ] Add role-gated trainer check-in view only where the shared iOS app needs to support session operators.

### Task 8: Add analytics and exports, then update product documentation

**Files:** API analytics/report services, Web dashboard components, `README.md`, learning/training docs.

- [ ] Add filtered aggregate views for learning progress, course completion, overdue work, enrollment, attendance, assessment outcomes, and surveys.
- [ ] Enforce anonymous survey suppression in both UI and export endpoints.
- [ ] Document object model, permission codes, storage configuration, migration/seed steps, and operational limitations.

### Task 9: Verify implementation without changing existing records

**Files/areas:** workspace build and type-check commands; migration output.

- [ ] Run `pnpm db:generate` and `pnpm --filter @northstar/database db:validate`.
- [ ] Run `pnpm --filter @northstar/api build`.
- [ ] Run `pnpm --filter @northstar/web build`.
- [ ] Run the mobile TypeScript check/build available in `apps/mobile/package.json`.
- [ ] Inspect migration SQL and final Git diff; report any verification blocked by unavailable package-network access.

---

Implementation will preserve historical training data and keep each migration and UI slice reviewable. No production data or external storage account will be configured from this plan.
