# Trainer Academic Backend Design

**Status:** Batch 2B implemented locally; cloud deployment was not performed. The implementation update at the end supersedes proposal-era statements and records actual decisions and remaining limitations.

## 1. Existing capability inventory

| Area | Current state | Reusable infrastructure / gap |
|---|---|---|
| Trainer identity | The verified dashboard resolver now requires the dedicated `TRAINER` role. Founder, Admin, and HR retain higher priority. | Designation and department do not grant academic access. Personal employee permissions remain independently assigned. |
| Courses and curriculum | Static provider, course, programme, and curriculum fixtures live in `src/lib/course-catalogue.ts`. | Useful for synthetic demo seed candidates after review, but not a database source of truth. |
| Academic records | The legacy LMS still contains demo views, but Trainer operations now use the shared academic tables and authorized APIs. | Batch 2B implements courses, curriculum, batches, students, enrollments, Trainer assignments, sessions, and attendance. Assessments, results, and progress remain unavailable. |
| RBAC | `Role`, `Permission`, `RolePermission`, individual grants, bundles, department grants, and append-only assignment history are in Prisma. Scopes are `OWN`, `DIRECT_REPORTS`, `REPORTING_TREE`, `DEPARTMENT`, and `ORG`. | `requireActor`, `scopeWhere`, and `canAccessRecord` derive the actor from the verified session and fail closed. Department membership alone grants nothing. Existing employee scopes do not represent academic batch assignments. |
| LMS permission | The catalogue contains `lms.manage`, described in its seed migration as “no data model yet.” It was initially assigned to Admin at `ORG`. | Do not treat this broad legacy capability as Trainer authorization. The later Admin catalogue migrations narrow Admin to an exact six-permission policy; the current migration files do not include `lms.manage` in that six. |
| FDP & STP | `FDPSession` is a real schema model with `collegeId`, `sessionDate`, `trainerName`, and nullable `trainerEmployeeId`; it is not a regular training session or batch. The FDP/STP UI still reads mock session arrays. `/api/sales/fdp` is deliberately locked and returns 401; its unauthenticated original is retained under `_locked`. | Keep FDP & STP separate and unchanged. Do not reuse the model, UI, or locked handler for academic training. |
| Audit | The H3 migration defines append-only database guards for `AuditLog`. `src/lib/ops/core.ts` writes audit rows through the transaction executor; current service mutations generally commit the record and audit event together. | Reuse the audit model and transactional helper. Academic entities are not currently included in its `AuditEntity` union. Deployment of the guards is not established by repository files alone. |

### Migration and deployment evidence

Read-only preflight verified 36 finished migrations on the development Supabase project and the same 36 migration names/checksums on the disposable local `awfishub_migration_check` database. The three academic migrations were applied only to that disposable local database. Live `awfishub_runtime` is a login role with `LOGIN`, `NOSUPERUSER`, and `NOBYPASSRLS`; it inherits `awfishub_app`. No cloud migration or data write was performed.

RLS in the current architecture is not an actor-level authorization substitute: the app has historically connected as the table owner, which bypasses RLS, and the H1 `awfishub_app` policies are broad per-table policies. API services must enforce actor permissions and academic record scope. A future restricted runtime role and actor-aware RLS would provide defense in depth, but that deployment/runtime change needs a separate verification plan.

## 2. Recommended shared academic data model

Use one shared academic schema for all education workflows. Courses, students, batches, sessions, results, and progress are not duplicated per role. The regular academic model has no foreign key to `College` or `FDPSession`; add an institution relationship only after an actual enrollment workflow requires it.

```mermaid
erDiagram
  Course ||--o{ CourseModule : contains
  CourseModule ||--o{ CourseTopic : contains
  Course ||--o{ TrainingBatch : offered_as
  TrainingBatch ||--o{ BatchEnrollment : has
  Student ||--o{ BatchEnrollment : enrolls
  TrainingBatch ||--o{ BatchAssignment : staffed_by
  Employee ||--o{ BatchAssignment : assigned_to
  TrainingBatch ||--o{ TrainingSession : schedules
  TrainingSession ||--o{ StudentAttendance : records
  BatchEnrollment ||--o{ StudentAttendance : attends
  BatchEnrollment ||--o{ CourseProgress : progresses
  CourseTopic ||--o{ CourseProgress : tracked_at
  TrainingBatch ||--o{ Assessment : assesses
  Assessment ||--o{ AssessmentResult : receives
  BatchEnrollment ||--o{ AssessmentResult : earns
```

