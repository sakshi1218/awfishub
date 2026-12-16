# Counselor Batch 2 Implementation

**Scope:** CNS-004 through CNS-008
**Local database baseline:** 43 successful migrations, including `20261223110000_counselor_actor_helper_execute` (operator-confirmed)
**Current state:** implementation and corrected forward migration prepared; first local migration attempt failed with zero steps and remains unresolved pending guarded recovery
**Hosted deployment/browser acceptance:** deferred until Batch 3; no hosted writes performed

## Implemented workflows

| CNS | Implementation |
|---|---|
| CNS-004 Sessions | Counselor session scheduling, editing/rescheduling, completion and reasoned cancellation; interaction method, notes, outcome, recommended course and next follow-up. The migration rejects overlap for the same Counselor under a transaction advisory lock. Session changes write append-only history. |
| CNS-005 Follow-ups | Due-date queue with today/upcoming/overdue/completed buckets; overdue is derived from pending status and due time. Counselors can create, reschedule, complete or cancel with a reason. Ownership follows the inquiry's current assignment. |
| CNS-006 Admissions | Counselor draft/edit/submit/resubmit/cancel and Founder review/approval/rejection. Review requires a distinct Founder reviewer and reason. Database checks constrain transitions, preserve decision evidence, audit changes and allow one active application per inquiry. |
| CNS-007 Enrollment | Approved applications convert transactionally using existing Course, TrainingBatch, Student and BatchEnrollment records. Conversion locks the application and normalized identity, refuses ambiguous/inactive identity matches and duplicate enrollment, and updates admission, inquiry and audit state atomically. Repeated conversion returns the completed result without another enrollment. |
| CNS-008 Founder oversight | Separate `/education/counselor-oversight` page and Founder-only API show organization-wide inquiries, sessions, follow-ups, admissions and Counselor assignments. Existing reasoned assignment/revocation workflow is reused. |

The Counselor operations workspace is available at `/counselor/workspace/sessions`, `/counselor/workspace/follow-ups` and `/counselor/workspace/admissions`. API handlers require same-origin requests for mutations, verified actor context and the corresponding OWN or ORG permission scope. Counselor list/detail queries use the current assignment; Founder oversight requires its explicit Founder permission. Revoked assignment therefore removes subsequent Counselor API scope.

## Migration 44 review and recovery

Source: `prisma/migrations/20261224100000_counselor_batch2_operations/migration.sql`.

- This is a new forward-only migration after the 43-migration baseline. It does not edit an applied migration.
- Creates five operation/history tables, constraints and indexes; enables RLS on each.
- Adds only Batch 2 permission catalog entries and RolePermission mappings: Counselor operations use OWN scope; Founder oversight/review/conversion use ORG scope. It does not create roles, memberships or employee assignments.
- Grants table access to the existing `awfishub_app` group; history tables allow SELECT/INSERT but not UPDATE/DELETE. It does not grant access to PUBLIC, `anon`, `authenticated` or `service_role`, and does not change database role attributes or memberships.
- Trigger and history functions use invoker execution, a fixed `pg_catalog,public,pg_temp` search path, and revoke PUBLIC EXECUTE. Migration self-checks validate RLS, function ACL/search_path/security mode, actor-helper EXECUTE and restricted table grants.
- Session overlap is serialized per Counselor. Admissions validate course/batch compatibility, prohibit self-review, require a reason for decisions/cancellation, and require the controlled Founder conversion context before setting `ADMITTED`.
- The conversion uses transaction advisory locks and existing unique constraints. No role privilege, RLS policy weakening, or forced-RLS change is included.

Migration source review found and corrected a misplaced admission course/batch check before the migration was ever applied. It is now in the admission trigger, not the follow-up trigger. Conversion decision evidence remains immutable; the independent reviewer check runs on the decision transition, so a different authorized Founder can perform the later conversion.

## Validation status

The first local attempt at migration 44 was reported with `finished_at=NULL`, `rolled_back_at=NULL`, and `applied_steps_count=0`; `CounselorFollowUp` and `AdmissionApplication` were absent and Batch 1 history tables remained. The source defect was three admission-only checks (`email`, `phone`, `studentName`) inside the `CounselorFollowUp` definition. They are now attached to `AdmissionApplication`. A source regression test enforces this placement. Review also confirmed migration ordering, transaction boundaries, invoker-only trigger helpers with fixed `search_path`, PUBLIC EXECUTE revokes, and the existing actor-helper grant/self-check.

The guarded runner now includes `-Batch2RecoverAndTest`. It verifies the exact 43 successful baseline checksums, the one zero-step unresolved migration 44 record, and absence of Batch 2 tables, functions, indexes, policies, triggers, permission-catalog entries, and conversion-guard changes. It creates and verifies a fresh pre-migration custom-format backup, runs the corrected SQL transactionally with `ROLLBACK`, verifies the untouched baseline again, runs `prisma migrate resolve --rolled-back` for migration 44 only, then deploys using `awfishub_dev`. It expects 44 successful migration checksums while permitting only the single historical rollback record, then runs the restricted-runtime suite twice. The read-only hosted development Prisma history query returned no Migration 44 row; no hosted write was performed.

The corrected migration and Batch 2 PostgreSQL suite have not yet been executed. No Batch 2 runtime integration success is claimed. Batch 1's separate, operator-confirmed two passing PostgreSQL runs remain the Batch 1 integration evidence; they were not rerun for this recovery.

Static checks completed:

- `npx prisma validate` — passed using the installed local Prisma 6.19.3 schema engine. Engine-backed Prisma Client generation had already succeeded for these models.
- `npx tsc --noEmit` — passed.
- Focused ESLint over Batch 2 services, conversion helper, components and tests — passed.
- Focused Counselor domain, migration-contract, workspace, Batch 1 migration-contract and API tests — 26 passed, 0 failed, 0 skipped. They were compiled to a temporary CommonJS tree and launched one file per Node process because this execution sandbox rejects Node/esbuild worker spawning with `EPERM`.
- `scripts/qa/test-validate-counselor-batch1-local.ps1` — passed, including Windows PowerShell parser, mode guards, native output parsing, backup/credential separation and Batch 2 runner checks.
- `npm run build` — passed; production compilation, type validation, static generation and route output completed.
- `git diff --check` — passed. The separate Batch 2 PostgreSQL test has not been run because the migration is unapplied and no new local migration authorization was given.

## Next local execution

After reviewing this migration and separately authorizing local application to `awfishub_trainer_batch3_validation_v2`, use the existing runner's migration mode:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\qa\validate-counselor-batch1-local.ps1 -Batch2RecoverAndTest
```

It requires secure entry of the existing `awfishub_dev`, `awfishub_t_app`, and backup-only `postgres` credentials. `-Batch2IntegrationOnly` is for retries after the corrected migration is successfully applied and verified; it never invokes Prisma migration deployment. No database mutation has been performed by this recovery preparation.
