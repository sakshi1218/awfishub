# Counselor Development Tracker

**Batch:** CNS-001 through CNS-010
**Repository baseline:** `40739a8ca67e293ec329affda5fccf3ccf1a6357` on `backend_k`
**Environment:** development; Supabase project reference `dvhunjdjfvowkbtmmvsf` was inspected read-only
**Status:** CNS-001 through CNS-010 local validation complete. The operator confirms the focused analytics PostgreSQL integration passed with one test, zero failures and zero skips; all 44 local migration checksums, schema, RLS and restricted-runtime checks passed; synthetic fixture cleanup was verified. Hosted preflight/deployment and manual desktop acceptance remain outstanding.

## Milestone status

| Milestone | Status | Evidence / remaining work |
|---|---|---|
| CNS-001 Counselor shell and RBAC | Locally verified | Independent `/counselor/workspace` shell and route gate; local migration history and restricted-runtime checks passed. No new employee role assignment is made. Hosted deployment and browser acceptance remain untested. |
| CNS-002 Inquiry management | Locally verified | Inquiry create, duplicate handling, assignment, visibility, and transactional audit passed in both operator-confirmed restricted-runtime PostgreSQL integration runs. |
| CNS-003 Pipeline | Locally verified | Valid/invalid transitions, role scoping, history and cleanup passed in both operator-confirmed restricted-runtime PostgreSQL integration runs. `ADMITTED` is now reserved for the controlled Batch 2 conversion workflow. |
| Counselor database migrations 42–44 | Applied locally and verified | Operator confirms the analytics-only runner verified all 44 migration checksums locally. No hosted schema change was made. |
| Batch 1 PostgreSQL integration | Passed twice | Operator confirmed runs 1 and 2 passed with zero failures and zero skips; synthetic fixture retirement and cleanup passed. No browser acceptance is claimed. |
| CNS-004 Counseling sessions | Locally verified | Scheduling, overlap prevention, completion/cancellation, recommended course and follow-up, append-only history, workspace and Founder oversight. |
| CNS-005 Follow-ups | Locally verified | Due-date buckets, create/reschedule/complete/cancel workflows, reasoned cancellation and audit history. Current assignment controls visibility. |
| CNS-006 Admissions | Locally verified | Draft/edit/submit/resubmit/cancel, Founder review, independent reviewer, reasoned decisions and transactional history. |
| CNS-007 Academic enrollment | Locally verified | Founder conversion reuses Course, TrainingBatch, Student and BatchEnrollment; ambiguous, inactive and duplicate cases are rejected; conversion is atomic and idempotent. |
| CNS-008 Founder oversight | Locally verified | Founder oversight API/page provides organization-level inquiry, session, follow-up, admission and Counselor assignment views. |
| CNS-009 Counselor analytics | Hosted verified | Database-backed dashboard and dedicated Reports & Analytics page include inquiries, sessions, follow-ups, admissions, conversion, recent activity, filters and CSV. Assignment scopes and Founder organization authorization are enforced. Hosted migrations 42–44 are registered and verified. |
| CNS-010 final readiness | Local validation complete | Operator-confirmed focused PostgreSQL analytics integration passed (1 test, 0 failures, 0 skips); all 44 local migration checksums, schema, RLS and restricted-runtime checks passed; synthetic fixture cleanup verified. Hosted source-only check passed for pinned migrations 42–44. Hosted preflight/deployment and manual desktop acceptance remain outstanding. |
| Development/browser acceptance | Deferred | Hosted deployment and full manual browser acceptance are deferred until Batch 3. |

## Validation evidence

Completed locally:

- `npx prisma validate` — passed; schema is valid.
- `npx tsc --noEmit` — passed.
- Focused ESLint over Counselor implementation/tests and dashboard mapping — passed.
- Focused Node tests — 37 passed, 0 failed, 1 skipped (the opt-in PostgreSQL test; no URL was configured).
- `npm run build` — passed; optimized production build and Next type check completed, and Counselor routes were included.
- `git diff --check` — passed for tracked changes. New Counselor files were also checked for trailing whitespace.