All primary keys should be UUIDs. Use restrictive foreign keys and lifecycle statuses instead of deleting records referenced by attendance, progress, results, or audit history. Keep status values as strings with migration-managed `CHECK` constraints, consistent with the current schema style. Store timestamps in `timestamptz`.

| Entity | Purpose, fields, keys, and relationships | Uniqueness and indexes | Lifecycle, ownership, audit |
|---|---|---|---|
| `Course` | Reusable course definition: `id`, `code`, `version`, `title`, `provider`, `programme`, optional `description`, `status`, timestamps. | Unique `(code, version)`; index `(status, title)`. | `DRAFT`, `ACTIVE`, `ARCHIVED`. Founder/approved Education owner maintains. Do not edit a version once an active batch uses it; create a new version. Audit create, activate, archive, and material edits. |
| `CourseModule` | Ordered module under `courseId`; fields `id`, `courseId`, `code`, `title`, `sortOrder`, `status`. FK to `Course`. | Unique `(courseId, code)`; index `(courseId, sortOrder)`. | `ACTIVE`, `ARCHIVED`. Owned by course editor; immutable while referenced by active batches. Audit changes. |
| `CourseTopic` | Progress and assessment unit under `moduleId`; fields `id`, `moduleId`, `code`, `title`, `sortOrder`, `status`. FK to `CourseModule`. | Unique `(moduleId, code)`; index `(moduleId, sortOrder)`. | `ACTIVE`, `ARCHIVED`. Same ownership/freeze rule as modules. Audit changes. |
| `TrainingBatch` | Cohort for one course version: `id`, `courseId`, `code`, `name`, `startsAt`, `endsAt`, `status`, timestamps, `createdById`. FK to `Course` and `Employee`. | Unique `code`; index `(courseId, status, startsAt)`. | `DRAFT`, `PLANNED`, `ACTIVE`, `COMPLETED`, `CANCELLED`. Approved Education owner creates and activates. Audit lifecycle and course changes. |
| `Student` | One shared learner identity: `id`, `studentCode`, `fullName`, optional `email`, optional `phone`, `status`, timestamps. Email/phone are sensitive PII. | Unique `studentCode`; optional normalized-email index only if deduplication is approved. | `ACTIVE`, `INACTIVE`, `ARCHIVED`. Approved enrollment owner creates/updates. No student login/account link in this batch. Audit status and PII changes without copying PII into audit details. |
| `BatchEnrollment` | Joins one `Student` to one `TrainingBatch`: `id`, `batchId`, `studentId`, `status`, `enrolledAt`, optional `completedAt`, `createdById`. | Unique `(batchId, studentId)`; indexes `(studentId, status)` and `(batchId, status)`. | `ENROLLED`, `COMPLETED`, `WITHDRAWN`. Approved enrollment owner creates/withdraws; Trainer is read-only. Audit enrollment and status changes. |
| `BatchAssignment` | Explicit staff-to-batch access: `id`, `batchId`, `employeeId`, `assignmentType`, `activeSlot`, `assignedById`, `assignedAt`, optional revocation fields/reason. Types start with `TRAINER`; later types require approval. | Unique active `(batchId, employeeId, assignmentType, activeSlot)` using the existing nullable-active-slot pattern; indexes `(employeeId, activeSlot)` and `(batchId, activeSlot)`. | Active/revoked history; never delete. Founder/approved Education owner assigns and revokes. Assignment is the Trainer data boundary, not department membership or designation. Audit every assignment/revocation. |
| `TrainingSession` | Regular academic session: `id`, `batchId`, optional `topicId`, `title`, `startsAt`, `endsAt`, `locationOrLink`, `deliveryMode`, `status`, timestamps, `createdById`. | Index `(batchId, startsAt, status)` and `(topicId, startsAt)`. Enforce `endsAt > startsAt` and topic/course match. | `SCHEDULED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`. Founder schedules/manages across batches; an assigned Trainer schedules within assigned batches. Only Founder may reschedule/cancel in this scope. Audit changes. |
| `StudentAttendance` | One roster mark per enrollment per session, preserving original marker/time plus correction actor/time/reason. | Unique `(sessionId, enrollmentId)`; indexes `(sessionId, status)` and `(enrollmentId, markedAt)`. A trigger validates session/enrollment batch match. | `PRESENT`, `ABSENT`, `LATE`, `EXCUSED`. Assigned Trainer records initial marks; Founder corrections require reason and retain previous/new values in a same-transaction audit event. |
| `CourseProgress` | Topic completion for one enrollment: `id`, `enrollmentId`, `topicId`, `status`, `progressPercent`, `updatedById`, timestamps, optional completion time. | Unique `(enrollmentId, topicId)`; indexes `(enrollmentId, status)` and `(topicId, status)`. Validate topic belongs to the enrolled course and percent is 0–100. | `NOT_STARTED`, `IN_PROGRESS`, `COMPLETED`. Assigned Trainer updates. Audit prior/new status and percent. |
| `Assessment` | Batch-specific assessment definition: `id`, `batchId`, optional `topicId`, `code`, `title`, optional instructions, `dueAt`, `maxScore`, `status`, timestamps, `createdById`. | Unique `(batchId, code)`; index `(batchId, status, dueAt)`. Validate topic belongs to the batch course and `maxScore > 0`. | `DRAFT`, `PUBLISHED`, `CLOSED`, `ARCHIVED`. Approved Trainer may create/manage assessments in assigned batches; publication/override rules need approval. Audit create, edit, publish, close. |
| `AssessmentResult` | One result per assessment/enrollment for the desktop-demo scope: `id`, `assessmentId`, `enrollmentId`, `score`, optional feedback, `status`, submitted/graded timestamps, `gradedById`. | Unique `(assessmentId, enrollmentId)`; indexes `(assessmentId, status)` and `(enrollmentId, gradedAt)`. Validate assessment and enrollment share a batch; score is 0–maxScore. | `PENDING_REVIEW`, `GRADED`, `RETURNED`. Assigned Trainer records results; corrections after publication require explicit policy. Audit all score and status changes. One attempt only until resits are approved. |

