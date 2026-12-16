# AWfisHub Sales Batch 3 Implementation

**Scope:** SAL-008 through SAL-010. All three Sales batches are locally PostgreSQL-validated. Hosted migration history remains at 44; Migrations 45–47 are pending hosted deployment.

## Implemented

### SAL-008 — Targets and performance

- Added `SalesCommercialTarget` for monthly closed-value targets keyed by employee, period year/month, pillar and currency. Amounts use `numeric(19,4)` / Prisma `Decimal`.
- Existing `SalesTarget` visit, FDP, agreement and legacy revenue fields were not redefined or backfilled.
- Sales Director and Founder can create/update targets for active Sales role holders. Employees read their own targets. Writes are audited.
- Attainment is calculated from current won `SalesLead` opportunities and their latest closure episode, in the India calendar month and the target's exact pillar/currency. Zero targets report attainment as unavailable rather than divide by zero. Target coverage is monthly only; quarterly and annual target models or rollups are not implemented.
- Attribution follows the opportunity's current assigned Sales employee. This preserves exact current assignment scope; historical transfer attribution is not inferred from audit text.
- Added `/sales/targets` and `/api/sales/targets`.

### SAL-009 — Analytics and Founder oversight

- Added `/sales/analytics` and `/api/sales/analytics`; every read is authenticated and server-scoped. Sales Employees are restricted to assigned opportunities; Sales Director and Founder receive organization-wide oversight.
- Reports include current pipeline stage counts, estimates with known currency, the latest sent quotation version, current closed deal values, target attainment and legacy missing-pillar/currency counts.
- Amounts are grouped by currency and never added across currencies. Invoiced revenue and collected payments remain explicitly unconnected and Finance-owned.
- Reports support period, owner, pillar, source and stage filters. Clicking an opportunity links to the pipeline view.

### SAL-010 — Acceptance preparation

- Added an organization-scoped `/sales/acceptance` page and `/api/sales/acceptance` readiness report for invalid stages, converted leads without closure records, missing legacy pillar/currency, College links, account duplicate review and CollegeContact bridges.
- The report keeps ambiguous legacy records visible for review; it does not silently repair or merge data.
- Batch 3 PostgreSQL coverage asserts committed target read-after-write, exact Decimal attainment, employee assignment isolation, Sales Director/Founder organization access and exact fixture cleanup.

## Migration 47

Source: `prisma/migrations/20261227100000_sales_batch3_targets_analytics/migration.sql`.

- Additive table, foreign keys, period/pillar/currency/amount checks and unique employee-period-pillar-currency scope.
- Enables RLS, revokes public and optional hosted built-in-role grants, and grants only the shared `awfishub_app` database role used by the application. It contains no local restricted-runtime login names.
- No legacy target or lead values are converted. The application derives attainment from existing deal closure records.
- No previous migration source was edited. The runner verifies repository checksums and supports exact 46-migration apply or 47-migration test-only resume.

## Changed files

- Schema and migration: `prisma/schema.prisma`, `prisma/migrations/20261227100000_sales_batch3_targets_analytics/migration.sql`.
- Service and tests: `src/lib/ops/sales-batch3.ts`, `src/lib/ops/sales-batch3.test.ts`, `src/lib/ops/sales-batch3.pg.test.ts`, and the audit entity type in `src/lib/ops/core.ts`.
- API: `src/app/api/sales/targets/route.ts`, `src/app/api/sales/analytics/route.ts`, `src/app/api/sales/acceptance/route.ts`.
- UI/navigation: `src/components/sales/SalesBatch3Workspace.tsx`, `src/components/sales/SalesWorkspaceLayout.tsx`, `src/lib/sales-workspace.ts`, and the three Sales pages under `src/app/sales/`.
- Shared validation and hosted deployment: `scripts/qa/test-sales-batch1-existing-local.ps1` adds `-Batch3`; `src/lib/pg-test-harness.ts` recognizes baseline 47 while retaining the permitted historical rollback rule; `scripts/qa/deploy-sales-migrations-45-47.ps1` reuses the Counselor migration, credentials, backup and manifest infrastructure; `scripts/qa/test-deploy-sales-migrations-45-47.ps1` covers its PowerShell and history regression paths.
- Tracking: `docs/qa/SALES-DEVELOPMENT-TRACKER.md` and this implementation record.

## Validation results

