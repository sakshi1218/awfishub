# AWfisHub Sales Batch 1 Implementation

**Scope delivered:** SAL-001–SAL-004.  
**State:** Implementation complete; no migration was applied.  
**Checkpoint protection:** Existing uncommitted Counselor work was preserved. No deferred HR/Counselor defects were changed.

## Implemented modules

### SAL-001 — Workspace and access

- Added an authenticated `/sales` workspace with dedicated navigation and Founder oversight entry.
- Mapped `SALES_EMPLOYEE` and `SALES_DIRECTOR` to the Sales destination after sign-in and on the dashboard dispatcher.
- Added the server layout gate using the verified actor and `sales.view`; API endpoints continue to authorize separately through existing `requireActor`/RBAC gates.
- Reused existing employee workspace pages for profile, attendance, leave, tasks, work reports, meetings and notifications. Those pages remain protected by their own APIs and the employee shell now permits eligible Sales identities to use them.
- Replaced delivered Sales overview, lead, pipeline and account routes with database-backed screens. Former mock-only routes redirect into delivered routes; no legacy mock CRM is rendered under `/sales`.

### SAL-002 — Leads and allocation

- Reused `SalesLead` as the one canonical lead/opportunity record and current scoped Sales APIs.
- Direct lead intake now requires an organizational pillar and captures qualification notes, decision process, expected close date and optional `Decimal` amount plus three-letter currency.
- Added account linkage and duplicate candidate search by company/contact email/phone. Candidate search only returns records inside the caller’s scope and never merges records.
- Preserved OWN assignment rules: Sales Employee creates to self; attempts to assign another employee fail. Organization-scoped Sales Director/Founder allocates only to active Sales permission holders. Unassigned records remain organization-only.
- Lead list supports search, stage/pillar/assignment/College filters and pagination. Details and edits use the verified API actor; writes are audited and assignment sends the existing Sales notification.
- UI performs a read-after-write detail fetch after creating or editing a lead and reports retrieval failure distinctly from an empty list.

### SAL-003 — Pipeline

- Added the database-backed opportunity list and validated transition graph for Batch 1 stages.
- Preserved existing values and meanings: `NEW_LEAD`, `CONTACTED`, `INTERESTED`, `MEETING_SCHEDULED`, `PROPOSAL_SENT`, `NEGOTIATION`, `CONVERTED`, and `LOST` remain readable.
- New quote-dependent transitions and `CONVERTED` closure are refused until Batch 2. Existing legacy converted values remain unchanged and visible.
- Added append-only `SalesLeadStageHistory`, creation baseline records, and actor/reason history for valid transitions in the same transaction as the lead update.
- Loss requires a reason; closed legacy/lost leads do not accept follow-ups.

### SAL-004 — Accounts and contacts

- Added `SalesAccount`, `SalesAccountPillar`, and `SalesContact` models/APIs with Education, Innovation, and AI & IT Solutions membership.
- Preserved existing `College` and `CollegeContact` rows and identifiers. Each existing College receives an account through its explicit College foreign key; College contacts receive linked SalesContact records through a unique legacy-contact bridge.
- Legacy SalesLead records with a College link receive that explicit College’s linked account. Legacy pillar, `estimatedDealAmount`, and currency remain `NULL` pending review; the historical float amount is left intact.
- Free-text leads with no College link are not name-matched. Account name/domain matches are surfaced as candidates; no accounts are automatically merged. Employee-created accounts enter Director/Founder duplicate review before they are marked active.
- College create/update/contact operations now maintain their corresponding canonical account/contact bridge transactionally.

## Schema and migration

