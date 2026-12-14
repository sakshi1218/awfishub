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

The repository contains 41 migration sources. The known development cloud baseline remains at 40 applied migrations. This task did not connect to or write to Supabase. The local PostgreSQL service accepts TCP connections, but password authentication rejected the available passwordless connection; no authorized local migration-owner credential was available. Therefore the 41-migration local application, SQL constraints/triggers, grants, RLS, and database integration test remain unverified. Do not describe this migration as locally or cloud deployed.

## Validation performed

- Prisma schema validation with the repository-local Windows schema engine: passed.
- TypeScript `npx tsc --noEmit`: passed.
- Focused ESLint: passed with no warnings.
- Focused tests: academic outcomes 6/6, academic authorization 10/10, RBAC core 35/35, and workspace/sidebar boundaries 6/6.
- Production `npm run build`: passed on retry (Next production build and page generation completed).
- `git diff --check`: passed; Git emitted only line-ending normalization warnings for existing working-tree files.
- Offline source-only deployment branch and mutual-exclusion guard: passed.
- Direct `tsx`/worker execution is restricted in this sandbox (`spawn EPERM`); focused TypeScript tests were compiled to a temporary directory and run with Node test isolation disabled.
- PostgreSQL migration/integration execution was blocked by missing authorized local owner credentials. The extended integration suite is not counted as passed.
- No authenticated browser acceptance or hosted restricted-runtime verification was run.

## Safe local and development sequence

1. Use a fresh disposable local database and an authorized local migration owner. Keep the application/runtime login restricted. Apply all 41 source migrations using `npx prisma migrate deploy` with the owner URL in the process environment; do not use `migrate resolve` or hand-write `_prisma_migrations` rows.
2. Run the PostgreSQL suite with `AWFISHUB_TRAINER_PG_URL` pointing to a restricted local application login on that disposable database. The fixture validates the 41-row history and 12 academic tables; it does not provision hosted identities.
3. Only after the local migration and integration suite pass, review the development target and restore point. The guarded deployment command is `.\scripts\qa\deploy-trainer-batch3.ps1 -Deploy` from the repository root. It requires the exact project confirmation, restore-point confirmation, secure migration-owner prompt, secure backup-owner prompt, pre-deployment archive, history/checksum preflight, and post-deployment checks.
4. Read-only verification command: `.\scripts\qa\deploy-trainer-batch3.ps1 -VerifyOnly`. It requires its own confirmation and migration-owner credential. It never calls Prisma migration deployment or executes SQL writes.

Deployment readiness is **blocked pending actual local migration/integration validation**. Neither command above was run against Supabase in this task.

## Secure local migration-owner execution when credentials are available

Run from the repository root in PowerShell. The credential dialog masks the password; no password is written to the console or persisted. Use the authorized local migration-owner login (not `awfishub_dev`). The database creation guard refuses to reuse an existing database.

```powershell
$credential = Get-Credential -Message 'Authorized local PostgreSQL migration owner'
if ($credential.UserName -eq 'awfishub_dev') { throw 'The restricted application login cannot own migrations.' }
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($credential.Password)
try { $secret = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) } finally { if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) } }
$saved = @{}
foreach ($name in @('DATABASE_URL','DIRECT_URL','PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGSSLMODE','AWFISHUB_TRAINER_PG_URL','AWFISHUB_TRAINER_RUNTIME_URL')) { $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
try {
  $env:PGHOST = 'localhost'; $env:PGPORT = '5432'; $env:PGDATABASE = 'postgres'; $env:PGUSER = $credential.UserName; $env:PGPASSWORD = $secret; $env:PGSSLMODE = 'disable'
  $exists = & psql.exe -X -w -qAt -v ON_ERROR_STOP=1 -c "SELECT 1 FROM pg_database WHERE datname='awfishub_trainer_batch3_validation'"
  if ($LASTEXITCODE -ne 0) { throw 'Could not verify the local database list.' }
  if ($exists.Trim()) { throw 'awfishub_trainer_batch3_validation already exists; it was preserved.' }
  & createdb.exe --host=localhost --port=5432 --username=$credential.UserName --owner=$credential.UserName awfishub_trainer_batch3_validation
  if ($LASTEXITCODE -ne 0) { throw 'Could not create the fresh disposable validation database.' }
  $encodedUser = [Uri]::EscapeDataString($credential.UserName); $encodedSecret = [Uri]::EscapeDataString($secret)
  $localOwnerUrl = "postgresql://${encodedUser}:${encodedSecret}@localhost:5432/awfishub_trainer_batch3_validation?schema=public&sslmode=disable"
  $env:DATABASE_URL = $localOwnerUrl; $env:DIRECT_URL = $localOwnerUrl
  npx prisma migrate deploy
  if ($LASTEXITCODE -ne 0) { throw 'Prisma migration deployment did not complete.' }
  npx prisma migrate status
  if ($LASTEXITCODE -ne 0) { throw 'Prisma migration status verification failed.' }
  $env:AWFISHUB_TRAINER_PG_URL = $localOwnerUrl
  $runtimeLine = Get-Content -LiteralPath '.env' | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
  if (-not $runtimeLine) { throw 'The configured restricted runtime URL was not found in .env.' }
  $runtimeText = $runtimeLine.Substring($runtimeLine.IndexOf('=') + 1).Trim().Trim('"').Trim("'")
  $runtimeUri = [UriBuilder]$runtimeText; $runtimeUri.Path = '/awfishub_trainer_batch3_validation'; $runtimeUri.Query = 'schema=public&sslmode=disable'
  $env:AWFISHUB_TRAINER_RUNTIME_URL = $runtimeUri.Uri.AbsoluteUri
  node --import tsx --test --test-concurrency=1 src/lib/academic-training.pg.test.ts
  if ($LASTEXITCODE -ne 0) { throw 'Academic PostgreSQL integration tests failed.' }
} finally {
  foreach ($name in $saved.Keys) { [Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process') }
  $secret = $null; $credential = $null; $localOwnerUrl = $null; $runtimeText = $null; $runtimeUri = $null
}
```

This creates one new validation database and does not reset or alter any existing database. The local runtime URL is derived in memory from the existing `.env` entry and pointed at that database for runtime privilege reads. If the account lacks `CREATEDB`, stop and have the local PostgreSQL administrator create this specifically named empty database owned by the authorized migration owner; do not grant schema creation to `awfishub_dev`.
