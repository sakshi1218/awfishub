# E2E and automated test results

## Results for this audit turn

| Test type | Planned | Executed | PASS | FAIL | BLOCKED | SKIPPED | NOT RUN |
|---|---:|---:|---:|---:|---:|---:|---:|
| Browser E2E | 3 anonymous smoke specs | 3 | 3 | 0 | 0 | 0 | all other planned scope |
| Database-backed integration | Existing opt-in suites | 0 | 0 | 0 | all DB suites | 0 | all |
| Offline unit/handler tests | 651 assertions in 38 files | 651 | 648 | 3 | 0 | 0 | 0 |
| Visual/accessibility browser checks | Not yet itemized for runtime | 0 | 0 | 0 | — | 0 | all |

The initial sandboxed attempt was blocked by `spawn EPERM`. With authorized escalation, 38 offline files ran: **648 passed, 3 failed**. Failures: (1) `src/lib/hierarchy-permission-migration.test.ts` expects a migration ordering set excluding `20261211100000_founder_test_email_real_identity`; (2) `src/lib/ops/wave-a.test.ts` expects 25 migrations but finds 26; (3) `src/lib/supabase/middleware.test.ts` expects `/` to return 307 but current behavior returned 200. Inspection of the middleware test confirms a stale assertion: its title says root *always* redirects, and it asserts a verified signed-in user is sent to `/login`; current source intentionally keeps an authenticated user on the dashboard. The independent no-config case still expects the safe login redirect. The test must be reviewed to distinguish authenticated and anonymous root behavior. The middleware source was modified before this audit and was preserved. No fixes were made.

The login screenshot is at `test-results/login-anonymous.png`; Playwright HTML output is under ignored `playwright-report/`, with failure traces under `test-results/` if generated. No authenticated route has been reported as PASS or FAIL. Coverage is limited to 3 anonymous smoke cases; the role/route matrix is NOT RUN.

## Environment and blockers

- Playwright test-only dependency, Chromium, config and anonymous smoke specs were added under owner authorization.
- No approved test account/persona list or browser storage state is available.
- Existing PostgreSQL suites require explicit `AWFISHUB_PG_TEST_*` inputs and local harness checks. They were not configured for this audit.
- Routes intentionally locked by phase remain untested except source-level test coverage; they must not be unlocked for E2E.
- An initial batch of Prisma counts reported P2010 across many models because the first permission error aborted the shared transaction; those cascading errors were not individual table access failures. Retesting tables independently established that only `RoleAdministrationLog` and `_prisma_migrations` deny SELECT to `awfishub_runtime`; those owner-managed tables have no runtime policies. Other inventory counts were read successfully. This is intentional least privilege; no grants were changed. See `21_DATABASE_ACCESS_DIAGNOSTICS.md`.
- Identity verification is implemented, but fixture creation is still blocked at the explicit direct-connection TLS check. Authenticated browser testing also needs an Auth Admin action and an interactive Founder session. See `20_TEST_ACCOUNT_PROVISIONING.md` and `23_QA_PROVISIONING_IMPLEMENTATION.md`.

## How to interpret repository documentation

`docs/database/RBAC.md` records previous test results on a named disposable local database. Those historical results are source documentation, not tests rerun during this audit. Older docs under `docs/backend-audit/LOCAL_DATABASE_INSPECTION.md` conflict with the current PostgreSQL/Supabase schema and should be treated as historical until reconciled.

## Follow-up implementation and regression run

- Added Founder-only identity verification and a development-only employee-fixture CLI. No database rows, Auth users, links, roles or grants were written.
- Focused regression run: **148 passed, 0 failed** across identity verification, RBAC platform, employee detail, authz-core and route-lockdown tests.
- `npx tsc --noEmit`: passed. `git diff --check`: passed; Git reported line-ending warnings only.
- The QA fixture dry-run was attempted with run ID `pilot2026qa`; it stopped before connecting because the configured direct URL omitted the required `sslmode=require`. No marker query or database write occurred in that attempt. See `23_QA_PROVISIONING_IMPLEMENTATION.md`.
- Authenticated browser tests remain blocked: no compliant owner direct URL was available, no Auth Admin session/tool is connected, and no interactive Founder session was available. No fixture exists.