- Changed [schema.prisma](/C:/Users/karti/Documents/ChatGPT/awfishub/awfishub/prisma/schema.prisma) additively: account, pillar, contact and stage history models; nullable lead pillar/account/contact/qualification/amount/currency fields; College bridge; and practical `SalesFollowup` scheduling/outcome fields.
- Added [migration.sql](/C:/Users/karti/Documents/ChatGPT/awfishub/awfishub/prisma/migrations/20261225100000_sales_batch1/migration.sql) as migration 45 in repository ordering. It uses additive PostgreSQL DDL, preserves prior migration sources/checksums, uses the existing `awfishub_app` application role contract, enables RLS on new tables, and grants stage history append-only access.
- Migration source does not name `awfishub_t_app` or `awfishub_runtime`, does not insert local test users/roles, and does not infer historical pillar/currency/amount values.
- College account backfill uses an exact temporary `(College.id, SalesAccount.id)` map. Colleges with identical names/domains remain separate. The migration revokes default `awfishub_app` grants on stage history before granting only SELECT/INSERT.
- Hosted checkpoint 44 is the supplied verified state. Local `awfishub_dev` currently has 33 successful migrations and 12 unapplied sources (migrations 34–45), as shown by read-only `prisma migrate status`. No migration was applied to either environment.

## Changed files

- **Schema/migration:** `prisma/schema.prisma`; `prisma/migrations/20261225100000_sales_batch1/migration.sql`.
- **Backend:** `src/lib/ops/sales.ts`; new `src/lib/ops/sales-accounts.ts`; audit entity catalogue in `src/lib/ops/core.ts`; new account, contact, duplicate and lead-duplicate handlers under `src/app/api/sales/`.
- **Workspace/UI:** new `src/lib/sales-workspace.ts`, `src/components/sales/`, and `src/app/sales/layout.tsx`, pipeline and account routes; existing Sales mock route entry points now use delivered screens or redirect.
- **Identity/navigation:** `src/lib/dashboard-mapping.ts` and test; `src/app/login/page.tsx`; `src/app/page.tsx`; `src/components/auth-shell/RouteShell.tsx`; `src/components/layout/Sidebar.tsx`; `src/components/employee/EmployeeWorkspaceLayout.tsx`.
- **Validation:** new `src/lib/ops/sales-batch1.test.ts`, `src/lib/ops/sales-batch1.pg.test.ts`, local-only rollback validator `scripts/qa/validate-sales-batch1-local.ps1`, and consolidated isolated local runner `scripts/qa/test-sales-batch1-existing-local.ps1`; updated `src/lib/ops/platform.test.ts`, `src/lib/ops/platform.pg.test.ts`, and `src/lib/pg-test-harness.ts` for the new stage rules/baseline.
- **Project tracking:** `docs/qa/SALES-DEVELOPMENT-TRACKER.md`.

## Validation results

- `npx prisma validate --schema prisma/schema.prisma` — **passed**.
- `npx prisma generate --schema prisma/schema.prisma --no-engine` — passed in the earlier implementation turn. Normal native-engine generation was attempted for this request but failed with Windows `EPERM` while renaming the query-engine DLL; the existing native query-engine file is present. The consolidated runner retries normal generation before connecting.
- `npx tsc --noEmit` — **passed**.
- Focused ESLint over changed TypeScript/TSX files — **passed**.
- `node --import tsx --test --test-concurrency=1 src/lib/ops/sales-batch1.test.ts src/lib/dashboard-mapping.test.ts` — **24 passed, 0 failed**.
- `node --import tsx --test --test-concurrency=1 src/lib/ops/sales-batch1.pg.test.ts` — **2 skipped** because `AWFISHUB_PG_TEST_URL` and `AWFISHUB_PG_TEST_APP_URL` are not configured. The suite is opt-in and hard-guards loopback database/login identity.
- `node --import tsx --test --test-concurrency=1 src/lib/pg-test-harness.test.ts` — **33 passed, 0 failed** after isolated-database allow-list and historical rollback baseline support were added.
- Final `npx tsc --noEmit` and focused ESLint for the changed PostgreSQL harness/integration suite — **passed**. PowerShell parser validation for the consolidated runner — **passed**.
- `powershell.exe -NoProfile -File scripts/qa/validate-sales-batch1-local.ps1 -Mode DryRun` — **passed**. Local loopback identity, database owner, port, `awfishub_app` role, new-table grants, RLS and append-only stage history were checked inside a transaction that rolled back.
- `npx prisma migrate status --schema prisma/schema.prisma` — **read-only reconciliation**: 45 migration directories; local `awfishub_dev` has 12 pending migrations. Hosted migration state was not queried or changed.

