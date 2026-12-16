# Counselor Batch 3 — CNS-009 and CNS-010 Readiness

**Scope:** CNS-009 Counselor analytics and CNS-010 final readiness
**Target environment:** Supabase development project `dvhunjdjfvowkbtmmvsf`
**Migration scope:** Existing migrations 42–44 only; no new migration was added
**Hosted writes:** None performed

## CNS-009 analytics

The Counselor dashboard and dedicated `/counselor/workspace/reports` page use the database-backed Counselor analytics endpoint. Metrics cover inquiries, counseling sessions, follow-ups, admission applications and inquiry-to-admission conversion. Recent activity combines the four operational record types. Date, course and status filters are shared by the dashboard, report and CSV export.

The endpoint uses verified actor context and each existing module's OWN/ORG grant. Counselor OWN scope is constrained by current inquiry assignment. Founder organization-wide access requires `counselor.oversight.view` and applies organization scope. CSV responses are private/no-store, formula-injection-safe, and limited to records in the authorized filtered scope. Personal Employee Work Reports remain a separate page.

## Focused PostgreSQL coverage

Added `src/lib/counselor-analytics.pg.test.ts`. It runs in one rollback-only transaction using the existing local synthetic fixture helper and eligible synthetic academic course/batch. It verifies exact metrics, Counselor A/B and unassigned-record isolation, Founder-wide metrics, date/course/status filters, CSV response headers/content, and rollback of test rows and audit records.

The existing local runner gained `-AnalyticsIntegrationOnly`. Before test execution it verifies the exact 44-migration history/checksums, Counselor schema and runtime contract; then it provisions the run-scoped Counselor/Founder/course/batch fixtures, executes this single focused test, and cleans up the fixture records. It does not apply migrations or repeat Batch 1/2 integration suites.

Operator-confirmed execution evidence: AnalyticsIntegrationOnly passed the PostgreSQL analytics scenario with one test, zero failures and zero skips. All 44 local migration checksums, schema, RLS and restricted-runtime checks passed, and synthetic fixture cleanup was verified. No migration was applied by this runner; all fixture writes were rolled back/cleaned up. This completes Counselor local validation.

