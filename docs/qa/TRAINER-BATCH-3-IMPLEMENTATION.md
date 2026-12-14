# Trainer Batch 3 implementation and validation

## Implementation

Batch 3 adds course progress, assessments, assessment results, release and reasoned Founder correction workflows to the shared academic records. Trainer APIs intersect requested batch filters with active assignment scope. Founder correction APIs require the verified Founder identity and the corresponding organization-scoped academic capability, require a reason, and write before/after audit details in the same serializable transaction. The normal Trainer grading route rejects every released result.

The Trainer assessment page supports draft detail edits, publishing, student marks and feedback, updates before release, lifecycle transitions, pending grading, release confirmation, and read-only released results. The Founder Academic Setup page is divided into Courses & Curriculum, Training Batches, Students & Enrollment, Trainer Assignments, Training Sessions, Attendance, Progress & Assessments, and Training Reports. The Founder correction route retains `releasedAt` and `releasedById`; the correction audit event retains the prior and corrected score/feedback.

Reports include student and batch progress, per-module progress, filtered session totals, separate attendance statuses and unmarked attendance, released-only assessment averages, and pending grading. Missing topic records contribute zero; no active topics produce no progress percentage. No pass/fail boundary is inferred. Authorized CSV exports follow the same batch and date filters and omit student contact fields.

The Trainer dashboard uses database-backed assigned-batch counts, per-student weighted progress, grading still owed across active assessments, and recent sessions/progress/results/assessment activity. It refreshes when the dashboard route mounts; ordinary page navigation remounts it. No operational fixture values are used. Founder `/trainer/dashboard` now places an organization-wide live academic snapshot above the preserved Trainer department overview; existing illustrative Trainer workforce data remains explicitly identified as demo content.

## Permissions

| Role | Academic outcome permissions | Scope |
|---|---|---|
| TRAINER | `academic.progress.view`, `academic.progress.update`, `academic.assessments.view`, `academic.assessments.manage`, `academic.results.view`, `academic.results.grade`, `academic.results.release`, `academic.reports.view`; plus the existing six Trainer academic capabilities | `ASSIGNED_BATCHES` |
| FOUNDER | The eight outcome permissions above; plus the existing Founder academic setup/oversight catalogue (20 academic permissions total) | `ORG` |
| ADMIN | Existing exact six Admin permissions | Unchanged |
| EMPLOYEE | Existing protected permission fingerprint `807b01e349bf55c837d1c3e51f4f8428ad49437c6eeaa6fd6b53bee89926bd67` | Unchanged |

No Employee or Admin grants are added by the Batch 3 migration. Founder result correction is not a Trainer grading fallback.

## Migration status

Forward-only source migration: `20261222100000_trainer_batch3_academic_outcomes`.

Final source checksum (SHA-256): `82c6167c4ffd51b28b149426f191cbb5d7fa253b47b95df9ec0ab69fa5259508`.

The repository contains 41 migration sources. Migration 41 SHA-256 is `82c6167c4ffd51b28b149426f191cbb5d7fa253b47b95df9ec0ab69fa5259508`. A read-only Supabase preflight on 2026-12-14 confirmed project `dvhunjdjfvowkbtmmvsf`, 40 successful migration records, zero unresolved records, and two historical rolled-back attempts (one each for `20261212110000_assets` and `20261212130000_media`). A subsequent read-only project check reconfirmed all 40 successful migration checksums against local sources, the development marker, six-permission Trainer baseline, and absence of Batch 3 outcome tables. It confirmed `awfishub_runtime` is a LOGIN role with no elevated attributes and that the connected `postgres` role has CREATEROLE plus ADMIN OPTION for it. This check ran through the Supabase connector as `postgres`; the guarded script's separate `awfishub_owner` identity check was not run. No cloud writes were made.

Local Batch 3 validation is complete against the existing `awfishub_trainer_batch3_validation_v2` database. Its owner is `awfishub_dev`; its restricted runtime login is `awfishub_t_app`. Preserve this database and do not rerun provisioning or migration deployment. `postgres` is reserved for database administration and must not run Prisma migrations.

