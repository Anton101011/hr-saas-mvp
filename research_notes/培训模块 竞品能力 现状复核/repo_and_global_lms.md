# Repository gap audit and global LMS benchmarks

## What the current repository already has

### Takeaway
The implementation covers core course administration, self-paced learning, rule-based assignments, paths with prerequisites, scheduled online/in-person/hybrid sessions, attendance, assessment/survey activities, private trainer notes, and basic reporting. The largest structural gaps are certification/compliance lifecycle, standards-based course runtime and richer content model, skills/career alignment, scheduled assignment/reminders, and learning analytics that connect participation to capability or business outcomes.

### Cited Findings
- Product documentation describes courseware categories and PDF, image, Office, audio uploads or HTTPS video links; 25 MB file limit; replacement versioning; course version snapshots; path prerequisites; rule preview/assignment; learning activities; session attendance; assessments, surveys and trainer notes. [Repository module documentation](file:///Users/dongxuma/hr-saas-mvp/docs/learning-and-training.md)
- The schema has courseware categories/assets/versions, course/path versions, assignment runs and recipient snapshots, learning sessions/enrollments/attendance events, assessments/attempts, surveys/responses, and trainer notes. [Prisma schema](file:///Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma)
- API routes expose these flows, including courseware, courses, paths, assignments, sessions, assessments, surveys, trainer notes and analytics. [Learning module controller](file:///Users/dongxuma/hr-saas-mvp/apps/api/src/learning/learning-module.controller.ts)
- The module's documented supported uploads do not include SCORM/AICC/xAPI package import or a standards-based runtime/statement store; no such learning package, attempt-event, or xAPI models appear in the schema. [Module documentation](file:///Users/dongxuma/hr-saas-mvp/docs/learning-and-training.md); [Prisma schema](file:///Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma)
- The current analytics endpoint reports status counts, session counts, overall assessment-attempt count/average, and survey counts/distributions; the schema/API do not show certification expiry, retraining alerts, competencies/skills, learning evaluation/Kirkpatrick outcomes, or ROI models. [Learning module service](file:///Users/dongxuma/hr-saas-mvp/apps/api/src/learning/learning-module.service.ts); [Prisma schema](file:///Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma)
- The schema stores assignment rules and matched employee snapshots. It does not define campaign schedules, recurrence/reminder events, dynamic re-evaluation of audiences, or notification delivery preferences for learning campaigns. [Prisma schema](file:///Users/dongxuma/hr-saas-mvp/packages/database/prisma/schema.prisma); [Learning module routes](file:///Users/dongxuma/hr-saas-mvp/apps/api/src/learning/learning-module.controller.ts)

### Inferences
- Compared with enterprise LMS offerings, this is a useful operational MVP, not yet a compliance-ready LMS or a skills-first talent development platform.
- Prioritize capability layers over adding more isolated screens: certification and renewal rules; robust learning content runtime; learner notifications/campaign automation; skills and competency evidence; analytics/evaluation.
- To remain flexible, model course activity and delivery as separately versioned objects, with tenant-configurable rules and a stable event ledger rather than hard-coded workflow branching.
- China/Brazil readiness should include language/time zone/local calendar support, downloadable/offline mobile learning, accessibility, data residency/retention controls, and localized privacy/export workflows; the repository does not document these learning-specific capabilities.

### Gaps
- This is an inspection of the current repository and checked-in docs; it does not verify deployed behavior, runtime integration configuration, or undocumented features.
- The codebase does not establish whether SCORM/xAPI, SSO, or notifications are supplied by platform-wide infrastructure outside the learning module; confirm before planning replacement work.

## Global product patterns confirmed by official sources

### Takeaway
SAP SuccessFactors and Workday emphasize governed assignments, qualification/curriculum tracking, campaign-driven communication, and audit/compliance workflows. Cornerstone and Docebo emphasize skill inference, personalized learning tied to roles/career goals, reusable content marketplaces, certifications, and learning in the flow of work. These are useful capability benchmarks, not a mandate to clone every product.

### Cited Findings
- SAP SuccessFactors Learning supports curricula/programs, assessment quizzes/exams, learning libraries, qualifications that require recurring retraining, and regulated Validated SaaS reporting options. [SAP SuccessFactors Learning Help](https://help.sap.com/docs/successfactors-learning); [SAP curricula](https://help.sap.com/docs/successfactors-learning/managing-sap-successfactors-learning-for-administrators/adding-curricula?version=2511)
- SAP assignment profiles use rule sets to match learners to the right assignments. [SAP: Assigning Courses to Learners](https://help.sap.com/docs/successfactors-learning/managing-learning-curricula/assigning-courses-to-learners)
- Workday Learning Campaigns can dynamically identify target audiences, schedule content, send notifications, assign required content, and include courses, lessons, programs, and surveys; administrators can configure up to three reminders per campaign item. Workday says it plans to migrate Campaign functionality to Engagement Builder, so implementation choices should follow current docs rather than assuming legacy campaigns remain the preferred path. [Workday: Setup Considerations for Learning Campaigns](https://doc.workday.com/admin-guide/en-us/human-capital-management/learning/learning-content/key1633536614518.html)
- Cornerstone Skills Engine describes AI-based skill profiles, multilingual skills taxonomy, auto-tagging learning content with skills, and personalized skill-building paths. [Cornerstone Skills Engine](https://www.cornerstoneondemand.com/platform/skills-engine/)
- Cornerstone's 2026 Solutions Guide describes role-based learning paths, certification/recertification automation, audit-grade reporting, external audience training, personalized recommendations based on role/goals/skills, and content from external providers. [Cornerstone 2026 Solutions Guide](https://www.cornerstoneondemand.com/resources/ebook/solutions-guide/)
- Docebo supports learning plans and certifications as sequences of e-learning and instructor-led courses, assigns them to individuals/branches/groups, and supports expiry/renewal. [Docebo: Learning Plans and Certifications](https://help.docebo.com/hc/en-us/articles/360020083980-Creating-and-managing-learning-plans-and-certifications); [Docebo certification completion](https://help.docebo.com/hc/en-us/articles/40152926694162-Completing-certifications)
- Docebo's official product page lists content creation, ILT, mobile learning, analytics, automation, integrations, content marketplace, AI, and extended audiences; it states capabilities and packaging vary by plan. [Docebo Learning Platform](https://www.docebo.com/products/learning/)
- Docebo's AI FAQ states that AI can analyze uploaded learning content and suggest skill tags from its skill catalog. [Docebo AI feature FAQ](https://help.docebo.com/hc/en-us/articles/360020125779-FAQs-on-Docebo-artificial-intelligence-features)

### Inferences
- The most transferable differentiators for this product are: dynamic learning campaigns with reminders; expiring certifications and retraining; reusable curricula/path templates; skills/role mapping and recommendations; better standards-based content support; evidence-based dashboards; and connectors into HR, calendar, identity, collaboration, and BI.
- Build these as opt-in tenant features and composable primitives, since SAP/Workday enterprise customers may prioritize compliance while smaller organizations may prioritize self-service and mobile learning.
- Use global skills taxonomies as optional mapping layers plus tenant-defined competencies, instead of imposing one universal job architecture.

### Gaps
- Official product pages describe marketed capability, not full edition entitlements, performance under tenant workloads, or implementation effort.
- The source set establishes selected official features but does not provide a controlled usability comparison or customer-reference validation for every capability.

## Priority recommendations for the current product

### Takeaway
Build a configurable learning operations layer first, then add skills intelligence and AI after the underlying events, permissions, content, and outcome data are trustworthy. The near-term roadmap should close practical compliance and adoption gaps before pursuing broad AI claims.

### Cited Findings
- Existing routes already support course versions, assignment rules, path prerequisites, session attendance, quizzes, surveys, trainer notes, and baseline analytics. [Current API routes](file:///Users/dongxuma/hr-saas-mvp/apps/api/src/learning/learning-module.controller.ts)
- SAP's curriculum qualification model and Workday's audience campaigns with scheduled reminders substantiate certification lifecycle and campaign automation as enterprise patterns. [SAP curricula](https://help.sap.com/docs/successfactors-learning/managing-sap-successfactors-learning-for-administrators/adding-curricula?version=2511); [Workday campaigns](https://doc.workday.com/admin-guide/en-us/human-capital-management/learning/learning-content/key1633536614518.html)
- Cornerstone and Docebo documentation emphasizes skill-to-content mapping, personalized learning, renewals, and outside content ecosystems. [Cornerstone Skills Engine](https://www.cornerstoneondemand.com/platform/skills-engine/); [Docebo plans/certifications](https://help.docebo.com/hc/en-us/articles/360020083980-Creating-and-managing-learning-plans-and-certifications)

### Inferences
- P0 foundation: content standards and safe preview; publishing/approval and archival; learner notifications/reminders; SCORM 1.2/2004 and xAPI/cmi5 decision; mobile download/resume and completion event ledger; tenant-level retention, audit, export, localization.
- P1 adoption: certifications with expiry/recertification, equivalency/credit for prior learning, prerequisite templates, cohorts/instructor calendars/waitlist controls, attendance roster import, reusable survey/assessment templates, learning campaigns with dynamic rules and suppression lists.
- P2 differentiation: role/skill/competency framework; skill inference with human approval; recommended courses tied to role, goals, performance and internal mobility; content marketplace/connectors; communities, mentoring and peer knowledge; embedded learning APIs.
- Measurement: add funnel and cohort views (assigned→started→completed→passed), overdue and renewal risk, attendance/no-show, skill evidence, post-training application, manager observation, learner feedback, business KPIs by org/role, exportable audit logs. Keep anonymous survey thresholds.
- China/Brazil: ship Mandarin and Brazilian Portuguese strings from localization resources, time-zone aware sessions and reminders, mobile offline/retry, accessibility, and tenant-configurable employee-data retention/export controls; conduct jurisdiction-specific legal/privacy review before setting defaults.

### Gaps
- Priority ordering is product judgment inferred from repository gaps and vendor feature patterns, not a market-survey result or promise of global ranking.
- The right choice between SCORM, xAPI/cmi5, native course blocks, or partner integrations depends on the target customers' content vendors and regulatory workflows; validate with pilot customers before committing to the full scope.