Use composite foreign keys or migration-managed checks where they can enforce same-batch/course invariants (attendance/session/enrollment; result/assessment/enrollment; progress/topic/enrollment). If Prisma cannot express the invariant, add a named SQL constraint/trigger and a PostgreSQL regression test; do not rely on UI validation.

### Models deliberately excluded

No separate provider, programme, institution, student account, attempt history, certificate, payment, notification, or report-snapshot tables. Store provider/programme labels on `Course`; compute reports from source rows. Add these only when an approved workflow requires independent lifecycle or ownership.

## 3. Proposed permissions and academic scope

The current RBAC scope set has no academic assignment scope. `OWN` and reporting scopes refer to employees; `DEPARTMENT` is not a substitute for batch assignment. Add a narrow `ASSIGNED_BATCHES` scope and a shared helper that composes the permission with active `BatchAssignment` rows. This requires updating the TypeScript scope vocabulary, SQL scope constraints/guards, and tests; it must not broaden existing employee or department rules.

The verified dashboard mapping recognizes only an active `TRAINER` RBAC role for the Trainer workspace. It does not infer academic access from the legacy `Employee.role`, designation, or department. The `EMPLOYEE` permission fingerprint is unchanged and personal operations still require their separately assigned capabilities.

Approved Batch 2B permission catalogue and scope assignments:

- `academic.batches.view`, `academic.batches.manage`
- `academic.courses.manage`
- `academic.students.view`, `academic.students.contacts.view`
- `academic.enrollments.manage`, `academic.assignments.manage`
- `academic.sessions.view`, `academic.sessions.manage`
- `academic.sessions.schedule`
- `academic.attendance.view`, `academic.attendance.record`
- `academic.progress.view`, `academic.progress.update`
- `academic.assessments.view`, `academic.assessments.manage`
- `academic.results.view`, `academic.results.record`
- `academic.reports.view`