Run the focused PostgreSQL scenario from an authorized local PowerShell console:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\qa\validate-counselor-batch1-local.ps1 -AnalyticsIntegrationOnly
```

The script prompts securely for the existing local migration owner and restricted runtime. It makes no migration changes and rolls back the analytics fixture transaction.

## Consolidated hosted deployment preparation

Added `scripts/qa/deploy-counselor-migrations-42-44.ps1`, pinned to the SHA-256 checksums below:

| Migration | SHA-256 |
| --- | --- |
| `20261223100000_counselor_batch1_inquiries` | `a8c46cc8f510bddfcd0f704a2a19a310d2b41b6ced0cb1088db72b76440b466b` |
| `20261223110000_counselor_actor_helper_execute` | `6cecea0644c540a96bcdc2171af9dddd52ed5363fdc68677b532ae8e26aa6c3e` |
| `20261224100000_counselor_batch2_operations` | `fbb505dbbe135b6d154d063f5d4e2bae2bfae87f3019d8456d5db456114fb066` |

The runner is fixed to development project `dvhunjdjfvowkbtmmvsf` and uses the existing project-scoped migration identity and a separate backup-only identity through secure prompts. Deploy mode requires an explicit project token and restore-point confirmation. It verifies the exact pre-migration history/checksums and target identity, transactionally dry-runs all three sources in order and rolls them back, rechecks the baseline, creates a restricted-ACL custom-format backup and validates its archive, applies the pending migrations, then verifies 44 checksums, all nine Counselor tables/RLS, the actor-helper EXECUTE ACL and the 15 Counselor permissions. Read-only post-deployment verification is a separate mode.

The runner's source-only mode was rerun and passed all three pinned hashes without opening a cloud connection. Hosted preflight, backup and migration deploy were not run; the project's hosted history still needs confirmation through the read-only preflight. No hosted write or role assignment was authorized or performed.

## Hosted runtime reconciliation procedure

The hosted runtime is `awfishub_runtime`, a restricted login inheriting the existing non-login `awfishub_app` group. Local integration uses `awfishub_t_app`. Keep migration sources 42–44 immutable: the runner checks their pinned source hashes and renders only the three runtime-role literals in Migration 43 and four in Migration 44 as `awfishub_runtime`. All grants, RLS policies, schema changes, actor checks and migration source checksums remain unchanged.

Before deployment, use `-PrepareReconciliation` to print the exact line diff and manifest hashes without connecting to Supabase. `-Deploy` requires project-specific authorization, a verified restore point, secure owner and backup credentials, a rollback-only transaction validation, and a verified backup with a restricted local ACL. The same rendered SQL is committed as one transaction as `awfishub_owner`. The runner checks the full Counselor catalog and security state plus a before/after fingerprint of Admin, Employee, HR and Trainer permission contracts before it calls Prisma `migrate resolve --applied` for each original migration name. It never edits `_prisma_migrations` directly.

If the process stops after SQL commit, use `-ResumeReconciliation -ManifestPath <manifest.json>`. Resume verifies the manifest digest, immutable source and rendered checksums, backup checksum, exact committed schema/security state, hosted runtime contract, and any partial migration registration. It registers only still-missing migration rows; it refuses to replay SQL. If the schema is absent or partial, resume stops for operator investigation. After completion, `-VerifyOnly -ManifestPath <manifest.json>` rechecks 44 original migration checksums, exactly the two approved rollback records, zero unresolved rows, schema objects, grants, RLS, function restrictions and preserved workspace permission fingerprints.

For a fresh hosted environment, first verify the target's actual restricted runtime login and membership in `awfishub_app`; do not assume the local test role name or create a substitute role. The current runner is intentionally pinned to development project `dvhunjdjfvowkbtmmvsf` and `awfishub_runtime`; another environment needs its own reviewed target binding and runtime verification before using this procedure.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\qa\deploy-counselor-migrations-42-44.ps1 -PrepareReconciliation
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\qa\deploy-counselor-migrations-42-44.ps1 -PreflightOnly
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\qa\deploy-counselor-migrations-42-44.ps1 -Deploy
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\qa\deploy-counselor-migrations-42-44.ps1 -ResumeReconciliation -ManifestPath <manifest.json>
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\qa\deploy-counselor-migrations-42-44.ps1 -VerifyOnly -ManifestPath <manifest.json>
```

Commands, for a separately authorized operator:

```powershell
# Source-only checks; no cloud connection
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\qa\deploy-counselor-migrations-42-44.ps1

# Read-only preflight of the development target's expected 41-migration baseline
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\qa\deploy-counselor-migrations-42-44.ps1 -PreflightOnly

# Explicitly authorized hosted deploy; prompts for confirmation, restore point and secure credentials
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\qa\deploy-counselor-migrations-42-44.ps1 -Deploy

# Read-only verification after deployment
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\qa\deploy-counselor-migrations-42-44.ps1 -VerifyOnly
```

## CNS-010 validation evidence

- Focused local runner contract/static tests passed, including assertions for analytics fixture isolation and no-migration execution.
- Windows PowerShell parser checks passed for the local Counselor runner, its static test harness and the hosted deployment runner.
- Hosted runner source-only validation passed for all pinned checksums; no cloud connection was opened.
- `npm run build` passed once: Next compiled, type-checked, generated 140 static pages and emitted `/api/counselor/analytics` and the Counselor reports route.
- Focused PostgreSQL analytics test: operator-confirmed PASS, one test, zero failures, zero skips; local migration checksums, schema, RLS, restricted-runtime checks and synthetic cleanup passed.
- Hosted deployment completed and final verification passed on Supabase development project `dvhunjdjfvowkbtmmvsf`: 44 successful migrations, zero unresolved, and exactly two approved historical rollbacks. Counselor schema, runtime grants, RLS, PUBLIC execution restrictions and existing workspace permission fingerprints were verified. No further migration deployment is required.
- Two synthetic Counselor accounts (`counselordemo@awfishub.test`, `counselordemo2@awfishub.test`) remain to be onboarded through the normal HR employee creation, Founder identity verification, Supabase Auth linking and RBAC assignment flow. No authentication bypass or role shortcut is permitted.
