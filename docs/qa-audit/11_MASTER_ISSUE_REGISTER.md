# Master issue register

Severity is impact; priority is implementation order. Recommendations are not confirmed functional defects unless explicitly marked. Confidence reflects evidence strength.

| ID | Title / category | Severity / priority / confidence | Affected area and roles | Evidence / current behavior | Recommendation | Acceptance criteria |
|---|---|---|---|---|---|---|
| IA-001 | Registry contains destinations with no direct pages — Information Architecture | Major / P1 / High | All nav users | `navigation.ts` vs `src/app`; catch-all may conceal. | HIDE/VERIFY BUSINESS REQUIREMENT | Every shown item resolves deliberately and has role/access expectations. |
| IA-002 | Navigation sources disagree — Information Architecture | Major / P1 / High | Role variants | Registry and Sidebar independently declare different destinations. | INTEGRATE | A single maintained route/label/permission source drives visible navigation. |
| IA-003 | Home and workspace destinations overlap — Product | Major / P1 / High | Employees, managers, founder | `/`, `/dashboard`, `/overview`, `/workspaces`, declared `/workspace`. | SIMPLIFY | One canonical role-based home with consistent breadcrumb/sidebar return. |
| DATA-001 | Prototype finance controls can look operational — Data integrity/product | Critical / P0 / High | Accounts users | Finance component explicitly UI prototype and client state. | RESTRICT | No production user can mistake transient data for posted company finance. |
| DATA-002 | HR panels contain fictional/sample records across sensitive domains — Data governance | Major / P1 / High | HR, managers | Explicit demo/sample/no secure file storage descriptions. | RESTRICT | Real employee data cannot be entered or relied upon through demo forms. |
| DATA-003 | Counselor/LMS/Trainer metrics are demo-derived — Data integrity | Major / P1 / High | Education users | Fixed fixtures/date and explicit non-saved content. | HIDE or clearly mark | Every chart and action identifies demo status; no live KPI implication. |
| SEC-001 | Deployed database role/protection state not verified — Security | Critical / P0 / Medium | All users/data | RBAC docs report protections not deployed at prior milestone. | VERIFY | Owner confirms deployed grants, runtime user and migrations in target env. |
| TEST-001 | No browser E2E infrastructure — QA readiness | Major / P1 / High | Release team | No browser package/config/script. | ADD after approval | Isolated browser suite runs in CI against approved environment. |
| TEST-002 | No safe test target configured for current run — QA readiness | Critical / P0 / High | Database workflows | PG harness requires explicit opt-in variables; not configured. | VERIFY | Disposable target positively identified; fixture reset tested. |
| API-001 | Leave and action conversion are intentionally locked — Workflow | Major / P1 / High | Employees, managers, HR/Ops | `route-lockdown.test.ts`, decision register. | KEEP gate; document | UI communicates unavailable state and no DB writes occur. |
| API-002 | Sales handlers have mixed locked/original behavior — Product/API | Major / P1 / High | Sales | Active handler methods vary; originals retained privately. | VERIFY per method | UI action maps to active supported endpoint; no false success. |
| DATA-004 | Meeting UI imports mock meeting dataset while APIs exist — Integration | Major / P1 / Medium | Employees/managers | `meetings/page.tsx` fixture import. | INTEGRATE or label preview | Persisted API data displayed after refresh, or explicit demo-only label. |
| IA-004 | HR/employee/time/document write ownership may conflict — Product | Major / P1 / Medium | HR/employees | Same topics appear in HRDashboard and authoritative modules. | SPLIT/VERIFY | Each workflow has one authoritative writer and other pages link/read scoped data. |
| IA-005 | Sales, TeleCaller and Counselor follow-ups may duplicate concepts — Product | Moderate / P2 / Medium | Specialty users | Separate nav groups with similar labels. | VERIFY/MERGE primitives | Separate pipelines have named owners and no duplicate contact records. |
| DOC-001 | Current docs contain stale architecture claims — Maintainability | Major / P1 / High | Engineering/QA | Older local DB inspection says SQLite/no Supabase; current schema/docs say PostgreSQL/Supabase. | UPDATE docs | Current architecture doc is authoritative and historical report is clearly dated. |
| UX-001 | Visual/responsive/accessibility state unverified — UX/Accessibility | Moderate / P2 / High | All roles | No browser test executed. | VERIFY | Screenshot and accessibility evidence recorded across viewport/theme matrix. |