`academic.courses.manage` is Founder/approved Education-owner only in the first demo. Reading a course/topic through a batch requires `academic.batches.view` on that batch; no independent global course list is exposed to Trainers.

| Role | Proposed academic access | Explicit limits |
|---|---|---|
| Founder | `ORG` course, batch, student, enrollment, assignment, session, and attendance access; attendance correction requires a reason and audit. | Existing authenticated Founder role is the authority. |
| Trainer | `ASSIGNED_BATCHES` view for assigned batches/students/sessions; session scheduling and initial attendance within an active assignment. | No batch creation, enrollment, assignment changes, student contacts, existing attendance edits, or cross-batch access. A designation alone grants nothing. |
| Counselor | Future `COUNSELOR` role plus `BatchAssignment.assignmentType=COUNSELOR`; view student/contact and manage enrollment only in assigned batches. | No attendance, progress, assessment, or result access by default. There is no Counselor role today. |
| Manager | Existing `MANAGER` is employee-reporting scoped. Academic access only if separately assigned to batches; allow aggregate reports for those batches after approval. | `DIRECT_REPORTS` does not imply access to students or batches. |
| Operations Head | Optional aggregate academic reports at `ORG` after approval. | No student-level PII, attendance edits, assessments, or scores by virtue of leave/attendance authority. |
| Admin | No academic permission by default. | Do not add to the current exact six-permission Admin policy. Do not reuse the old `lms.manage` permission as a bypass. |

Sensitive-field rules: Trainer roster responses return only `studentCode`, `fullName`, enrollment status, and necessary learning data. Email/phone require `academic.students.contacts.view` and a justified workflow. Results/feedback require result permissions and assigned-batch scope. Search, exports, report filters, and nested includes must use the same server-computed scope.

Cross-batch denial is mandatory even when an actor has a valid academic action permission. Every read/write starts with `requireActor`, checks the exact action permission, then intersects the request filter with `ASSIGNED_BATCHES` (or Founder `ORG`). Never accept `employeeId`, assignment type, or scope from the body as authority. Assignment revocation takes effect on the next request. Department membership and generic employee reporting relations do not enter the academic predicate.

## 4. Business workflows and ownership

The existing repository confirms verified-session identity, role-derived permissions, explicit department grants, and audited transactional mutations. The approved Batch 2B ownership decisions are:

1. **Course and syllabus:** Founder/approved Education owner creates a draft course and ordered modules/topics, then activates it. A new version is required for changes after batches reference an active course. No live course editor or approval policy exists today.
2. **Batch:** Founder creates and activates a batch for an active course version and manages Trainer assignments. Batch activation requires an active course version; no minimum enrollment or Trainer assignment count is imposed.
3. **Student and enrollment:** Founder creates Student records and enrolls them into batches. The unique pair prevents duplicate enrollment. Student contacts remain restricted from Trainer responses.
4. **Trainer assignment:** Founder/approved Education owner assigns an active employee with the Trainer role; the assignment, not department, gives batch membership. Revocation is audited and prevents future access. Historical attendance/results remain attached to the old assignment context.
5. **Session and attendance:** Founder schedules across authorized batches; an assigned Trainer may schedule independently in assigned batches. Trainers record each roster mark once per session. Corrections are Founder-only, require a reason, preserve the initial status, and are audited atomically.
6. **Progress and assessment:** assigned Trainer updates topic progress and manages assessments for assigned batches. Results are recorded only for an enrolled student and in-range score. Policy for publishing results and edits after grading requires approval.
7. **Reports:** reports are read-only projections of scoped source rows. Trainer reports cannot aggregate outside active assignments. Operations Head reporting, export fields, retention, and whether reports may include student-level rows require approval.

## 5. API inventory

All routes use `requireActor` and the current `authzFailureResponse` conventions. Lists return `{ items, total, page, pageSize }`; detail/mutation responses return `{ item }`. Common errors: 401 unauthenticated, 403 missing permission, 404 out-of-scope/not found (do not reveal existence), 400 invalid shape/fields, 409 uniqueness or lifecycle conflict, 422 cross-batch/course business-rule violation, 503 authorization unavailable. Lists are paginated; filters may only narrow the actor-derived scope. Every mutation and its `AuditLog` event share one transaction.

