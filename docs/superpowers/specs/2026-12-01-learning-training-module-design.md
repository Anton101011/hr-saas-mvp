# Learning and Training Module Design

## Goal

Deliver a complete, tenant-safe learning and training module across the HR SaaS Web admin and iOS learner app. Reuse the existing learning assignment and training session foundation while adding reusable courseware, versioned courses, audience rules, assessments, surveys, trainer notes, attendance, and operational analytics.

## Product decisions

- Courseware business categories are tenant-configurable and hierarchical (for example, general capability, leadership development, role capability, compliance); file format and business category are separate fields.
- First-class files include PDF, images, common Office documents, audio, and external links. PDF/images preview inline where supported. Office documents remain viewable through download/open-with unless a secure conversion service is configured. Video is delivered by external link; video hosting, transcoding, and in-app streaming are outside this implementation.
- Published course versions and assignment batches are immutable snapshots. Editing a published course creates a new draft version; existing learners retain the version they were assigned.
- Delivery covers self-paced online courses, live online sessions, in-person sessions, and hybrid courses. Live meetings use configured URLs; no Zoom/Teams synchronization is included.
- Employees may be assigned by an administrator, matched by rules, or self-enroll where the course permits it. Rule matches are previewable and explainable before publication.
- Attendance supports instructor/admin marking and learner QR check-in, with a complete audit trail. External meeting attendance is manual in this scope.
- Assessments and surveys are separate records. Assessments support single choice, multiple choice, true/false, fill-in-the-blank, and written response. Closed questions are auto-graded; written responses can be manually reviewed. Surveys support choice, multi-choice, scale, and open response, with optional anonymity.
- Trainer-only notes are distinct from learner-visible feedback. Anonymous survey reports suppress identifying row-level output and small-group breakdowns.
- Files use an object-storage abstraction: local storage for development and an S3-compatible provider for deployed environments. File access is tenant-authorized and uses short-lived signed URLs; database rows store metadata, not file bytes.

## Architecture

The module is a set of linked but separately governed domain objects:

1. **Courseware library:** asset metadata and versions, storage keys or external URLs, file/media type, category, tags, language, visibility, and preview/download capabilities.
2. **Course authoring:** draft and published course versions, ordered sections and activities, courseware references, learning objectives, assessment/survey references, and completion rules.
3. **Learning paths:** ordered courses with optional prerequisites and path-level due dates.
4. **Audience and enrollment:** saved rule definitions, preview results, publish runs, assignment snapshots, self-enrollment settings, capacity, and waitlists.
5. **Delivery:** online/offline/hybrid course sessions, instructors, dates, time zone, location or meeting link, enrollment roster, and per-session attendance.
6. **Evaluation:** reusable question bank, versioned assessments and attempts, surveys and responses, learner-visible feedback, and trainer-only notes.
7. **Analytics:** permission-scoped aggregate queries for assignment progress, completion, overdue work, attendance, assessment outcomes, and survey distributions.

The API remains in the NestJS service and PostgreSQL/Prisma remains the source of truth. The Web admin owns authoring and operations. The iOS app owns the learner journey and QR check-in; trainer attendance tools are available to authorized roles on Web, with a small iOS trainer view where it materially shortens session check-in.

## Main flows

### Courseware to published course

An authorized admin uploads a file or registers an external URL, assigns a business category and visibility, and checks the generated preview capability. Course authors assemble courseware and activities into a draft version. Publishing validates required metadata, preview compatibility, delivery mode, assessment availability, and audience rules, then freezes a course-version snapshot.

### Audience selection and learner assignment

The author selects explicit employees or a rule over tenant-safe employee attributes such as organization unit, job/position, employee status, manager scope, and hire-date range. The system previews the matching count and sample, explains why an employee matches, and warns about empty or unexpectedly broad audiences. Publishing creates assignment rows from the saved audience snapshot. Re-running a rule creates a distinct assignment run and does not rewrite prior learning records.

### Learner completion

The iOS learner sees assigned and optional catalog courses, ordered path requirements, due dates, content preview/open actions, progress, sessions, check-in, assessment attempts, survey tasks, and completion evidence. Completion is derived from configured required activities rather than a client-only status toggle. The API validates progress and records activity timestamps.

### Session and attendance

Training staff create live online, in-person, or hybrid sessions with time zone, meeting link or location, trainer, and capacity. Learners enroll or join the waitlist. At the session, staff record attendance or display a short-lived session QR code for learner check-in. Attendance changes record actor, time, method, and reason.

### Assessment, survey, and notes

Assessments have a frozen published version, attempt policy, score threshold, and question set. Responses are saved as attempts and scoring is computed server-side. Surveys have a separate response model and explicit anonymity mode. Trainers add internal notes to a learner/session record; learners only see feedback explicitly marked learner-visible.

### Operations dashboard

Authorized staff filter metrics by course/version, path, session, organization, and date range. The dashboard shows assignment funnel, completion and overdue counts, enrollment and attendance rates, assessment pass/score distribution, and survey response distribution. Anonymity settings apply to dashboard aggregates and exports.

## API and permission boundaries

Add permissions for courseware read/manage, course read/manage/publish, learning-path manage, learner assignment/manage, learner self access, session manage, attendance manage/check-in, assessment manage/take/review, survey manage/respond, trainer-note read/write, and training analytics/export. All queries and storage-key operations include tenant and permission checks. Object IDs supplied by the client are not treated as authorization.

Published course, assessment, survey, and rule versions are immutable. Updates create new versions or new assignment runs. Completion, score, attendance, notes, and responses are append/audit-aware records; administrative corrections preserve who changed what and why.

## Scope boundary

This design covers the user's requested end-to-end module and standard enterprise training cases. Direct video hosting/streaming, SCORM/xAPI/cmi5 packages, meeting-platform attendance synchronization, advanced branching workflows, and native offline media download are not part of the current implementation. The data and activity model should leave room to add them without changing the learner/course identity model.

## Acceptance criteria

- A tenant admin can create categories, upload supported courseware, set visibility, and see accurate preview/download capabilities.
- A tenant admin can assemble a course from reusable courseware and learning activities, publish a version, and make a new version without altering existing learner records.
- A course can be published to explicit users or a previewed audience rule; assignment history preserves the exact recipient set and course version.
- Learners can access assigned courses on iOS, complete required content/assessment/survey activities, see progress and due status, and access session details.
- Trainers can schedule live online, in-person, and hybrid sessions, manage capacity/roster, and record QR or manual attendance with audit data.
- Assessments support the named question types and server-side scoring; surveys support the named response types and optional anonymity.
- Trainer notes remain private unless separately published as learner-visible feedback.
- Web reports show progress, completion, attendance, assessment, and survey summaries under permission and anonymity rules.
- Existing `LearningAssignment`, `TrainingCourse`, `TrainingSession`, `TrainingParticipation`, and `TrainingFeedback` behavior remains available through a migration path; historical records are not silently rewritten.
- Web and iOS are localized using the existing Chinese/Portuguese locale infrastructure.
