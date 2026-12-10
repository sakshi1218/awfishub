# Failed test root-cause analysis

Run evidence: 38 offline test files, 651 assertions, 648 passed and 3 failed. No tests or migrations were modified to make the run green.

## 1. Migration chronology expectation

- **Failure:** `src/lib/hierarchy-permission-migration.test.ts` expects a migration listing after `20261208100000_hierarchy_manage_permission` that omits `20261211100000_founder_test_email_real_identity`.
- **Evidence:** That directory exists in the repository. The deployment's Prisma history shows 26 applied migration directories and confirms the two `20261211100000_*` siblings were applied in the order `leave_half_day` then `founder_test_email_real_identity`. Filesystem alphabetical order places the founder-named sibling first.
- **Likely cause:** The test's expected migration set was not updated, and equal timestamp prefixes create ambiguity between lexical directory order and actual applied order.
- **Status:** Stale expectation is strongly indicated; migration chronology needs engineering review before updating the assertion or changing migration names/history.
- **Recommendation:** Preserve applied migrations. Review the paired migration chronology and repository migration validation convention; then update test expectations to represent the intended sequence. Never rewrite applied migration SQL/history to satisfy this test.

## 2. Wave A migration count

- **Failure:** `src/lib/ops/wave-a.test.ts` expects 25 migration directories but discovers 26.
- **Evidence:** Repository has 26 migration directories; deployed Prisma metadata records 26 applied/finished migrations, plus 2 rolled-back records.
- **Likely cause:** The fixed count predates the added migration.
- **Status:** Test inventory is stale, while the timestamp tie described above remains a separate chronology concern.
- **Recommendation:** Replace brittle count-only expectations with explicit approved migration assertions after the chronology review. Do not remove a migration or alter deployed history to restore 25.

## 3. Root middleware redirect

- **Failure:** `src/lib/supabase/middleware.test.ts` asserts a verified signed-in user requesting `/` is redirected to `/login` (307); current response is 200/pass-through.
- **Evidence:** The test title says root always redirects and includes a signed-in session case. A separate no-Supabase-config case still expects an anonymous root request to redirect to login. The current middleware source was already user-modified to redirect root only when unauthenticated and to keep signed-in users on the dashboard.
- **Likely cause:** The test asserts obsolete routing semantics after an intentional product change; retaining signed-in dashboard access at `/` is internally consistent with source behavior.
- **Status:** Test expectation appears stale. Preserve the existing user change; revise the test only after confirming the intended root route behavior and add explicit signed-in and signed-out cases.

## Overall

The three failures are test/source expectation mismatches, not evidence that product code should be changed automatically. No fixes were made. Recommended follow-up is owner/engineering review of migration ordering and root-route intent, then targeted test maintenance. Authenticated E2E remains blocked separately by absent approved synthetic accounts; see `20_TEST_ACCOUNT_PROVISIONING.md`.