| Route / methods | Capability and record scope | Request/response and validation | Audit |
|---|---|---|---|
| `/api/academic/courses` GET/POST; `/courses/[id]` GET/PATCH | `academic.courses.manage` for writes; scoped batch view for Trainer reads; Founder `ORG`. | POST `{ code, version, title, provider, programme, description? }`; validate unique version/code and lifecycle. PATCH allowlisted fields; freeze versions referenced by active batches. | Create, activate, archive, material edits. |
| `/api/academic/batches` GET/POST; `/batches/[id]` GET/PATCH | `academic.batches.view` / `academic.batches.manage`; `ORG` or assigned batches for read. Management is Founder/approved owner only. | POST `{ courseId, code, name, startsAt, endsAt }`; PATCH only allowlisted fields/status transitions. Verify active course version and date order. | Batch create/update/activate/complete/cancel. |
| `/api/academic/batches/[id]/assignments` GET/POST; `/assignments/[id]` DELETE (revoke) | `academic.assignments.manage`; Founder/approved assigner. Trainer sees assignment metadata only for their batch. | POST `{ employeeId, assignmentType }`; confirm active Employee/appropriate role, supported type, existing batch, no duplicate active assignment. DELETE is a reasoned revocation, not row deletion. | Assignment and revocation with actor, target, batch, reason. |
| `/api/academic/students` GET/POST; `/students/[id]` GET/PATCH | `academic.students.view`; scoped batch enrollment or Founder. Contacts also require `academic.students.contacts.view`. | POST `{ studentCode, fullName, email?, phone? }`; PATCH allowlisted PII/status fields, normalized email, size/format checks. Return only permitted fields. | Create/status/PII changes; omit contact values from audit details. |
| `/api/academic/batches/[id]/enrollments` GET/POST; `/enrollments/[id]` PATCH | `academic.batches.view` / `academic.enrollments.manage`; Founder/enrollment owner or assigned Counselor, scoped to batch. | POST `{ studentId }`; PATCH `{ status }`; verify batch lifecycle, uniqueness, allowed state transition, and no reassignment via arbitrary body IDs. | Enroll, withdraw, complete. |
| `/api/academic/courses/[courseId]/modules` and `/modules/[moduleId]/topics` GET/POST/PATCH | `academic.courses.manage` for writes; scoped batch view for Trainer reads. | Ordered syllabus fields; validate parent course/module, unique code, active version freeze. | Syllabus create/reorder/archive. |
| `/api/academic/batches/[id]/sessions` GET/POST; `/sessions/[id]` GET/PATCH | `academic.sessions.view` / `academic.sessions.manage`; assigned batches for Trainer reads; schedule writes by Founder/approved scheduler. | POST `{ topicId?, title, startsAt, endsAt, locationOrLink?, deliveryMode }`; enforce same course, dates, batch lifecycle, and state transitions. | Create/reschedule/cancel/complete. |
| `/api/academic/sessions/[id]/attendance` GET/PUT | `academic.attendance.view` / `academic.attendance.record`; assigned batch only for Trainer. | GET scoped roster+marks. PUT `{ marks: [{ enrollmentId, status, reason? }] }`; verify every enrollment is in this session's batch and prevent duplicate roster IDs. | Each mark and correction; preserve prior status. |
| `/api/academic/batches/[id]/progress` GET/PUT | `academic.progress.view` / `academic.progress.update`; assigned batch. | PUT `{ updates: [{ enrollmentId, topicId, status, progressPercent }] }`; validate same course/batch and percent 0–100. | Prior/new progress per enrollment/topic. |
| `/api/academic/batches/[id]/assessments` GET/POST; `/assessments/[id]` PATCH | `academic.assessments.view` / `academic.assessments.manage`; assigned batch for Trainer. | Definition fields `{ code, title, topicId?, dueAt, maxScore, status }`; validate same batch course, dates, status transitions, and published immutability rules. | Create/edit/publish/close. |
| `/api/academic/assessments/[id]/results` GET/POST; `/results/[id]` PATCH | `academic.results.view` / `academic.results.record`; assigned batch only. | POST `{ enrollmentId, score, feedback? }`; validate same batch and score range. One result per enrollment; edits after grading require policy. | Record/change score and status, excluding unnecessary PII. |
| `/api/academic/reports` GET; `/api/academic/dashboard/trainer` GET | `academic.reports.view`; Trainer batch assignment scope, Founder `ORG`; optional Manager assigned-batch or Operations Head aggregate grant only after approval. | Query filters `batchId?`, date range, page; server intersects with scope. Dashboard returns authorized counts and recent activity only. | Reads need no row audit by default; log exports or sensitive report access if approved. |

