# Trainer Batch 2B implementation report

Date: 2026-12-14 (Asia/Calcutta)

## Scope delivered

Batch 2B implements a shared academic schema and scoped Trainer operations. Cloud deployment was not performed.

### Database entities

- `Course`, `CourseModule`, `CourseTopic`
- `TrainingBatch`, `Student`, `BatchEnrollment`, `BatchAssignment`
- `TrainingSession`, `StudentAttendance`

`CourseProgress`, `Assessment`, and `AssessmentResult` remain out of scope. FDP & STP tables and APIs were not changed.

### Migrations

1. `20261221100000_academic_rbac_contract`
2. `20261221110000_academic_foundation`
3. `20261221120000_academic_sessions_attendance`

All three are forward-only. No migration that was already applied to the live development project was edited.

### Permissions and role scopes

Trainer has exactly six catalog permissions at `ASSIGNED_BATCHES`:

- `academic.batches.view`
- `academic.students.view`
- `academic.sessions.view`
- `academic.sessions.schedule`
- `academic.attendance.view`
- `academic.attendance.record`

Founder has organization-level permissions for course, batch, student, enrollment, assignment, session, and attendance management. Founder alone has `academic.attendance.correct`; course and student setup capabilities are separate from read permissions. No academic permissions are assigned to Admin, HR, Counselor, Manager, Operations Head, or Employee. Admin remains on its approved six-permission set. The protected Employee permission fingerprint is unchanged.

The generic employee-scope helpers fail closed for `ASSIGNED_BATCHES`. Academic access uses the verified actor, effective permission, active `TRAINER` role, active explicit batch assignment, and target batch. Session and attendance mutations lock the Trainer role and assignment rows while writing.

### Trainer and Founder routes

Trainer routes:

- `/trainer/workspace/batches` and `/trainer/workspace/batches/[id]`
- `/trainer/workspace/students`
- `/trainer/workspace/schedule`
- `/trainer/workspace/student-attendance`
- Existing Trainer dashboard at `/trainer/workspace`

Founder setup: `/education/academic-setup`, linked from the existing Education page. It uses shared academic APIs to manage course versions/curriculum, batches, students/enrollments, Trainer assignments, sessions, and attendance corrections.

### Shared API inventory

- `GET /api/academic/dashboard`
- `GET/POST /api/academic/courses`; `PATCH /api/academic/courses/[id]`
- `POST /api/academic/courses/[id]/modules`; `POST /api/academic/modules/[id]/topics`
- `GET/POST /api/academic/batches`; `GET/PATCH /api/academic/batches/[id]`
- `POST /api/academic/batches/[id]/students`
- `POST /api/academic/batches/[id]/enrollments`
- `GET/POST /api/academic/batches/[id]/assignments`; `GET /api/academic/assignments`; `DELETE /api/academic/assignments/[id]`
- `GET/POST /api/academic/students`; `GET /api/academic/trainers`
- `GET/POST /api/academic/sessions`; `PATCH /api/academic/sessions/[id]`
- `GET/POST /api/academic/attendance`; `PATCH /api/academic/attendance/[id]/correction`

All mutations derive actor IDs from the authenticated session and write `AuditLog` in the same transaction. Trainer responses select no student email or phone. Trainer attendance creates initial marks only; Founder corrections record prior/new status and mandatory reason. Missing marks remain unmarked.

## Security and integrity controls

- UUID primary keys, restrictive foreign keys, status checks, unique course version, batch code, student code, enrollment, active assignment, and session/enrollment attendance keys.
- Database guards preserve assignment history, validate verified active Trainer role holders on assignment, freeze course/curriculum changes while an active batch uses the course, verify session topic/course ownership, and enforce same-batch session/enrollment attendance.
- Academic tables have RLS enabled, explicit `awfishub_app` policy/grants, no `DELETE` grant, and `PUBLIC` revoked. The migrations conditionally revoke `anon` and `authenticated` if those roles exist.
- Existing `/api/me` identity and role-routing priority are preserved. Trainer designation or department membership does not authorize academic access. Trainer routing now requires the dedicated `TRAINER` role; no Employee permissions are copied.
- Student email and phone are omitted from Trainer list/detail/dashboard selectors. Contact access is not exposed by the Trainer APIs.

## Validation results

