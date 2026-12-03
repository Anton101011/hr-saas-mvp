# SCORM 1.2 Runtime Implementation Plan

> **For agentic workers:** Use this plan task-by-task in the active project workspace. Preserve existing uncommitted learning-module work.

**Goal:** Import SCORM 1.2 ZIP packages, launch them on an isolated origin, persist runtime state, and map completion to the learner's versioned assignment.

**Architecture:** Reuse `CoursewareAsset` and its version snapshots for package identity. Parse and validate uploaded archives on the API, store versioned package resources in object storage, and keep launch grants short-lived and assignment-scoped. Run SCOs on a separate `apps/scorm-player` origin with a same-origin SCORM `API` adapter; the player server proxies content and commits to the API using the launch grant. The API validates CMI fields and applies completion through the existing assignment-progress rules.

**Tech Stack:** NestJS, Prisma/PostgreSQL, Node.js zlib with central-directory limits, strict SCORM manifest parser, isolated Next.js player app, Render service.

---

### Task 1: Versioned package metadata and bounded archive import

**Files:**
- Modify: `packages/database/prisma/schema.prisma`
- Create: `packages/database/prisma/migrations/20261201200000_learning_scorm12_package/migration.sql`
- Modify: `apps/api/package.json` and `pnpm-lock.yaml`
- Create: `apps/api/src/learning/scorm12-package.ts`
- Modify: `apps/api/src/learning/learning-module.dto.ts`
- Modify: `apps/api/src/learning/learning-module.service.ts`
- Modify: `apps/api/src/learning/learning-module.controller.ts`

- [x] Add SCORM package metadata to `CoursewareAssetVersion`: launch path, package standard, and a JSON file index with normalized path, content type, object key, and expanded byte count.
- [x] Accept ZIP uploads with a valid SCORM 1.2 root `imsmanifest.xml`, one resolvable SCO launch resource, safe relative paths, at most 5,000 entries, at most 100 MiB expanded content, and no individual file above 25 MiB. Preflight the central directory and enforce bounded decompression; ZIP64, encrypted archives, and compression other than stored/deflate are rejected.
- [x] Store extracted objects under `{tenantId}/{assetId}/v{version}/{normalizedPath}`. Keep each courseware version bound to its own package index.
- [x] Reject traversal, absolute paths, drive prefixes, symlinks, duplicate paths, encrypted entries, unsupported compression, missing launch resources, malformed XML, and invalid CRC/size before creating the courseware row.
- [x] Add the admin upload selector and label SCORM as import-validated while playback is pending; prevent learner self-completion of these activities until runtime exists.
- [x] Run Prisma schema validation and API/Web TypeScript checks; do not apply the migration to any database.

### Task 2: Short-lived assignment launch grants

**Files:**
- Modify: `packages/database/prisma/schema.prisma`
- Modify: the SCORM migration
- Modify: `apps/api/src/learning/learning-module.dto.ts`
- Modify: `apps/api/src/learning/learning-module.service.ts`
- Modify: `apps/api/src/learning/learning-module.controller.ts`

- [x] Create random, hashed, expiring launch grants bound to tenant, employee, assignment, course version, activity ID, and package version. The token expires after 15 minutes idle, renews on commit, and has an 8-hour hard limit.
- [x] Require `learning.read` and self-assignment ownership when creating a grant; public grant endpoints expose only package launch data and scoped CMI state.
- [x] Provide token-authorized package-file, launch-data, commit, and finish endpoints. Use constant-time token hash comparison, expiry checks, path-index membership, and `Cache-Control: no-store`.
- [x] Persist CMI 1.2 core values with an assignment-version compare-and-swap. On finish, only `completed`/`passed` map to activity completion; failed/incomplete attempts remain in CMI state and do not complete the activity.
- [x] Emit xAPI-compatible launch, activity completion, score, and duration statements; raw answers and suspend data are excluded from xAPI exports.

### Task 3: Isolated SCORM player origin

**Files:**
- Create: `apps/scorm-player/package.json`, `apps/scorm-player/next.config.ts`, and player routes/components
- Modify: `pnpm-workspace.yaml`, root scripts, and `render.yaml`
- Modify: `.env.example` and learning deployment docs

- [x] Add a separate player web service/origin. SCO HTML is not served from the HR web or API origin.
- [x] Proxy only grant-scoped launch metadata and indexed package files through the player server; apply no-referrer, restrictive CSP, and no-store headers.
- [x] Render a parent page that exposes the SCORM 1.2 `API` adapter and launches the SCO in a child frame on the same isolated player origin.
- [x] Implement the eight SCORM 1.2 methods with standard string return values and bounded core CMI state.

### Task 4: Learner launch flow

**Files:**
- Modify: `apps/api/src/learning/learning-module.controller.ts`
- Modify: `apps/web/components/Learning.tsx`
- Modify: `apps/mobile/components/LearningScreen.tsx`
- Modify: `apps/web/components/LearningManagement.tsx`

- [x] Add SCORM activity launch actions in Web and iOS for the learner's own active assignment.
- [x] Keep a visible player save/finish/error status and refresh learner assignments when returning from the player.
- [x] Prevent course completion outside the existing required-activity, assessment, and survey checks.
- [x] Identify SCORM 1.2 package versions in courseware management and retain package-version snapshots after publish.

### Task 5: Documentation and verification

**Files:**
- Modify: `docs/learning-xapi-interoperability.md`
- Modify: `docs/learning-and-training.md`
- Modify: `reports/培训模块 竞品能力 现状复核.md`

- [x] Document the isolated-origin requirement, archive limits, runtime fields, completion mapping, and SCORM 1.2 support boundary.
- [x] Run API, Web, Mobile, and player TypeScript checks, Prisma validation with a placeholder `DATABASE_URL`, player production build, and `git diff --check`.
- [x] Leave deployment migrations unapplied; report the exact migration required before staging can accept SCORM uploads.

### Task 6: Expand constrained SCORM 1.2 CMI coverage

- [x] Add student preference fields and indexed objective/interaction fields to the runtime CMI map.
- [x] Return objective/interaction counts from saved indexed state; reject sparse or oversized indexed arrays at the API boundary.
- [x] Reset per-attempt session time on launch and accumulate read-only total time once on finish.
- [x] Keep answer-level interaction state private to the assignment grant; xAPI export continues to omit response values and suspend data.
- [x] Run API/player TypeScript checks, player production build, and `git diff --check` without applying the database migration.
- [ ] Validate against representative customer SCORM packages before claiming broad compatibility.