API route handlers should remain thin. Put validation, scoped Prisma predicates, transitions, and same-transaction audit writes in existing `src/lib/ops`-style services; do not create another backend framework.

## 6. Migration, RLS, audit, and testing strategy

No applied migration is modified. Proposed forward-only sequence:

1. **RBAC contract migration (after approval):** add `ASSIGNED_BATCHES`, `TRAINER` and approved academic permissions/assignments; preserve the Employee fingerprint and Admin's exact six permissions. Keep Employee self-service grants independent. Preflight the exact current counts/policies from the target, update scope validation and migration guards, and assert the complete expected role/permission matrix.
2. **Academic foundation:** add Course, Module, Topic, TrainingBatch, Student, BatchEnrollment, BatchAssignment with restrictive FKs, statuses, unique/partial indexes, audit entity allowlist, RLS enablement, Data API revokes, runtime grants/policies, and schema self-checks together.
3. **Training operations:** add TrainingSession and StudentAttendance with same-batch constraints and their grants/policies.
4. **Batch 3 data:** add CourseProgress, Assessment, AssessmentResult and constraints only after 2B API acceptance.

Each migration must be forward-only and independently guarded. Existing catalogue triggers require a reviewed transaction-local catalogue-change setting. The 20261213110000 Admin migration guards an exact five-permission baseline, and the later Admin department-management migration verifies an exact six-permission set; keep the target's approved baseline unchanged. Preserve the `EMPLOYEE` permission/scope fingerprint used by migration and deployment checks. Do not silently update expected hashes or permission counts to make a migration pass.

For every new table, follow the current migration convention: enable RLS; revoke `PUBLIC`, `anon`, and `authenticated`; grant only required table privileges to the restricted application role; create explicit policies per command; update H1 self-checks and test-role privilege matrices. The current app/table-owner deployment bypasses RLS, so the API's `requireActor` plus academic assignment predicate remains mandatory. Before relying on RLS as a runtime boundary, separately verify the actual runtime database role and deployment state. Any actor-aware policy/session context must be transaction-local and set from the verified actor, never a request parameter.

Required checks before deployment:

- Prisma schema validation and migration diff against a disposable database built from the reviewed migration history.
- PostgreSQL tests for unique enrollments/marks/results, same-batch foreign relationships, status constraints, append-only assignment/audit history, and RLS/runtime grants.
- Actor matrix tests for Founder, assigned Trainer, unassigned Trainer, revoked Trainer, assigned Counselor, Manager reporting-tree-only, Operations Head, Admin, department-only grant, and unauthenticated actor.
- API tests for query-scope narrowing, cross-batch IDs in every body/filter, PII field selection, duplicate enrollment/mark/result, lifecycle transitions, concurrency on first insert, audit atomicity, and 401/403/404/409/422 outcomes.
- Synthetic-only academic records in a disposable local database. No real student PII; test assignment and cross-batch denial with separate employees.
- Deployment preflight: confirm target database, applied migration history/checksums, owner and runtime roles, backup/restore point, RLS and grants. Do not infer production state from the local disposable DB.

Rollback is operational: disable academic routes/features, preserve the schema and student/audit history, then apply a corrective forward migration. Do not drop production academic tables or rewrite applied migrations as a rollback strategy.

## 7. Implementation batches

### Batch 2B — approved academic foundation and Trainer core

- Apply approved RBAC scope/role/permission migration and academic foundation/session-attendance migrations.
- Implement shared scoped services and APIs for courses/topics, batches, students, enrollments, staff assignments, sessions, and attendance.
- Replace Trainer “Unavailable” pages for My Batches, Students, Training Schedule, and Student Attendance with real scoped views/actions.
- Seed only synthetic courses, batches, students, enrollments, assignments, and sessions in local demo tooling; never hardcode operational dashboard counts.
- Add migration, API, RLS, RBAC, cross-batch, and audit tests.