| TEST-003 | Authenticated E2E fixture provisioning blocked — QA readiness | Major / P1 / High | QA, all role personas | No employee-create workflow, no in-app Auth Admin provisioning, and account linking requires an existing authorized actor. No credentials supplied. | OWNER-APPROVED FIXTURE PROVISIONING | Synthetic Employee/Auth user linked via supported token flow; non-Founder role; secret injected securely; cross-role suite runs. |
| TEST-004 | Three offline tests encode stale expectations — Test maintenance | Moderate / P2 / High | RBAC migrations, middleware | 648/651 assertions pass. Two migration tests have stale inventory/order expectations; middleware test expects a signed-in root redirect contrary to current source. | REVIEW THEN UPDATE TESTS | Migration chronology reviewed without rewriting deployed history; root-route behavior approved; focused tests pass. |
| DB-002 | P2010 batch diagnostics misattributed permissions — QA diagnostics | Moderate / P2 / High | Database audit | First denied SELECT aborted transaction, making later queries appear denied; isolated reads show only RoleAdministrationLog and _prisma_migrations denied by design. | DOCUMENTED | Inventory distinguishes actual per-table permissions from transaction-abort cascades; grants remain least privilege. |

## Latest run evidence

### Status updates

- **TEST-001:** Browser infrastructure is now present and anonymous smoke coverage exists. The remaining issue is authenticated test identity coverage, not harness availability.
- **SEC-001:** Development database identity was reviewed read-only; production database protections still require a production-target review.
- **TEST-003:** Founder verification API/UI and the QA fixture CLI are implemented. The configured direct connection failed the required TLS assertion (`sslmode=require`) before connecting; no fixture was written. An Auth Admin action and interactive Founder session are also still required.
- **UX-001:** Anonymous smoke screenshot exists; responsive and accessibility checks remain outstanding.

### Pilot provisioning resume — 2026-12-09

- **QA-003 — Secure database configuration:** BLOCKED on live Prisma verification. The user recovered the owner credential and confirmed direct TLS, ownership, and marker access with `psql`. The redactor now preserves Prisma initialization codes in `errorCode`. A read-only Prisma attempt against a closed local port confirmed that the old redactor dropped `P1001`. This shell lacks `QA_OWNER_DATABASE_URL`, so the live Prisma failure code remains unknown. See the secure read-only probe and dry-run commands in [25_PILOT_ACCOUNT_VERIFICATION.md](./25_PILOT_ACCOUNT_VERIFICATION.md).
- **QA-004 — Pilot employee provisioning:** BLOCKED; no record or manifest created. Resume only when the dry-run uses the authorized `awfishub_owner` login and every guard passes.
- **QA-005 — Auth account creation and linking:** BLOCKED on pilot creation, Founder verification, and authorized Auth/link operations.
- **QA-006 — Authenticated pilot E2E testing:** BLOCKED on a legitimately linked EMPLOYEE account and securely injected credentials. No session was fabricated.

Three anonymous browser smoke cases passed. Of 651 offline assertions, 648 passed and 3 failed; their root causes and non-mutating recommendations are in `22_FAILED_TEST_ROOT_CAUSE_ANALYSIS.md`. Authenticated E2E is blocked by unsupported test-account provisioning (`20_TEST_ACCOUNT_PROVISIONING.md`). Database P2010 cascade errors were resolved diagnostically; actual restrictions are intentional (`21_DATABASE_ACCESS_DIAGNOSTICS.md`).

## Source references

See per-topic files for evidence paths and recommendations. No issue in this register has screenshot or runtime evidence from this audit run.