## Exact local commands

Run schema/client/type checks:

```powershell
$env:PRISMA_SCHEMA_ENGINE_BINARY = (Join-Path (Get-Location) 'node_modules/@prisma/engines/schema-engine-windows.exe')
$env:PRISMA_QUERY_ENGINE_LIBRARY = (Join-Path (Get-Location) 'node_modules/@prisma/engines/query_engine-windows.dll.node')
$env:PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING = '1'
npx prisma validate --schema prisma/schema.prisma
npx prisma generate --schema prisma/schema.prisma
npx tsc --noEmit
```

Run focused unit tests:

```powershell
node --import tsx --test --test-concurrency=1 src/lib/ops/sales-batch1.test.ts src/lib/dashboard-mapping.test.ts
```

Run the guarded, rollback-only local migration/RLS validation:

```powershell
powershell.exe -NoProfile -File scripts/qa/validate-sales-batch1-local.ps1 -Mode DryRun
```

Run the real PostgreSQL integration suite after configuring explicit **loopback-only** test URLs accepted by `src/lib/pg-test-harness.ts` and migrating that isolated test database to the reviewed 45-migration baseline:

```powershell
node --import tsx --test --test-concurrency=1 src/lib/ops/sales-batch1.pg.test.ts
```

Do not use Prisma migration commands against `.env` or the local `awfishub_dev` database. Migration 45 may be applied only by the consolidated procedure below, which proves the loopback endpoint and exact isolated database before it deploys.

## Remaining blockers / deferred scope

1. The authenticated Sales PostgreSQL suite has not yet run. Execute the guarded procedure below and enter credentials only at its secure local prompts; until then, database history and runtime behavior remain unverified in this session.
2. Local `awfishub_dev` remains at 33 successful migrations and is not upgraded. The runner targets the isolated validation database explicitly and checks its exact 44-success checkpoint first.
3. Hosted migration 45 has not been applied or validated against hosted credentials/role state; no hosted writes were authorized.
4. SAL-005–SAL-010 functionality (activities/meetings, proposals/quotations, close/handover, commercial targets, analytics and final acceptance) remains Batch 2/3 work.
5. Deferred Telecaller, HR onboarding API and Counselor runtime/acceptance checkpoints remain unchanged.

## Consolidated isolated local Migration 45 procedure

From the repository root, run:

```powershell
powershell.exe -NoProfile -File scripts/qa/test-sales-batch1-existing-local.ps1
```

The runner securely prompts for the existing `awfishub_dev` owner and `awfishub_t_app` restricted runtime. It checks the 44 source checksums, zero unresolved records and the single permitted historical Migration 44 rollback; snapshots existing lead, stage, follow-up and College data; validates role and fixture prerequisites; runs Migration 45 with legacy-data/RLS assertions inside a rollback-only transaction; generates Prisma Client with the native engine; applies only the pending migration to `awfishub_trainer_batch3_validation_v2`; verifies all 45 successful checksums; runs the real Sales suite through the restricted runtime URL; and requires exact fixture cleanup assertions. All static SQL is UTF-8 temporary-file input to `psql -f`, avoiding PowerShell native `-c` quoting. A checksum-bound temporary manifest supports retry after a successful apply or integration failure. Credentials and temporary URLs are process-only and restored/cleared in `finally`.

Regression command: `powershell.exe -NoProfile -File scripts/qa/test-sales-batch1-existing-local.ps1 -RegressionOnly`. It passed apply/resume sequencing, unresolved and rollback/count refusal, simulated migration failure, post-apply failure, integration failure and safe retry. PowerShell parse, TypeScript and focused ESLint passed. The real procedure has not been run because credentials must be entered securely in the local PowerShell prompt. No database migration was applied in this session.