The first Migration 44 attempt was historically reported as a zero-step failure and the corrected migration recovery path was prepared. The operator confirms all 44 local migrations are applied and that the guarded analytics-only runner passed its migration checksum/history, schema, RLS, restricted-runtime and PostgreSQL analytics checks. The synthetic fixture cleanup was verified. No hosted write has been made. The hosted development target still requires its read-only preflight to confirm the expected baseline before any separately authorized deploy.

The local guarded runner is `scripts/qa/validate-counselor-batch1-local.ps1`. Earlier operator-confirmed evidence closes Batch 1: all 43 migration checksums matched; zero migrations were unresolved or rolled back; schema, indexes, permissions and RLS passed; restricted-runtime authentication/privileges passed; two PostgreSQL integration runs passed; and synthetic fixture cleanup passed. The migration set includes corrective migration `20261223110000_counselor_actor_helper_execute`. These results do not establish hosted deployment or browser acceptance.

## Changed files

The implementation, migration, tests, and documentation file list is recorded in `docs/qa/COUNSELOR-BATCH-1-IMPLEMENTATION.md`. Pre-existing HR, planning, and QA artifacts are outside this batch and must remain unstaged.

## Manual acceptance checklist

- [ ] A verified Counselor identity is assigned the effective `COUNSELOR` role after migration review.
- [ ] Counselor login opens the independent workspace; unrelated and unauthenticated users cannot open it.
- [ ] A Counselor can create, update, search, filter, and page through authorized inquiries.
- [ ] Possible duplicate records require explicit confirmation and are never merged automatically.
- [ ] Counselor A cannot view, edit, transition, or archive Counselor B's inquiry.
- [ ] Founder can see organization-wide inquiries and assign only active, verified Counselors; assignment reason and history are recorded.
- [ ] Valid transitions succeed; invalid transitions, direct `ADMITTED`, and Counselor reopen attempts fail.
- [ ] Close, not-interested, reopen, archive, and assignment operations enforce required reasons.
- [ ] Status, assignment, and activity audit events persist atomically with the corresponding mutation.
- [ ] Employee self-service pages work with the Counselor's effective own-scope permissions.
- [ ] Batch 2 modules remain clearly labeled as future work.

## CNS-010 validation and deployment

- `npm run build` — passed in this CNS-010 run; Next compiled, checked types, generated all 140 static pages and emitted the Counselor analytics API route.
- `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\qa\test-validate-counselor-batch1-local.ps1` — passed, including the new analytics-only mode contract.
- Windows PowerShell parser checks for the local and hosted runner files — passed.
- `scripts/qa/deploy-counselor-migrations-42-44.ps1` source-only mode — passed pinned SHA-256 checks for migrations 42, 43 and 44 without opening a cloud connection.
- `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\qa\validate-counselor-batch1-local.ps1 -AnalyticsIntegrationOnly` — operator-confirmed PASS: one PostgreSQL analytics test, zero failures and zero skips; 44 migration checksums, schema, RLS, restricted-runtime checks and synthetic cleanup verified.
- `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\qa\deploy-counselor-migrations-42-44.ps1` — PASS in source-only mode; pinned migration checksums match for development project `dvhunjdjfvowkbtmmvsf`; no cloud connection opened.
- Hosted migration reconciliation completed on development project `dvhunjdjfvowkbtmmvsf`: 44 successful migrations, zero unresolved, and exactly two approved historical rollbacks. Final schema/security verification passed. Demo account onboarding and manual desktop acceptance remain pending Founder/HR workflow actions; the two requested Auth accounts have not been created.

The hosted runner is pinned to Supabase development project `dvhunjdjfvowkbtmmvsf`; its write mode requires explicit project-specific confirmation and a verified restore-point confirmation. No hosted write, role assignment, migration, database reset, credential change, commit, or push was performed in this CNS-010 run.