- `npx prisma validate`: passed.
- `npx prisma generate --no-engine`: passed, using the locally installed Prisma schema engine. The normal engine copy was blocked by a Windows `EPERM` file rename; no tracked generated files were changed.
- `npx tsc --noEmit`: passed.
- Focused ESLint over academic APIs, Trainer pages/components, Founder setup, authz, and routing: passed.
- A broader lint over the whole Trainer component directory also reports four unused declarations in untouched legacy `src/components/trainer/TrainerDashboard.tsx`; that mock-oriented file is outside the changed academic workspace and was left unchanged.
- Offline tests: 4 academic authorization/API contract tests, 34 authorization-core tests, and 5 Trainer workspace/routing tests passed (43 total). To avoid the sandbox's blocked Node test-worker spawn, the files were compiled to a temporary directory and run one process per file.
- Local PostgreSQL: verified `awfishub_migration_check` on localhost, login `awfishub_dev`, non-superuser. Its 36 preexisting migration checksums matched local sources. The three new migration SQL files applied transactionally with `psql`; read-only integrity/RLS/grant/role assertions passed. The local instance has no Supabase `anon` or `authenticated` roles, so those optional checks were skipped there.
- `npx prisma migrate deploy`: blocked because the Prisma schema engine could not spawn under the Windows sandbox (`EPERM`). Equivalent migration SQL was applied and verified directly with `psql` against the disposable local database.
- `git diff --check`: passed.
- `scripts/qa/preflight-trainer-academic.ps1`: passed; verifies the 39-directory source set and pinned SHA-256 checksums without a database connection.
- Authenticated browser verification: not performed.

## Deployment preflight and cloud status

Read-only preflight of the development Supabase project `dvhunjdjfvowkbtmmvsf` reported `ACTIVE_HEALTHY` and 36 successful migrations. The live `awfishub_runtime` role is a login, not a superuser, has no RLS bypass, and inherits `awfishub_app`. The live Admin catalogue contains the approved six permissions. No academic migration or data was written to Supabase.

Deployment prerequisites: a separately authorized cloud deployment window; current backup and restore point; verify all 36 applied migration checksums and the Admin/Employee fingerprints; use `awfishub_owner` only for migrations (never as the app runtime); after deployment verify the new `awfishub_runtime`/`awfishub_app` grants, Data API revokes, RLS, permission catalog, and all 39 migration records. `scripts/qa/preflight-trainer-academic.ps1` checks the local migration source/checksum set only and makes no database connection. Cloud deployment remains unimplemented and was not attempted.

## Remaining limitations and acceptance steps

- Calendar overlap and exact duplicate-session policy were not approved. Session create validates time order and authorization but does not reject overlaps or same-payload retries. Approve a duplicate/conflict policy before enforcing one.
- No synthetic Trainer test identities are present in the local test database (current count: zero). No Auth accounts, role assignments, students, or cloud fixtures were created. API integration tests that depend on authenticated Trainer/Founder identities, cross-batch read/write tests, role/assignment revocation races, and authenticated browser tests remain blocked until two local test identities can be authorized through the existing RBAC process.
- The local test database had no `anon`/`authenticated` roles, so actual Supabase Data API privilege behavior still needs post-deployment verification.
- Course progress, assessments, results, and academic reports remain explicitly unavailable for Batch 3.
- Founder session rescheduling is implemented in the API; the setup UI currently exposes scheduling and cancellation.

Manual authenticated browser acceptance after identities and cloud/local Auth are available:

1. Sign in as Trainer A and verify only assigned batches, students, schedule, and attendance appear in the isolated Trainer shell.
2. Attempt Trainer A reads/writes against Trainer B's batch; confirm not-found/denied behavior and no student contacts in responses.
3. Schedule a session as Trainer A; confirm the authenticated creator, audit event, Trainer dashboard refresh, and Founder visibility.
4. Mark attendance once; verify duplicate roster IDs and an overwrite are rejected and unmarked students remain unmarked.
5. Revoke Trainer A's batch assignment and separately revoke its TRAINER role; verify subsequent academic access is denied.
6. Correct a mark as Founder with a reason; verify prior/new status and actor are audited atomically.
7. Confirm Founder, Admin, HR, Employee, and Trainer route priorities and Education sidebar isolation.

## Batch 3 readiness

The shared student/batch/session/attendance schema, explicit Trainer role, scoped batch authorization helper, same-batch constraints, and Founder setup APIs are in place. Batch 3 can add progress/assessment tables and permissions without duplicating academic records. Keep new permissions role-specific and preserve Employee/Admin fingerprints. Resolve local authenticated test identity provisioning and the duplicate-session policy before claiming runtime acceptance.