- Prisma schema validation: passed with repository-native Windows engines; Prisma Client generated without `--no-engine`.
- TypeScript: `node node_modules/typescript/bin/tsc --noEmit --pretty false` passed.
- Focused ESLint over Batch 3 APIs, services, UI, tests and harness files passed.
- Batch 3 unit/authorization tests: 3 passed, 0 failed, 0 skipped.
- Runner PowerShell parser and regression: passed. Verified 46-migration apply order, 47-migration resume without reapply, refusal for unresolved/rollback/count drift, and simulated apply, post-apply verification and integration failures with safe retry.
- `git diff --check`: passed (Git emitted only existing line-ending normalization warnings).
- Operator-confirmed Batch 3 result on `awfishub_trainer_batch3_validation_v2`: Migration 47 applied; 47 successful local checksums; zero unresolved; 3 unit/authorization and 1 PostgreSQL integration test passed; zero failures/skips; Decimal target attainment, assignment isolation, Director/Founder oversight, exact fixture cleanup and safe resume passed.
- Batch 2 evidence, confirmed by the operator: 46 successful local migrations, zero unresolved, 3 unit/authorization tests passed, 1 PostgreSQL integration test passed, zero failures/skips, exact synthetic fixture cleanup passed, and safe resume passed.

## Consolidated Batch 3 local validation command

From the repository root:

```powershell
powershell.exe -NoProfile -File scripts/qa/test-sales-batch1-existing-local.ps1 -Batch3
```

Batch 3 has already passed locally. Do not rerun its integration suite as part of hosted deployment preparation.

## Consolidated hosted deployment preparation

No hosted migrations or writes were performed. Read-only SQL against the hosted project confirmed 44/44 successful source checksums, zero unresolved rows, both supplied historical rollback checksums, the Migration 44 Sales schema state, the restricted runtime role contract, and the legacy data/RLS/RBAC snapshot queries. The Supabase SQL connector used its own database principal, so the deployment runner's `awfishub_owner` identity check and full rollback-only migration preflight still need to run with its secure credential prompt. Proceed with deployment only after that preflight and explicit deployment authorization.

1. Run the focused runner regression check and then the read-only hosted preflight. The preflight verifies hosted Migration 1–44 successful checksums against current sources, exactly two approved historical rollback records against their separately pinned historical checksums, zero unresolved rows, baseline Sales permission/data snapshots and executes all three migration sources inside one rollback-only PostgreSQL transaction. Its schema checks are prefix-aware and do not query Sales tables before their migration exists.

   ```powershell
   powershell.exe -NoProfile -File scripts/qa/test-deploy-sales-migrations-45-47.ps1
   powershell.exe -NoProfile -File scripts/qa/deploy-sales-migrations-45-47.ps1 -PreflightOnly
   ```
2. Create a unique manifest path under `%LOCALAPPDATA%\AWfisHub\supabase-backups`. The `-Deploy` mode securely prompts for project-scoped migration and backup credentials, requires explicit typed deployment authorization and a verified restore-point acknowledgement, then creates and verifies a restricted ACL backup before migration.
3. After preflight passes and the deployment operator explicitly authorizes the hosted change, set a unique local manifest path and run the guarded deployment. It performs a rollback-only dry run, makes and verifies a restricted backup, checks the 44-migration baseline again, and then runs normal Prisma deployment:

   ```powershell
   $runId = [guid]::NewGuid().ToString('N')
   $manifest = Join-Path $env:LOCALAPPDATA "AWfisHub\supabase-backups\dvhunjdjfvowkbtmmvsf-sales-45-47-$runId\manifest.json"
   powershell.exe -NoProfile -File scripts/qa/deploy-sales-migrations-45-47.ps1 -Deploy -ManifestPath $manifest
   ```

   The deploy mode is guarded by explicit typed authorization and backup verification. It applies migrations 45–47 in order with `prisma migrate deploy`; no custom SQL reconciliation is used.
4. Run final read-only verification and, if deployment stopped between successful migrations, use the safe resume mode:

   ```powershell
   powershell.exe -NoProfile -File scripts/qa/deploy-sales-migrations-45-47.ps1 -VerifyOnly -ManifestPath $manifest
   # Only after reviewing a stopped run and confirming no unresolved migration rows:
   powershell.exe -NoProfile -File scripts/qa/deploy-sales-migrations-45-47.ps1 -Resume -ManifestPath $manifest
   ```

   Final verification requires 47 successful checksums, zero unresolved rows, exactly the two approved historical rollback rows, unchanged legacy data and Sales RBAC fingerprints, and the expected Sales RLS/grant/trigger state. Resume refuses unresolved rows and never reapplies successful migrations.

Future Telecaller, Operations and Finance workspaces remain unimplemented. Telecaller will submit idempotent qualified lead references to canonical `SalesLead`; Operations will consume the versioned Sales handover package; Finance will own invoice, credit-note and payment records. Sales does not fabricate invoiced or collected values.