## Validation performed

- Prisma schema validation with the repository-local Windows schema engine: passed.
- TypeScript `npx tsc --noEmit`: passed.
- Focused ESLint: passed with no warnings.
- Focused tests: academic outcomes 6/6, academic authorization 10/10, RBAC core 35/35, and workspace/sidebar boundaries 6/6.
- Production `npm run build`: passed on retry (Next production build and page generation completed).
- `git diff --check`: passed; Git emitted only line-ending normalization warnings for existing working-tree files.
- Offline source-only deployment branch and mutual-exclusion guard: passed.
- Direct `tsx`/worker execution is restricted in this sandbox (`spawn EPERM`); focused TypeScript tests were compiled to a temporary directory and run with Node test isolation disabled.
- The user confirmed that the integration-only runner passed twice against `awfishub_trainer_batch3_validation_v2`, with no failures or skips. All 41 migration names and checksums matched; there were zero unresolved or rolled-back migrations. Restricted-runtime authentication and authorization checks passed.
- Both runs included the database-backed released-result API rejection scenario: an attempted edit returned HTTP 409, and the released result row and audit rows were unchanged. This is the final reported integration evidence; this documentation update does not repeat database connections or integration testing.
- No authenticated browser acceptance or hosted restricted-runtime verification was run.

## Safe local and development sequence

1. Preserve the existing `awfishub_trainer_batch3_validation_v2` database. Do not recreate it, reset it, or redeploy migrations.
2. After the owner authorizes and completes credential remediation, run only ` .\scripts\qa\test-trainer-batch3-existing-local.ps1`. It prompts for `awfishub_dev` and `awfishub_t_app`, verifies the 41 migration records and security contract, then runs the integration suite twice.
3. Before any hosted deployment, run the guarded development preflight, confirm a verified restore point, and obtain explicit deployment approval. The guarded deployment procedure requires exact project and restore-point confirmations, secure migration-owner and backup-owner prompts, a pre-deployment archive, history/checksum validation, and post-deployment checks.
4. The read-only verification mode is ` .\scripts\qa\deploy-trainer-batch3.ps1 -VerifyOnly`; it requires its own confirmation and migration-owner credential and performs no migration or SQL write.

## Local validation state

The user confirmed that two actual PostgreSQL integration runs passed against the existing local database, with no failures or skips. All 41 migration names and checksums matched, with zero unresolved or rolled-back migrations. Restricted-runtime authentication and authorization passed. The database-backed released-result API test returned HTTP 409 and verified that both the result and audit state remained unchanged after rejection. This task has not repeated database connections or integration testing.

Hosted deployment remains blocked pending credential rotation, execution of the guarded preflight as `awfishub_owner`, restore-point/archive verification, and explicit deployment approval. The current read-only connector check found the expected 40-successful-migration baseline but did not run as the guarded migration-owner identity.
## Batch 3 deployment sequence and acceptance

The deployment script now counts only successful migration records (`finished_at IS NOT NULL AND rolled_back_at IS NULL`) and separately rejects unresolved records (`finished_at IS NULL AND rolled_back_at IS NULL`). This handles the two historical rollback rows observed in the verified baseline without erasing or treating them as applied. It still requires exactly 40 successful source migrations before deployment and 41 after deployment, and compares checksums for successful rows against the local source files.

After local migration and restricted-runtime integration tests pass, run ` .\scripts\qa\deploy-trainer-batch3.ps1 -Deploy` from the repository root. It requires exact project and restore-point confirmation, masked migration-owner and backup-owner credentials, and the verified migration-40 backup checks. Apply the additive migration before deploying application code that requires Batch 3 permissions: the Trainer academic catalogue grows from six to fourteen permissions. Deploying the application first would leave it requesting capabilities absent from the old catalogue. The additive database migration is compatible with the currently deployed six-permission application during a migration-first rollout. Do not run deployment until local validation passes.

