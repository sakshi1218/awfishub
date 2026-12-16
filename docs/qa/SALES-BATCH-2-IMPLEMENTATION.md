# AWfisHub Sales Batch 2 Implementation

**Scope:** SAL-005 through SAL-007. Batch 1 operator-confirmed evidence is recorded in `SALES-DEVELOPMENT-TRACKER.md`. Hosted migration baseline remains 44. Batch 2 local acceptance is operator-confirmed.

## Implemented

### SAL-005 — Follow-ups and meetings

- Extended canonical `SalesFollowup` for scheduled, completed and cancelled activity without replacing existing call/email/contact history.
- Added append-only `SalesFollowupEvent` history and migration baseline events for existing follow-ups.
- Added assigned-record scoped activity queues for due, overdue, upcoming and all history; scheduling, completing, cancelling, rescheduling and editing append actor-attributed events and shared audits.
- Added `/sales/activities` and `/api/sales/activities` UI/API routes with database refresh checks after writes.

### SAL-006 — Proposals and quotations

- Added one `SalesProposal` per `SalesLead`, immutable-by-version `SalesQuoteVersion`, and position-versioned `SalesQuoteLineItem` records.
- Quote line inputs and server totals use Prisma Decimal and `numeric(19,4)`; subtotal, discount, tax and total are separate. Currency is explicit, validity is optional, and no tax rate or discount threshold is inferred.
- Lifecycle: draft → review (optional) → approved (Director/Founder when requested) → sent → accepted/rejected/expired. A declared pricing exception cannot be sent until organization-level Sales authority authorizes it. Customer acceptance/rejection can be recorded by the assigned Sales employee.
- Sent quote contents and quote lines are protected by a PostgreSQL trigger. Revisions create a new version; old sent values remain unchanged.
- Added `/sales/proposals` and per-opportunity `/api/sales/leads/[id]/proposal` routes.

### SAL-007 — Deal closure and Operations handover

- Sales Director/Founder organization-level `sales.manage` authority is required for won/lost/reopen. Loss and reopen require reasons. Won requires an accepted quote version and explicit closed value/currency. Sales Employee close attempts are denied.
- Closed value is stored independently from estimate and quote values. Closure episodes are append-only, so authorized reopen/reclose does not overwrite prior closure rows.
- Added versioned Operations handover package with account/contact references, accepted quote snapshot, closed value, scope, deliverables, SHA-256 checksum and idempotency key. Reusing a key with different content returns a conflict. Submission is repeatable without duplicate packages.
- Added `/sales/handover`, `/api/sales/leads/[id]/closure` and `/api/sales/leads/[id]/handover` routes.
- Operations acknowledgement and Finance invoice/payment records are contracts for future work only; neither workspace is implemented. Invoiced revenue and collected payments are never inferred from quotes or closed value.

## Migration 46

Source: `prisma/migrations/20261226100000_sales_batch2_commercial/migration.sql`.

- Additive migration; no existing migration source/checksum is edited.
- Adds follow-up status/completion fields and baseline activity events while retaining follow-up IDs and rows.
- Adds proposal, quotation version/line, append-only deal closure, and handover package tables with RLS enabled and `awfishub_app`-only grants/policies. No environment-specific runtime login is hardcoded.
- Applies `numeric(19,4)`, currency, total, lifecycle, version and idempotency constraints; an immutability trigger protects sent quote snapshots.
- Sales records remain scoped through the existing authenticated `sales.view` / `sales.manage` actor context. Sales Director/Founder decisions use existing organization scopes; no new role catalogue or arbitrary assignment path was introduced.

## Changed files

- Database: `prisma/schema.prisma`; new Migration 46 source above.
- Services and authorization: `src/lib/ops/sales-commercial.ts`; existing identity and scope gates; focused authorization coverage in `src/lib/ops/sales-batch2.test.ts` and `src/lib/ops/sales-batch2.pg.test.ts`.
- API: `src/app/api/sales/activities/route.ts`, `src/app/api/sales/activities/[id]/route.ts`, `src/app/api/sales/leads/[id]/proposal/route.ts`, `src/app/api/sales/leads/[id]/closure/route.ts`, `src/app/api/sales/leads/[id]/handover/route.ts`.
- UI: Sales activities, proposals and handover pages/components; Sales navigation; `src/lib/sales-workspace.ts`.
- Validation reuse: `scripts/qa/test-sales-batch1-existing-local.ps1` now supports `-Batch2`, using the existing `scripts/qa/local-postgres-validation.psm1` credential, process quoting, SQL-file execution, checksum, native Prisma engine and cleanup infrastructure. `src/lib/pg-test-harness.ts` recognizes exact Migration 46 baseline metadata.
- Evidence: `docs/qa/SALES-DEVELOPMENT-TRACKER.md`.

## Validation results in this session

- Prisma schema validation: passed; Prisma Client generated using the repository’s native Windows engines after exclusive-open checks. No application build was run.
- TypeScript: `node node_modules/typescript/bin/tsc --noEmit --pretty false` passed.
- Focused ESLint over the Batch 2 services, tests, API/UI and harness files passed with no warnings.
- Focused unit/authorization tests: `node --import tsx --test --test-concurrency=1 src/lib/ops/sales-batch2.test.ts` — 3 passed, 0 failed.
- Runner control-flow regression: Batch 2 baseline 45 → 46 apply/resume, refusing unresolved/drift/unexpected rollback/count states, simulated apply/post-verification/integration failure and safe resume — passed.
- Batch 1 actual PostgreSQL result is operator-confirmed: Migration 45 applied on `awfishub_trainer_batch3_validation_v2`; 2 passed, 0 failed, 0 skipped. Hosted remains at 44.
- Operator-confirmed local acceptance on `awfishub_trainer_batch3_validation_v2`: 46 successful migrations, zero unresolved; 3 unit/authorization tests passed; 1 PostgreSQL integration test passed; zero failures and skips; exact synthetic fixture cleanup passed. Safe-resume execution also passed without reapplying a successful migration.

## Guarded local validation command

From the repository root:

```powershell
powershell.exe -NoProfile -File scripts/qa/test-sales-batch1-existing-local.ps1 -Batch2
```

The command checks native Prisma engine file locks before database access, securely prompts for the existing owner/runtime credentials, validates migration history and approved rollback, dry-runs/applies only Migration 46 (or safely resumes without reapplying it), and runs Batch 2 tests under the restricted runtime. Operator-confirmed execution completed with the results above. No hosted endpoint is accepted by this runner.