### Batch 3 — learning outcomes

- Add CourseProgress, Assessment, and AssessmentResult models/APIs after the permission and correction/publishing decisions are approved.
- Implement Trainer course progress, assessments, results, and scoped Training Reports.
- Connect course completion, pending assessment, and attendance summaries to real APIs.

### Batch 4 — role reuse and acceptance

- Add Counselor/Manager/Operations Head workflows only from approved assignments and permissions, using the same Student/Batch records.
- Integrate Founder Education views through the same APIs; no parallel Founder-only student system.
- Run runtime role/RLS checks, cross-role and cross-batch regressions, desktop browser acceptance with authenticated test identities, and deployment verification.

## 8. Historical proposal decisions

The proposal below was written before Batch 2B implementation. Its architecture and authorization decisions are superseded by the approved implementation recorded in Section 9. The only unresolved operational policy is the calendar overlap and exact duplicate-session behavior described there.

1. Approve or revise the proposed entities and statuses, especially one assessment result per enrollment (no resits/attempt table) and freezing/versioning course syllabi once used by batches.
2. Approve a dedicated `TRAINER` RBAC role and `ASSIGNED_BATCHES` scope, rather than changing the protected `EMPLOYEE` role fingerprint. Confirm who may assign/revoke Trainer roles and batch assignments, and whether personal employee capabilities continue only through separately assigned permissions.
3. Approve who owns course/batch creation, student creation/enrollment, Trainer scheduling, assessment publication, score correction, and attendance correction. The proposal assigns course/batch/staff setup to Founder/approved Education owner and enrollment to a future approved Counselor.
4. Approve Trainer-visible student fields. The proposal exposes name/student code only; email/phone require a separate permission.
5. Approve whether Counselors and Managers receive batch assignments, whether Operations Head receives aggregate reports, and whether any student-level results are visible to them. They receive no academic access by default.
6. Approve the future runtime/RLS boundary: keep actor/record enforcement in `requireActor` services with existing restricted-role grants, and whether to introduce transaction-local actor-aware RLS before production use.
7. Confirm target environment and current applied migration history before implementation. Repository files and disposable local test results are not evidence of a Supabase deployment.

## Recommended Batch 2B boundary

Build one shared academic schema and one scoped service/API layer. Ship course/topic definitions, batches, students, enrollments, staff assignments, sessions, and attendance in 2B; do not include assessment results, progress reporting, FDP/STP changes, or role workflows whose ownership is unapproved. Trainer reads and writes are restricted to active assigned batches. Preserve Admin's six-permission set and the Employee fingerprint exactly.

## 9. Batch 2B implementation update

Approved decisions implemented: dedicated `TRAINER` role; `ASSIGNED_BATCHES` only for the six Trainer permissions; Founder organization-level setup; independent assigned-Trainer session scheduling; Trainer initial attendance; Founder-only corrections with mandatory reason; minimal Trainer student fields; independent employee capabilities; no Counselor/Manager/Operations Head academic grants. Admin remains exactly the six permissions in the current approved catalogue. No `EMPLOYEE` permissions were changed.

New migration sequence:

1. `20261221100000_academic_rbac_contract`
2. `20261221110000_academic_foundation`
3. `20261221120000_academic_sessions_attendance`

The local disposable PostgreSQL database applied and recorded all three after the existing 36 migration checksums matched their local sources. The live development project still has only its previous 36 migrations. No cloud writes were performed. On Supabase, optional Data API role revokes run for `anon`/`authenticated` when those roles exist; `PUBLIC` is always revoked.

Implemented Trainer routes: `/trainer/workspace/batches`, `/trainer/workspace/batches/[id]`, `/trainer/workspace/students`, `/trainer/workspace/schedule`, and `/trainer/workspace/student-attendance`. The dashboard calls `/api/academic/dashboard` and displays live scoped batch, student, session, and attendance totals. Progress and assessment values stay unavailable.