After authorized deployment, run ` .\scripts\qa\deploy-trainer-batch3.ps1 -VerifyOnly`. It requires its own confirmation and masked migration-owner credential, and performs no migration command or SQL write.

### Authenticated acceptance checklist

Use the existing Trainer Demo account and existing academic records. Do not create replacement fixtures for this acceptance pass.

- Trainer signs in to `/trainer/workspace`; authenticated identity, department and designation are correct. Founder Education navigation is absent from the Trainer shell.
- Dashboard metrics for assigned batches, students, sessions, attendance, course progress, pending assessments/tasks, work reports and notifications reflect authorized records or explicit unavailable/empty states.
- Course Progress loads only assigned-batch students/topics. Updates persist; cross-batch and cross-course reads/writes are denied; aggregate progress matches documented missing-topic behavior.
- Assessments support draft create/edit, publish, eligible-student grading, max-mark validation, complete-roster release, and read-only Trainer results after release.
- Founder Academic Setup's eight tabs retain the Founder Education shell. Authorized organization-wide oversight works; progress and released-result corrections require reasons and preserve before/after audit records.
- Training Reports filters cannot broaden Trainer assignment scope. Session, attendance, progress, grading and released-result calculations reconcile. CSV honors filters, excludes contact details, and neutralizes spreadsheet formulas.
- Existing schedule, overlap prevention, attendance recording/correction and session-integrity behavior remain functional.
- Trainer cannot read/write unassigned batches. Founder `/trainer/dashboard` retains its Founder shell and Trainer department overview; `/trainer/workspace` remains independent.

## Corrected preflight and deployment script

Run the new read-only development preflight with ` .\scripts\qa\deploy-trainer-batch3.ps1 -PreflightOnly`. It uses the approved Session Pooler on 5432, prompts for the migration-owner credential, verifies `current_user=awfishub_owner` separately from the pooler login, database/port, `DeploymentEnvironment` project marker, `development` environment and `public` CREATE privilege, then checks successful migration names/checksums, unresolved and rolled-back rows, absent outcome tables, and the exact six-permission Trainer baseline. The four modes are exclusive: no switches is source-only, otherwise choose exactly one of `-PreflightOnly`, `-Deploy`, or `-VerifyOnly`.

Batch 3 SQL creates three outcome tables, three `awfishub_app_all` policies, three outcome integrity triggers, eight constraints (including two unique constraints and their unique indexes), and five non-unique indexes. Existing academic SQL creates nine more `awfishub_app_all` policies and grants restricted runtime SELECT/INSERT/UPDATE access on the seven foundation tables plus two session/attendance tables. Post-deploy checks therefore expect twelve academic tables, twelve runtime grant/policy rows, three Batch 3-only policies/triggers, eight constraints, two unique indexes and five non-unique indexes. The archive is written outside the repository under `%LOCALAPPDATA%\AWfisHub\trainer-batch3-backups`; `PGSSLMODE=require` is passed to libpq through the environment, since `pg_dump` does not accept a `--sslmode` option. Prisma uses the locally installed Windows schema engine, and all touched process environment variables are restored in `finally`.

Run the single guarded local procedure with ` .\scripts\qa\validate-trainer-batch3-local.ps1`. It defaults to masked prompts for `awfishub_dev` (migration owner) and `awfishub_t_app` (restricted runtime), validates their actual attributes and membership options, and uses the owner for initial inspection and database creation. Only after migrations are applied does the test suite connect as `awfishub_t_app` to `awfishub_trainer_batch3_validation_v2`; it never tests that login against `postgres`. The runner preserves the failed `awfishub_trainer_batch3_validation` database and refuses to reuse an existing `_v2` database. It does not read `.env`/`.env.local`, alter role memberships, reset credentials, or delete databases. Runtime login expires on 2027-01-05. `postgres` must not run migrations.

Credential handling note: earlier inspection output exposed connection URLs from ignored local environment files. No values are reproduced here. Rotation has not been confirmed. The integration runner does not read environment files or rotate credentials; use the separately reviewed, owner-authorized remediation procedure before its next run.