Founder setup lives at `/education/academic-setup` and uses the shared APIs. It creates/activates course versions, modules/topics, batches, students/enrollments, assigns/revokes verified Trainers, schedules/cancels sessions, and reviews/corrects attendance. Session rescheduling is supported by the authorized API. No academic tables are duplicated for Founder.

Shared APIs are under `/api/academic`: `dashboard`, `courses`, `courses/[id]`, `courses/[id]/modules`, `modules/[id]/topics`, `batches`, `batches/[id]`, `batches/[id]/students`, `batches/[id]/enrollments`, `batches/[id]/assignments`, `assignments`, `assignments/[id]`, `students`, `trainers`, `sessions`, `sessions/[id]`, `attendance`, and `attendance/[id]/correction`.

Remaining policy gap: the approved decisions did not define calendar overlap or exact duplicate-session behavior. The API validates date order, batch scope/lifecycle, course-topic ownership, allowed delivery modes, and safe HTTPS meeting URLs, but does not invent an overlap or duplicate-session rule. Repeated identical session submissions can therefore create separate sessions until that rule is approved. Attendance duplicate marks are rejected by the unique key and transaction.

The disposable local database currently contains zero synthetic Trainer identities, students, or training batches. Authenticated API/integration tests, assignment-revocation concurrency tests, and browser acceptance therefore remain pending a local Auth setup with two independently authorized Trainer test identities. No fixture faculty IDs were used as Employee IDs and no student records were seeded. Cloud deployment remains a separate prerequisite.

## 10. Batch 3 implementation update

Batch 3 source adds `CourseProgress`, `Assessment`, and `AssessmentResult` in migration `20261222100000_trainer_batch3_academic_outcomes`. The source checksum is `82c6167c4ffd51b28b149426f191cbb5d7fa253b47b95df9ec0ab69fa5259508`. The repository source history is 41 migrations. The user reports that the existing local `awfishub_trainer_batch3_validation_v2` database has all 41 successful migrations and that the local PostgreSQL integration runner passed twice. The last recorded hosted preflight found 40 successful migrations; no hosted migration is reported as applied. Hosted rollout remains blocked pending credential-remediation confirmation, a fresh read-only preflight and restore point, and explicit deployment approval.

The eight new outcome permissions are granted to Founder at `ORG` and added to the exact Trainer academic delegation catalogue at `ASSIGNED_BATCHES`, bringing Trainer's academic permissions from six to fourteen. Admin remains the exact existing six-permission set; the Employee fingerprint is unchanged. The migration creates RLS-enabled outcome tables with runtime `SELECT`, `INSERT`, and `UPDATE` grants only, and removes table ACLs for Data API roles. Existing API-side verified actor and active batch-assignment checks remain mandatory because the runtime RLS policy is table-role scoped rather than an actor predicate.

Progress calculations equally weight active topics, treating missing progress records as zero, and return no percentage when there are no active topics. Reports show individual and batch progress, module completion, date-filtered session attendance, separate attendance statuses, unmarked attendance, released-mark averages, and pending grading. No pass/fail threshold is defined. Dashboard progress uses the same per-student weighting and its recent activity is drawn from database rows.

Assessment lifecycle is `DRAFT → PUBLISHED → CLOSED → ARCHIVED`. Draft details are editable; Trainer grading is allowed while published and before release; release requires a mark for every currently enrolled learner. Trainer changes to released results are denied. Founder corrections require the verified Founder identity and reason, preserve release metadata, and record before/after score and feedback with an audit event in one serializable transaction. Founder progress corrections also require a reason. No `Role` rows are locked by the restricted runtime account.

Founder `/trainer/dashboard` retains the existing Trainer department UI and adds an organization-wide live academic snapshot from `/api/academic/dashboard`; legacy Trainer workforce estimates remain labeled as illustrative. The Founder academic setup keeps its Education shell and eight focused tabs.

Focused implementation tests and the extended PostgreSQL validation suite are present, but runtime execution was blocked: the local PostgreSQL server required a password, and no authorized local migration-owner credentials were available. TypeScript and Prisma schema validation were run separately; see `docs/qa/TRAINER-BATCH-3-IMPLEMENTATION.md` for current results and the guarded deployment procedure.
