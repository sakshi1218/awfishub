# AWfisHub — End-to-End Testing Project Analysis

**Analysis basis:** static inspection of the repository at the time of analysis. No application code, configuration, database record, dependency, or environment file was modified. Secrets and credential values are intentionally omitted.

## Evidence legend

- **Verified:** directly observed in source, configuration, schema, migration, or documentation.
- **Inferred:** likely behavior derived from wiring or naming; requires runtime confirmation.
- **Missing:** not present or not determinable from the repository.
- **Risk:** a finding that should become a test, release gate, or clarification.

## 1. Project overview

| Item | Finding |
|---|---|
| Project | AWfisHub / package name `officehub` |
| Purpose | Internal company-management and organizational operating platform covering hierarchy, people, work, sales/CRM, meetings, attendance/leave, reports, learning, media, assets, projects, and TDS/accounts workflows. |
| Website type | Authenticated multi-role enterprise SaaS/web application. |
| Target users | Founder, directors, managers, employees, sales users, HR/operations users, technical users, accounts/TDS users, trainers/counsellors, and administrators. Exact production role catalogue is controlled by RBAC tables and differs from the older README persona list. |
| Current status | Active implementation with a large UI surface, server APIs, Prisma migrations, Supabase authentication, extensive unit/handler/database test code, and an evolving phased RBAC rollout. No browser E2E suite is configured. |
| Core objective | Give staff role- and department-scoped access to operational work while preserving auditability and database-enforced authorization. |

### Technology stack

- Next.js 14.2 App Router, React 18, TypeScript 5, Tailwind CSS, PostCSS.
- Prisma 6 with PostgreSQL; the README is stale where it describes SQLite.
- Supabase Auth/SSR and Supabase PostgreSQL deployment conventions.
- Recharts, Framer Motion, Lucide, shadcn/base UI primitives.
- SheetJS (`xlsx`) and jsPDF for exports.
- Node/tsx scripts; ESLint is configured but ignored during Next builds.

## 2. Architecture

### Frontend

`src/app/layout.tsx` is the App Router root. Pages are thin route entry points that compose feature components in `src/components`, `src/modules`, and `src/context`. `AuthContext` obtains identity from `/api/me`; `AppContext` retains broader application state and several legacy/demo data flows. `AppLayout`, `Sidebar`, `Navbar`, route shells, shared UI components, and dashboard-specific components provide the common shell.

### Backend

Route handlers are under `src/app/api/**/route.ts`. Shared server/domain logic is in `src/lib`, especially `auth*`, `authz*`, `employee-*`, `department-*`, `account-link*`, `ops/*`, reporting, attendance, leave, and TDS modules. API routes authenticate/authorize independently; the page middleware does not protect API routes.

### Request and identity flow

1. Supabase SSR middleware refreshes the browser session and gates configured application pages.
2. The client requests `/api/me` and receives a server-resolved employee/RBAC identity.
3. API handlers resolve the verified Supabase user, map it to `Employee.authUserId`, then apply application and database RBAC.
4. Prisma accesses PostgreSQL using `DATABASE_URL`; `DIRECT_URL` is used for migrations.
5. TDS has a separate session/auth path and is excluded from the general page middleware matcher.

### External integrations

Supabase Auth, Supabase PostgreSQL, Prisma, browser downloads/printing for exports, and any external URLs stored for media/recordings. No payment, email, AI, webhook, or object-storage SDK was found in the inspected dependency list. Email delivery behavior for invitations/password flows is not established by source evidence.

### Top-level structure

| Area | Paths |
|---|---|
| Pages and API | `src/app` |
| UI | `src/components`, `src/modules` |
| Domain/server logic | `src/lib` |
| Client contexts | `src/context` |
| Mock/demo fixtures | `src/data/mock`, `src/lib/*demo*`, `src/lib/counselor-demo-data.ts` |
| Database | `prisma/schema.prisma`, `prisma/migrations` |
| Operational scripts | `scripts/auth`, `scripts/db` |
| Documentation | `docs/database`, `docs/backend-audit` |

## 3. Feature inventory

| Feature/module | Evidence and source paths | Status | E2E focus / limitation |
|---|---|---|---|
| Authentication and identity linking | `src/app/login`, `src/app/auth/*`, `src/app/link`, `src/app/api/auth/*`, `src/app/api/admin/employees/*`, `src/lib/auth*`, `src/lib/account-link*` | Implemented server flow | Verify real Supabase confirmation, linked-user requirement, expiry, replay, logout, and failure states. |
| Role/permission administration | `src/app/admin`, `src/app/account-management`, `src/app/api/rbac/*`, `src/lib/authz*`, RBAC migrations/docs | Implemented, phased | Must test database guards, founder protection, grants/revocation, audit chain, and scope boundaries. |
| Founder/role dashboards | `src/app/dashboard`, `src/components/dashboard`, `src/modules/founder-dashboard` | Partly real, partly fixture-backed | Founder pillars and some dashboard data import `src/data/mock`; do not treat visible cards as persisted functionality. |
| Employees and departments | `src/app/employees`, `overall-employees`, `departments`, `organization`, `hierarchy`; corresponding APIs/libs | Implemented | Test CRUD, activation, reporting changes, head assignment, uniqueness, and access scope. |
| Tasks and comments | `src/app/tasks`, `my-tasks`, `src/modules/task-management`, task APIs/libs | Implemented | Test stage transitions, approval/rework, visibility, progress limits, comments, and concurrency. |
| Daily reports | `src/app/daily-reports`, `my-reports`, daily-report APIs/libs | Implemented/partly integrated | Verify duplicate date behavior, supervisor visibility, edits, and missing-submission counts. |
| Meetings/action items | `src/app/meetings`, meeting APIs, `src/lib/ops/meetings.ts` | Implemented | Test participants, action-item lifecycle, task conversion, and authorization. |
| Attendance | `src/app/attendance`, attendance APIs/libs | Implemented with correction workflow phased | Check-in/out is present; correction schema/routes and HR guard require explicit workflow validation. |
| Leave | `src/app/leave`, leave APIs/libs, leave migrations | Partly implemented/phase-gated | Database has approval stages, but docs explicitly say the workflow is not enabled/locked until prerequisites exist. |
| Sales/CRM | `src/app/sales/**`, `src/modules/crm`, sales APIs/libs, mock CRM fixtures | Mixed: APIs and pages exist; legacy/demo views remain | Test each route against persistence; identify pages still reading mock data. |
| Accounts/TDS | `src/app/accounts`, accounts components, `src/app/api/accounts/tds/**`, TDS libs/schema | Implemented but separately authenticated | Test enrollment/login/session/access, records, deductees, responsibilities, history, and demo restrictions. |
| Reports/exports | `src/app/reports`, technical reports, reporting libs; `xlsx`, `jspdf` | Implemented | Verify permissions, filters, file validity, date/timezone, and large result handling. |
| Learning/education | `src/app/learning`, `my-learning`, `education`, learning components and catalogue/demo data | Partly implemented | Catalogue/detail navigation and completion persistence need runtime confirmation. |
| Media/podcasts | `src/app/media`, `podcast`, media components and APIs | Implemented server model/API; UI integration needs confirmation | Test state machines, publisher separation, URL validation, and authorization. |
| Projects | `src/app/my-projects`, technical projects, project APIs and schema | New/implemented backend surface | Test status transitions, membership, reviews, owner immutability, and append-only activity. |
| Assets | `src/app/assets`, asset APIs, `src/lib/ops/assets*`, schema/migrations | New/implemented backend surface | Test custody history, mutually exclusive holder, status checks, and append-only controls. |
| Notifications | `src/app/notifications`, notifications API/lib | Implemented surface | Verify read/unread, recipient isolation, and event generation. |
| Technical/HR/counsellor/trainer workspaces | corresponding pages/components under `src/app`, `src/components` | Mixed | Several views are presentation/demo-oriented; persistence and role gating require trace-based tests. |

### Explicitly partial, mocked, locked, or unimplemented signals

- `src/data/mock/**`, founder dashboard fixtures, sales CRM fixtures, counsellor demo data, and LMS demo data are present; their consumers need to be classified before asserting database outcomes.
- `_locked/original-route.ts` files exist for attendance, leave, and multiple sales routes, indicating retired or gated implementations rather than active endpoints.
- `docs/database/RBAC_DECISION_REGISTER.md` states that route families remain locked until approved and that leave/attendance correction workflows are phase-gated.
- The Prisma schema comments identify some models as “schema only; workflow is NOT enabled”.

## 4. Pages and routes

### Public/authentication routes

`/`, `/login`, `/auth/confirm`, `/auth/set-password`, `/link`, `/error`, `/global-error`, and the catch-all `/*` route (`src/app/[...slug]/page.tsx`). `/` is redirected to login by middleware when unauthenticated; the exact catch-all behavior requires runtime verification.

### Authenticated application routes

`/dashboard`, `/overview`, `/employees`, `/overall-employees`, `/my-profile`, `/account-management`, `/admin`, `/departments`, `/organization`, `/hierarchy`, `/tasks`, `/my-tasks`, `/daily-reports`, `/my-reports`, `/meetings`, `/attendance`, `/leave`, `/reports`, `/notifications`, `/workspaces`, `/settings`, `/assets`, `/my-projects`, `/projects`-related technical pages, `/media`, `/podcast`, `/education`, `/education/overview`, `/learning/[...slug]`, `/my-learning`, `/accounts`, `/sales`, `/sales/visits`, `/sales/leads`, `/sales/fdp`, `/sales/agreements`, `/sales/performance`, `/sales/team`, `/colleges`, `/fdp-sessions`, `/campaigns`, `/placement-drives`, `/open-market`, `/events`, `/innovation`, `/documents`, `/tech`, `/technical/dashboard`, `/technical/projects`, `/technical/reports`, `/technical/documentation`, `/hr`, and `/telecaller`.

Access is not uniformly inferable from page files because many pages delegate to client UI guards. Test every route anonymously, with a linked employee of each role, and with a role lacking the relevant permission. Middleware matcher excludes TDS API paths, not ordinary pages.

### API inventory

The active API surface is grouped below. Each group is implemented by the named route files; HTTP methods must be asserted from the exported handlers in those files. `_locked/original-route.ts` files are historical/gated implementations and should not be included as active endpoints without confirmation.

| Group | Active endpoint paths | Main methods / purpose |
|---|---|---|
| Auth | `/api/auth/login`, `/logout`, `/me`, `/confirm`, `/password`, `/link` | POST auth mutations; GET identity; confirmation/password/link flows. |
| Admin account linking | `/api/admin/employees/link-status`, `/[id]/link-token`, `/[id]/link-status`, `/[id]/auth-link` | GET status; POST issue; DELETE revoke/unlink. |
| Identity/me | `/api/me` | GET current server identity. |
| Employees | `/api/employees`, `/api/employees/[id]`, `/[id]/department`, `/[id]/reporting`, `/[id]/deactivate`, `/[id]/reactivate` | Directory/read, create/update, lifecycle and hierarchy mutations. |
| Departments/hierarchy | `/api/departments`, `/[id]`, `/[id]/head`, `/[id]/status`, `/api/hierarchy` | List/create/update and organizational graph. |
| Tasks | `/api/tasks`, `/api/tasks/[id]`, `/api/tasks/[id]/comments` | Task CRUD/workflow and comments. |
| Daily reports | `/api/daily-reports`, `/api/daily-reports/[id]` | Report list/create/update/delete/read. |
| Meetings | `/api/meetings`, `/api/meetings/[id]`, participants, action-items, `/action-to-task` | Meeting lifecycle, participants, action items and conversion. |
| Attendance/corrections | `/api/attendance`, `/api/attendance/corrections`, `/api/attendance/corrections/[id]` | Attendance and correction requests. |
| Leave | `/api/leave`, `/api/leave/[id]` | Leave list/create/update; route may intentionally return locked/forbidden responses. |
| Notifications | `/api/notifications` | Notification retrieval/mutation. |
| RBAC | `/api/rbac/roles`, `/assignments/[id]`, `/employees/[id]`, roles, department-grants, audit | Role/permission catalogue, assignments, grants, audit. |
| Sales | `/api/sales/visits`, `leads`, `leads/[id]/followups`, `colleges`, `colleges/[id]/contacts`, `fdp`, `agreements`, `performance` | CRM and sales operations; active handlers may be intentionally minimal/locked by phase. |
| TDS | `/api/accounts/tds/auth/bootstrap`, `enrollment`, `login`, `logout`, `session`, `access`, `staff`, `deductees`, `records`, `records/[id]`, `history`, `responsibilities`, `responsibilities/[id]` | Separate TDS authentication, access, filing records, assignments and history. |
| Assets | `/api/assets`, `/[id]`, `/[id]/status`, `/[id]/custody`, `/categories`, `/categories/[id]` | Asset/category CRUD, status and custody. |
| Projects | `/api/projects`, `/[id]`, `/[id]/transition`, `/[id]/members`, `/members/[employeeId]`, `/[id]/reviews` | Projects, state transitions, members and reviews. |
| Media/podcasts | `/api/media`, `/media/[id]`, `/media/[id]/transition`, `/api/podcasts`, `/podcasts/[id]`, `/podcasts/[id]/transition` | Content CRUD/state transitions. |
| Reports | `/api/reports` | Report data/export backend. |

For each active endpoint, the E2E/API plan should derive exact request schemas and status codes from the handler and domain function rather than from names alone. The source contains both deliberately generic error mapping and phase locks, so status-code assertions are important.

## 5. Authentication and authorization

- Supabase signed sessions are refreshed in `src/lib/supabase/middleware.ts`; page protection is determined by `src/lib/auth-paths.ts`.
- `src/lib/auth-core.ts` resolves the verified Supabase user to `Employee.authUserId`. Email is not the identity key.
- Employees can be inactive, unlinked, unverified, or demo identities. These states are deliberately fail-closed.
- RBAC is represented by `Role`, `Permission`, `RolePermission`, permission bundles, employee roles/grants, department grants, validity windows, and audit records.
- Founder protection, protected roles, last-founder rules, no-self-grant rules, and demo-environment guards are implemented in application logic plus PostgreSQL migrations/triggers.
- The README lists Founder/Director/Manager/Employee/Sales roles, while current code and RBAC docs use codes such as `FOUNDER`, `DIRECTOR`, `SALES_DIRECTOR`, `MANAGER`, and `SALES_EMPLOYEE`. The authoritative production role/permission matrix is **missing** and must be supplied/approved.
- Logout and password/confirmation routes exist. A conventional forgot-password page/email provider is not clearly present; verify the intended UX.
- Unauthorized handling should be tested at page, API, database, and direct-navigation levels. Client flags are presentation only; APIs are the security boundary.

## 6. User journeys

The following journeys are required minimum coverage; each needs success, validation, authorization, network failure, refresh, and retry variants.

1. **Anonymous access:** open `/` or a protected route → redirect/login → reject invalid credentials → sign in → return to intended route → logout and confirm session invalidation.
2. **Account linking:** authorized Founder/admin issues invitation for an eligible employee → employee opens token link → confirmation/email/user checks → token consumed once → `/api/me` returns identity. Cover expired, revoked, reused, wrong-user, inactive, demo-outside-development, and concurrent redemption.
3. **Employee administration:** authorized user searches employee → views details → edits permitted fields → changes department/reporting/head → deactivates/reactivates. Verify uniqueness, audit history, hierarchy and forbidden cross-scope writes.
4. **Department/hierarchy:** create/update/activate department → assign head → view hierarchy → reject duplicate code/name and invalid head/deletion cases.
5. **Task workflow:** create/assign task → move through stages → add comment/progress → submit → manager/director approves or requests changes → complete. Verify privacy and role-dependent actions.
6. **Daily report:** employee creates one dated report → submits/edits if allowed → supervisor sees missing submissions; duplicate date and invalid hours are rejected.
7. **Meeting workflow:** create meeting → add participants → add action item → convert to task → complete/track action item.
8. **Attendance:** check in → check out → repeat or invalid-day attempts rejected; user requests correction if enabled; HR reviews if workflow is enabled.
9. **Leave:** employee submits leave → balance/overlap validation → approver stages act → notification/history update. Current evidence says this may remain locked; do not run against production until prerequisites are confirmed.
10. **Sales CRM:** create/update college, contact, visit, lead, follow-up, FDP, agreement; calculate expiry/renewal; view performance. Verify whether UI is persisted or mock-backed per page.
11. **TDS:** bootstrap/enroll/login to separate TDS session → check access → manage deductees/records/responsibilities → view history → logout. Test separation from primary Supabase session.
12. **Assets:** create category/asset → assign to employee/department → transfer/return → maintenance status/retire/lost → verify append-only custody and authorization.
13. **Projects/media/podcasts:** create → submit/review/publish or transition → manage membership/content → verify actor separation, immutable fields and audit history.
14. **Reporting/export:** authorized user filters report → exports XLSX/PDF → file downloads and data matches scope. Test empty, large, invalid date and unauthorized results.

## 7. Database analysis

The provider is PostgreSQL, accessed through Prisma, with Supabase deployment conventions. `prisma/schema.prisma` contains 43 model declarations (including identity/RBAC, TDS, work management, sales, attendance/leave, notifications, assets, projects, media, podcast and audit/history models). Migrations add PostgreSQL constraints, triggers, RLS/privilege changes, append-only histories, demo-environment guards and role protections that Prisma alone cannot express.

Important relationships and integrity controls:

- Employee ↔ Department, reporting hierarchy, roles/grants, auth link, tasks/reports/meetings and audit histories.
- Department ↔ employees, tasks, sales targets, projects, assets and access grants.
- Task ↔ comments/attachments; Meeting ↔ participants/action items; College ↔ contacts/visits/agreements/leads.
- Leave approvals are unique by request/stage and request/actor. Attendance corrections have explicit status, reviewer and escalation fields.
- Asset status/holder consistency, project owner immutability/review restrictions, and media/podcast state transitions are migration-enforced.
- Many histories are append-only and should be verified directly in a disposable database.

**Database risks/test requirements:** confirm all migrations are applied in the target environment; verify RLS and grants using the actual runtime role; test transaction/concurrency cases; test timezone/date fields; test deletion restrictions; verify no seed/demo records can enter production. Never run mutation tests against shared production data.

## 8. Forms and input validation

Forms exist across login/password/linking, employee/department management, tasks/comments, reports, meetings/action items, attendance/leave, CRM, TDS, assets, projects, media and settings. Validation is split between client forms, route handlers, domain functions and database constraints. Exact field-by-field matrix is not centralized and must be extracted from each page/handler before automation.

Minimum validation matrix: required/blank values, trim and case behavior, UUID/date/email formats, numeric bounds (hours, percentages, counts, amounts), duplicate names/codes/emails/tokens, invalid enum transitions, oversized/incorrect JSON, missing content type, repeated submit, stale record, and cross-tenant/department IDs. File uploads are not represented by a dedicated upload SDK in `package.json`; URL/document fields need explicit size/type/security confirmation.

## 9. Third-party integrations and safe testing

Supabase Auth/PostgreSQL are the only clearly configured external services. Use a dedicated development Supabase project/database marker, disposable test employees, and service-level fixtures. Mock Supabase only for deterministic unit tests; use real Supabase Auth in a small smoke suite for cookie/session/confirmation behavior. Do not expose or record credential values. Browser tests should intercept nonessential external URLs and export downloads, but must not bypass the application’s auth boundary when testing authorization.

## 10. UI/UX and accessibility

Reusable UI includes button/card/input/dialog/select/table/tabs/tooltip/dropdown/avatar, side panels, KPI cards, page headers, empty states, dashboard tabs and layout/navigation components. Test keyboard focus/trap, Escape/outside-click behavior, visible labels, error association, contrast in light/dark themes, responsive sidebar/navigation, loading/empty/error/success states, disabled controls, duplicate-click prevention, and mobile table/modal overflow. A formal accessibility tool configuration is missing. Automated axe checks and keyboard smoke coverage are recommended.

Potential broken/nonfunctional controls cannot be proven statically; priority candidates are navigation items whose page is mock-backed, routes with locked originals, catch-all redirects, export controls, role-dependent buttons, and any controls whose handler returns a phase-lock response.

## 11. Existing testing infrastructure

There are many Node-style `test()` unit/handler/database tests under `src/lib` and `scripts/db`, including `.pg.test.ts` integration tests, fake database harnesses, auth/RBAC/account-linking/concurrency tests, and migration assertions. However:

- `package.json` has no test script.
- No Playwright, Cypress, Selenium, Jest, or Vitest dependency/configuration was found.
- No browser fixtures, page objects, E2E specs, coverage command, or CI workflow was found in the inspected file inventory.
- PostgreSQL tests are frequently conditionally skipped when the required environment is absent.
- `next lint` is configured, but builds ignore ESLint failures.

Before E2E work, add a test runner/configuration in a separate implementation task, define database reset/fixture policy, and expose stable test IDs/accessibility locators.

## 12. Environment and deployment

Verified commands: `npm run dev`, `npm run build`, `npm run start`, `npm run lint`; README quickstart also references `npx prisma db push` and `npx tsx prisma/seed.ts`. Default development URL is `http://localhost:3000`.

Environment variable **names** found: `DATABASE_URL`, `DIRECT_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_APP_NAME`, `NEXT_PUBLIC_COMPANY_NAME`. Values are intentionally omitted. A deployment platform, staging URL, CI pipeline, test-account inventory, email provider, and production migration procedure are not established by the repository.

## 13. Static security analysis

Positive controls verified: server-side identity lookup, fail-closed auth states, route/API separation, RBAC domain checks, database constraints/triggers/RLS-related migrations, token hashing/expiry/revocation design, generic error redaction tests, demo identity restrictions, append-only histories, and project/environment assertions.

Risks requiring verification:

- Middleware does not protect APIs; every API handler must be tested for auth and authorization independently.
- Client persona switching described in the old README conflicts with current `AuthContext` comments that there is no user switching; ensure no stale UI path grants access.
- Stale mock/demo data can create false confidence or expose data in a production build.
- `eslint.ignoreDuringBuilds` can allow security-relevant lint findings through builds.
- TDS has a separate session boundary; test cookie isolation, CSRF/origin handling, logout and session expiry.
- Validate all free-text/URL rendering for XSS and URL scheme safety; validate export formulas and downloaded content.
- Confirm rate limiting/brute-force protection for login, password, link-token, bootstrap and TDS login. No general rate-limit integration is evident.
- Confirm CSRF/origin protections for cookie-authenticated state-changing routes; request-security helpers exist but coverage must be mapped to every mutation.
- Confirm least-privilege database role grants and RLS in the actual Supabase project, not only migration text.

This is static analysis only; no intrusive security testing was performed.

## 14. Edge and failure scenarios

Cover malformed/empty/oversized payloads, invalid IDs, missing content type, duplicate submit, expired/revoked/replayed tokens, inactive/unlinked users, expired sessions, unauthorized direct URL/API access, cross-department IDs, stale updates, concurrent transitions, database/network outage, Supabase outage, timeout, empty datasets, timezone boundaries, invalid date ranges, refresh during mutation, multiple tabs, download failure, and browser back/forward navigation. For every mutation assert no partial write and no secret/token leakage in response, logs, audit rows, or URLs.

## 15. Testing priorities

| Priority | Scope | Reason |
|---|---|---|
| P0 | Login/session/logout, `/api/me`, route/API authorization, account linking, RBAC/founder protections, database environment guard, TDS session isolation | Security boundary and ability to enter/use the system. |
| P0 | Employee/department hierarchy, tasks/approvals, attendance, leave if enabled, audit/history integrity | Core operational records and high-impact authorization/data integrity. |
| P1 | Meetings/action-to-task, daily reports, sales CRM, assets, projects, media/podcasts, notifications | Material business workflows with persisted state and role rules. |
| P1 | Reports/export and dashboard data correctness | Management decisions and data leakage risk. |
| P2 | Learning/education, technical/HR/counsellor/trainer workspace flows, responsive navigation | Important but lower release risk or partly fixture-backed. |
| P3 | Visual polish, optional empty states, legacy/locked routes and noncritical presentation-only modules | Validate after critical persisted/security workflows. |

## 16. Recommended testing strategy

Playwright is the best-fit browser framework for this Next.js app once added: Chromium desktop as the release gate, Firefox/WebKit smoke coverage, and mobile viewport projects. Use APIRequestContext for endpoint contract tests and browser contexts for session/navigation tests. Keep domain unit tests in the repository’s current Node test style, but add a documented runner/script.

Recommended layers:

1. **Smoke:** login, `/api/me`, dashboard, logout, one representative protected route per role.
2. **API contract:** every active handler, unauthenticated/forbidden/success/validation paths, response redaction and idempotency.
3. **Browser workflow:** P0/P1 journeys with stable seeded fixtures and role-specific storage states.
4. **Database verification:** isolated PostgreSQL project/schema; query by test-run correlation IDs; assert constraints, history and audit rows; reset with transaction/snapshot/fixture strategy.
5. **External services:** real Supabase Auth only for a small authentication suite; deterministic mocks/fakes for outages and nonessential integrations.
6. **Accessibility/responsive:** axe plus keyboard smoke and mobile viewport checks.
7. **CI:** lint/typecheck/build, unit tests, migration/schema checks, API tests, then sharded Playwright tests against disposable infrastructure.

Potential blockers are absent E2E tooling, absent stable test accounts, unknown staging deployment, incomplete role matrix, gated workflows, mock-backed pages, missing email-delivery test plan, unclear database reset strategy, and no confirmed test-safe Supabase project.

## 17. Preliminary test case matrix

| ID | Module | Scenario | Preconditions | Expected result | Priority | Dependencies |
|---|---|---|---|---|---|---|
| E2E-001 | Auth | Unauthenticated visit to protected page | No session | Redirect to login; no protected data | P0 | Supabase dev |
| E2E-002 | Auth | Valid login and `/api/me` | Linked active employee | Session and exact employee/RBAC identity returned | P0 | Test account |
| E2E-003 | Auth | Invalid/blank credentials | Login page | Generic failure; no session | P0 | Auth provider |
| E2E-004 | Auth | Logout and back navigation | Signed-in user | Session cleared; protected API/page denied | P0 | Auth provider |
| E2E-005 | Linking | Issue/redeem invitation once | Authorized Founder/admin, unlinked employee | Link succeeds once; token cannot replay; audit has no secret | P0 | Email/token fixture |
| E2E-006 | Linking | Expired/revoked/wrong-user token | Token variants | Generic rejection; no link/write | P0 | Clock control |
| E2E-007 | RBAC | Cross-role page/API access | Accounts for each role | Allowed operations only; 401/403 otherwise | P0 | Approved role matrix |
| E2E-008 | RBAC | Founder/last-founder protection | Two founder scenarios | Protected role/self/last-founder constraints enforced | P0 | Disposable DB |
| E2E-009 | Employees | Create/edit/deactivate/reactivate employee | Authorized admin | Record, hierarchy and audit update; invalid duplicates rejected | P0 | DB fixture |
| E2E-010 | Departments | CRUD/head/status | Authorized admin | Department constraints and hierarchy update | P0 | DB fixture |
| E2E-011 | Tasks | Full workflow with comment | Manager/employee fixture | Stage/approval/privacy rules hold | P0 | Seed task |
| E2E-012 | Daily reports | Submit duplicate/invalid report | Employee | First valid report persists; invalid duplicate rejected | P1 | Date fixture |
| E2E-013 | Meetings | Action item converted to task | Authorized meeting participant | Linked task created once with correct actor/scope | P1 | Meeting fixture |
| E2E-014 | Attendance | Check-in/out/repeat | Active employee, current work date | Correct timestamps/status; repeat rejected | P0 | Clock/timezone |
| E2E-015 | Leave | Submit and approval stages | Workflow explicitly enabled | Balance/approvals/history/notifications correct | P0 | HR/Ops roles; otherwise mark blocked |
| E2E-016 | TDS | Separate login/session/logout | TDS-enabled staff | TDS session isolated from primary session | P0 | TDS fixture |
| E2E-017 | Sales | Lead/follow-up lifecycle | Sales role | Pipeline and follow-up persistence/authorization correct | P1 | Determine mock vs DB page |
| E2E-018 | Sales | Agreement expiry/renewal | Agreement fixture | 30-day expiry/renewal behavior correct | P1 | Date fixture |
| E2E-019 | Reports | XLSX/PDF export scope | Authorized report user | Valid download, correct data, no cross-scope rows | P1 | Browser download |
| E2E-020 | Assets | Assign/transfer/return/status | Asset admin and active holder | Current holder plus append-only history consistent | P1 | Disposable DB |
| E2E-021 | Projects | Create/review/member/status flow | Owner/reviewer fixtures | State transitions, owner/reviewer restrictions and activity correct | P1 | Disposable DB |
| E2E-022 | Media | Submit/publish/archive | Author and separate publisher | State machine and publisher separation enforced | P1 | Media roles |
| E2E-023 | Resilience | Network/API failure during mutation | Intercept request | Clear error; no duplicate/partial write | P1 | Playwright route mocking |
| E2E-024 | Security | Direct API mutation without auth/origin | No session/bad origin | Fixed safe denial; no data leakage | P0 | Request-security policy |
| E2E-025 | UX/a11y | Keyboard/mobile smoke | Browser matrix | Focus, labels, dialogs and responsive layout usable | P2 | axe/Playwright |

## 18. Information required before comprehensive E2E execution

1. Approved production role/permission/department-scope matrix and test personas.
2. A dedicated, disposable Supabase/PostgreSQL test project with confirmed migrations and reset/seed procedure.
3. Test-safe Supabase Auth accounts and confirmation/password-reset email strategy.
4. Decision on whether each mock/demo-backed page is in release scope or must be excluded.
5. Explicit status/acceptance criteria for locked leave, attendance correction, sales, and phased RBAC routes.
6. Expected API status-code and error-message contract.
7. Deployment/staging URL, CI secrets policy, browser support matrix, and timezone/business-calendar rules.
8. File upload/download policy and accessibility acceptance criteria.
9. Rate-limit, CSRF/origin, audit retention, and incident/logging requirements.
10. A test-runner decision and permission to add Playwright/configuration in a separate implementation change.

## Final summary

AWfisHub is a broad, security-sensitive internal operations platform built with Next.js, React, Prisma/PostgreSQL and Supabase Auth. Its strongest evidence is in the server-side auth/RBAC/domain logic, PostgreSQL migrations, constraints, audit/history design, and extensive unit/handler/database tests. Its main E2E gaps are the absence of a browser test harness, incomplete authoritative role/test-environment information, phased or locked workflows, and mock/demo-backed UI modules. Comprehensive E2E testing should begin with P0 identity and authorization tests against a disposable development database, followed by persisted operational workflows and only then presentation/demo modules.

## 19. Product, business logic, and information architecture discovery

### Scope and evidence limits

This section describes the navigation actually declared by `src/lib/navigation.ts`, the role-sensitive sidebar assembled in `src/components/layout/Sidebar.tsx`, the App Router pages under `src/app`, and visible page/component composition. Those sources do not establish a business case for every screen. “Intended purpose” below is the declared label/description or a conservative inference from page content. The code does not consistently map every card, button, field, or table column to permission metadata; exhaustive element-by-element UX evaluation requires running the product with test identities and inspecting each rendered state.

### Declared navigation hierarchy

The navigation registry contains many paths for which there is no corresponding App Router page. Such entries are included here because they are declared product IA, but they are not evidence of a working page. `Sidebar.tsx` separately composes role-sensitive variants and does not simply render this registry; therefore the two trees are materially inconsistent.

```text
Navigation registry (src/lib/navigation.ts)
├─ Overview
│  ├─ Main Dashboard → /
│  ├─ My Workspace → /workspace [no exact page; /workspaces exists]
│  ├─ My Tasks → /my-tasks
│  ├─ My Reports → /my-reports
│  └─ Notifications → /notifications
├─ Work Management
│  ├─ Education Overview → /education/overview
│  └─ Task Management → /tasks
├─ Organization
│  ├─ Employees → /employees
│  ├─ Departments → /departments
│  ├─ Teams → /teams [no exact page]
│  ├─ Designations → /designations [no exact page]
│  └─ Organization Hierarchy → /hierarchy
├─ Operations
│  ├─ Projects → /projects [no exact page; project APIs and /my-projects exist]
│  ├─ Workspaces → /workspaces
│  ├─ Task Handover → /task-handover [no exact page; marked frontend preview]
│  ├─ Meetings → /meetings
│  ├─ Daily Reports → /daily-reports
│  ├─ Attendance → /attendance
│  └─ Leave Management → /leave
├─ Department Workspaces [filtered list in registry hides several declared groups]
│  ├─ Media → dashboard, content calendar, production, creative requests,
│  │          campaigns, reports [no exact nested pages; /media is a single page]
│  ├─ Trainer → dashboard, faculty, batches, sessions, schedule, progress, reports
│  │            [no exact nested pages; /trainer is a component, not these routes]
│  ├─ Counselor → dashboard, CRM, enquiries, sessions, follow-ups,
│  │              applications, conversion, reports [no exact pages]
│  ├─ TeleCaller → dashboard, assignments, logs, follow-ups, leads,
│  │               performance, reports [only /telecaller page]
│  ├─ Technical Team → dashboard, development tasks, projects, bug tracking,
│  │                   documentation, releases, reports [some technical pages exist]
│  ├─ Sales Department → dashboard, visits, FDP/STP, agreements, leads,
│  │                    follow-ups, targets, performance, reports
│  │                    [some /sales pages exist; several child routes do not]
│  ├─ Interns → dashboard, tasks, reports, mentor, feedback, attendance, performance
│  │            [no exact nested pages]
│  └─ Operation Team → dashboard, tasks, resources, process, events, reports
│                      [no exact nested pages]
├─ Learning Management
│  ├─ Education Management → /education
│  ├─ LMS Dashboard → /learning/dashboard [catch-all page may handle; verify]
│  ├─ Programmes, Specializations, Courses, Batches, Faculty, Students,
│  │  Enrollment, Attendance, Assessments, Progress, Completion Reports
│  │  → /learning/* catch-all; route-level behavior needs verification
├─ Events & Network
│  ├─ Events → /events
│  ├─ Expos → /expos [no exact page]
│  ├─ Colleges → /colleges
│  └─ Experts Directory → /experts [no exact page]
└─ Administration
   ├─ Finance → /finance [no exact page; /accounts exists]
   ├─ Expense Claims → /expenses [no exact page]
   ├─ Physical Assets → /assets
   ├─ Documents → /documents
   ├─ Reports & Analytics → /reports
   └─ Settings → /settings
```

### Sidebar actually shown

The sidebar chooses among account-specific, admin, founder/director/operations, staff and demo-preview experiences via `useDashboardPresentation()`. The key discovered navigation items are:

```text
Common role sidebar
├─ Home (/)
├─ My Tasks (/my-tasks)
├─ My Attendance (/attendance)
├─ My Leave (/leave)
├─ Education Overview (/education/overview)
├─ Task Management (/tasks; leadership visibility condition)
├─ Employees (/employees)
├─ Organization Chart (/organization)
├─ Department Dashboard (/departments)
├─ LMS Dashboard (/learning/dashboard)
├─ FDP & STP (/fdp-sessions; chairperson condition)
├─ Workshops (/campaigns)
├─ Placement Drives (/placement-drives; chairperson condition)
├─ Events & Expos (/events)
├─ Assets (/assets; badge changes by role)
├─ Notifications (/notifications; unread badge)
└─ Settings & Roles (/settings)

Admin console variant
├─ Admin Dashboard (/) [duplicates Home, likely dashboard alias]
├─ Employee Access (/admin)
└─ System Settings (/settings)

Founder/business-pillar variant
├─ Education (/education/overview)
├─ Education Management (/education)
├─ Innovation (/innovation)
└─ AI IT Solutions (/tech)

Department workspace variant
├─ Media (/media)
├─ Sales (/sales)
├─ Technical Team (/technical/dashboard)
├─ Accounts (/accounts)
└─ HR (/hr)

Staff workspace variant
├─ Overview (/dashboard)
├─ My Profile (/my-profile)
├─ My Attendance (/attendance)
├─ My Leave (/leave)
├─ My Tasks (/my-tasks)
├─ My Projects (/my-projects)
├─ My Meetings (/meetings)
├─ My Documents (/documents)
├─ My Learning (/my-learning)
├─ My Reports (/my-reports)
└─ Notifications (/notifications)
```

`Sidebar.tsx` also declares Accounts subsections: Executive Overview, Department Budgets, Purchases & Costing, Employee Allowances, Rent Management, Expense Claims, Recurring Bills, Approvals, Reports, GST Repository, and TDS Filing. Their click behavior and whether each subsection has operational backing must be verified in the rendered Accounts workspace. The sidebar file has pre-existing user edits in this workspace; this report records only observed code and did not change that file.

### Module and responsibility map

| Parent / location | Intended purpose and information/actions | Roles and dependencies | Current status / product observations |
|---|---|---|---|
| Home `/` | Role-adapted overview; dashboard cards launch modules and show operational summaries. | Authenticated identities; `useDashboardPresentation`, `AppContext`, dashboard components. | Mixed. `page.tsx` selects Founder, Director, Operation Head, Team Lead, Faculty, Staff or Intern views. Founder pillar details import mock data. Role labels and fallback behavior need a single approved mapping. |
| Personal workspace (`/dashboard`, `/overview`, `/workspaces`) | Personal or org overview; tasks, profile, meetings, projects, reports, learning, notifications or department workspaces. | Employee and leadership roles; AppContext, AuthContext, feature APIs. | Overlapping locations. `/dashboard`, `/overview`, `/workspaces`, `/` and role-specific dashboards may compete as “home”. Sidebar labels point to different home destinations by variant. Consolidation opportunity. |
| People & organization (`/employees`, `/overall-employees`, `/departments`, `/organization`, `/hierarchy`) | Directory/profile, departments, reporting relationships, organizational chart. Inputs include employee and department properties; actions include edit, activate/deactivate, assign head/reporting. | HR/admin/leadership and scoped managers; employee/department/hierarchy APIs and RBAC. | Functional server APIs coexist with legacy/mock content and disabled “Add New Employee” affordance in `employees/page.tsx`. `/organization` and `/hierarchy` overlap as org visualization; `/overall-employees` may duplicate the directory. Teams/designations are in registry but have no pages. |
| Work management (`/tasks`, `/my-tasks`, `/task-handover`) | Create, assign, prioritize, progress, comment, review and complete work; personal and management views. | Employees, managers, directors; task APIs, departments, meetings/action items. | `/tasks` and `/my-tasks` share `TasksView`, which can be appropriate role-filtered views but risks duplicate navigation. Task handover is explicitly described as frontend preview and has no route. |
| Daily work reporting (`/daily-reports`, `/my-reports`) | Capture date, hours, deliverables, blockers and next plan; supervisors monitor submissions. | Employee and supervisors; DailyReport API, employee hierarchy, reports. | Separate submission and analytics routes may be reasonable, but `my-reports` composes generic `ReportsView`; clarify which report types and ownership it presents. |
| Meetings (`/meetings`) | Schedule/review meetings, participants and action items, optionally convert action items to tasks. | Meeting organizer/participants and permitted managers; meeting APIs, task API. | Page imports mock employee meeting data; API supports persisted entities. Avoid treating demo UI state as persistence until wired. |
| Attendance & leave (`/attendance`, `/leave`) | Check-in/out, balance, request leave, approvals/corrections. | Employees, HR, managers, operations; attendance/leave APIs and policy roles. | Two distinct modules share page-level context; leave workflow is phase-gated in docs/schema. HR dashboard also shows leave and attendance demos, duplicating operational responsibility. |
| Sales/CRM (`/sales/**`, `/colleges`, `/fdp-sessions`, `/open-market`, `/campaigns`) | College/customer records, contacts, leads, follow-ups, visits, agreements, FDP/STP, targets, performance and workshops. | Sales employees/directors, possibly education/program teams; sales APIs, college entities, department targets. | Some SalesView routes share one component; `/sales/team` and related pages may have repeated CRM sub-navigation. Legacy pages and mock CRM fixtures create parallel data models. `/campaigns` means workshops in sidebar but sales API also has campaigns implied by media nav. Rename/scope terms. |
| Learning (`/education`, `/education/overview`, `/learning/[...slug]`, `/my-learning`) | Catalogue/programmes, courses and learner-facing progress. | Education leadership, faculty/trainers, employees/students; catalogue/demo data and possibly LMS APIs. | Education management, overview and LMS catch-all overlap. `education/overview` imports founder pillar mock data. Learning navigation declares many detailed submodules without explicit pages; catch-all behavior and persistence are unclear. |
| Technical (`/tech`, `/technical/**`) | AI/IT solutions workspace; technical team, projects, documentation, reports, bugs/releases. | Technical staff and leadership; project/report/document components. | `/tech` “AI IT Solutions” and `/technical` team workspace are distinct labels but potentially overlapping scope. Technical dashboard imports several shared content panels also available on child routes; risk of duplicate functionality. |
| Media & podcast (`/media`, `/podcast`) | Content planning/production, ads/insights and podcast lifecycle. | Media role and separate approver/publisher; media/podcast APIs, external content URLs. | Sidebar registry proposes six nested pages, but actual route is largely a single media page with tabs/sections. Campaigns and reports overlap with Sales/Analytics. `AppContext` use on media and podcast pages merits checking against server API persistence. |
| Accounts/TDS (`/accounts`) | Finance workflow sections plus TDS filings, staff, deductees, responsibilities and history. | Accounts/TDS users and permitted administrators; separate TDS session, TDS APIs/schema. | Accounts sidebar includes many finance functions while only some backend entities are evident; GST, budgets, rent, bills and expense claims may be preview-only. One route combines broad finance with separately authenticated TDS, a security/ownership boundary worth reconsidering. |
| Assets (`/assets`) | Inventory, category, assignment/custody and maintenance. Information includes tags, category, serial, status, holder, dates, notes. | Asset admins, department custodians, employees; assets APIs and append-only history. | Real domain/API surface exists, while navigation labels alternate “Assets”, “Physical Assets” and “My Assets”; clarify whether same inventory with scoped view or distinct feature. |
| Projects (`/my-projects`, `/technical/projects`, declared `/projects`) | Propose, review, staff, transition and track projects. | Owners, reviewers, members, technical/department leadership; project APIs and department/employee links. | Backend and schema exist, but declared `/projects` route is missing. “My Projects” and Technical Projects may be scoped views of one model; prevent separate lists and divergent workflow. |
| Reports (`/reports`, `/my-reports`, `/technical/reports`, sales/department report declarations) | Analytics, exports, performance/operational reporting. | Role and scope-specific audiences; reporting APIs, source modules, xlsx/jsPDF. | Several separate report destinations and embedded dashboard metrics may duplicate concepts. Need report catalogue, data ownership, filter/column definitions, export permissions. |
| HR (`/hr`) | Recruitment, onboarding, attendance, leave, employee docs, appraisal, offboarding, notices. | HR and possibly employee/manager roles; current `HRDashboard` local/demo state. | Component explicitly labels demo/sample data, no file upload, and fiction; overlaps Employee, Attendance, Leave, Documents, Settings. Do not expose as authoritative HR records. Split operational HR transactions from prototype widgets or centralize ownership. |
| Documents (`/documents`) | Document register/library. | Employees/HR/technical, depending on document type; current document page and technical docs components. | HR component says filenames/metadata only and no secure file storage. `/documents`, HR document register and Technical Documentation overlap; define document classes, storage owner, access and retention. |
| Notifications (`/notifications`) | In-app reminders and updates. | All users, recipient scoped; notifications API/context. | Unread count appears in sidebar and Navbar; duplicate affordances are acceptable if consistent. Verify source-of-truth and notification generation across tasks, agreements, leave and meetings. |
| Settings/RBAC (`/settings`, `/admin`, `/account-management`) | Preferences, role administration, employee access linking and system settings. | Founder/admin, with constrained elevated directors; RBAC and linking APIs. | `/settings` mixes application preferences and “Roles”; `/admin` employee access and `/account-management` overlap. Separate personal preferences from security administration and account lifecycle. |
| Events/placements (`/events`, `/placement-drives`, declared `/expos`) | Event planning, expos and placement drives. | Education/sales/leadership; page and placement components. | Events and expos may be overlapping event types; placement is a distinct recruiting outcome. `/expos` declared but missing. Define shared event model vs specialized workflows. |
| Telecaller/counsellor/trainer/intern (`/telecaller`, `/counselor` component, `/trainer` component, `/interns/*` declarations) | Role-specific operational work: calls/leads, student enquiry/admissions, training delivery, intern tasks/attendance/feedback. | Named specialist role families. | Many sidebar destinations are absent as pages; trainer/counsellor dashboards have demo data/presentation patterns. Sales follow-ups, telecaller follow-ups and counselor follow-ups are potentially three owners for similar follow-up concepts. Clarify entity boundaries and avoid parallel CRM records. |

### Page, tab, card, field, column, and control discovery

The repo contains too many repeated controls for a reliable exhaustive field inventory from search snippets alone; the concrete artifact-level findings below identify source-backed patterns and the inventory procedure needed for test design.

- **Page composition verified:** `src/app/page.tsx` dispatches among role-specific dashboards; `/sales` route family composes shared `SalesView`; technical routes compose `Technical*Content`; `/reports` and `/my-reports` share `ReportsView`; task routes share `TasksView`; accounts combines KPI, finance workflow and TDS components; media combines management sections, ad campaigns and insights.
- **Tabs/sections verified:** `src/components/hr/HRDashboard.tsx` contains employee, recruitment, onboarding, attendance, leave, document, appraisal, offboarding and notice sections, plus forms and approve/decline/edit controls. `src/components/trainer/TrainerDashboard.tsx` has dashboard tabs, trainer detail tabs, workload/session metrics and trainer table columns. Media has a `MediaTab` type and multiple sections. Accounts defines 11 sidebar sections listed above.
- **Form/input inventory families:** login/password and account linking; employee and department management; task and comment entry; daily report; meeting/participants/action items; attendance/leave; sales lead/follow-up/visit/FDP/agreement; TDS enrollment/record/responsibility; asset/category/custody; project/review/member; media/podcast; HR demo forms. Exact labels, requiredness, validation and duplicate behavior are component-specific and should be captured from each live rendered form plus handler schema.
- **Table/data display evidence:** trainer table columns are Trainer, Active batches, Sessions, Open work, Workload, Status. HR employee table shows Name, Employee ID, Designation, Department. Other tables/cards are defined inline across page components and change with role/state; a static text extraction is not a trustworthy complete inventory.
- **Interactive controls verified:** dialogs and side panels, add/edit/save/cancel, approve/decline, view/download, navigation cards, KPI click-throughs, tabs, filters, role-sensitive links, task state controls, and notification badges. Some disabled controls explicitly communicate missing administrator authentication; HR controls mutate demo records.
- **Roles by module:** exact use is not consistently declared next to controls. Use `useDashboardPresentation`, `AuthContext`, server `requirePermission`/`authorizeActor` and RBAC migration grants as evidence for each individual control. Do not infer authorization from visibility.

For comprehensive downstream E2E planning, create a route-by-route rendered inventory with one record per visible element: route, role, parent, label, purpose, data fields, action, API/domain dependency, permission, state outcomes, duplicate location, and evidence link. The present report calls out architectural contradictions but does not claim every inline JSX field/control has been manually enumerated.

### Cross-module business and data relationships

```text
Employee identity + RBAC
├─ authorizes pages and APIs
├─ scopes employees, departments, hierarchy and admin/account linking
├─ assigns/owns tasks, reports, meetings, projects, media and assets
├─ drives attendance, leave, approvals, notifications and audit history
└─ gates TDS access through a separate session/access model

Department
├─ scopes employees, grants, tasks, sales targets, projects and assets
├─ owns hierarchy/head relationships and reporting views
└─ contributes to dashboards and analytics

College / customer relationship
├─ contacts → visits → leads/follow-ups → agreements/renewals
├─ FDP/STP sessions and potential campaign/workshop activity
└─ sales targets/performance and reports

Task and meeting
└─ meeting action item → task → comments/status/progress → reports/notifications

Learning / education
├─ programmes/catalogue → courses/batches/faculty/students (partly unclear)
├─ sessions/attendance/progress/completion (declared IA; persistence unclear)
└─ feeds education dashboards, trainer views and placement/events
```

Verified shared data models include Employee, Department, Task, Meeting, College/contacts/visits/agreements/leads/follow-ups, SalesTarget, Attendance, LeaveRequest, Notification, TDS entities, Asset, Project, MediaItem and Podcast. Cross-module links must be asserted for identity, actor, department scope, audit/history and notification recipients.

### Product opportunities and recommendations (not implemented)

1. **Unify source-of-truth navigation.** Derive the visible sidebar from the route registry and a permission-aware product map; remove or clearly mark dead destinations. Presently navigation registry, sidebar, actual route tree and README disagree.
2. **Choose one home/workspace model.** Clarify `/`, `/dashboard`, `/overview`, `/workspaces` and `My Workspace`; define role landing and one consistent return-home destination.
3. **Consolidate people structure.** Decide whether `/employees`, `/overall-employees`, `/organization` and `/hierarchy` are directory, global view, org chart and hierarchy editor; label and link them distinctly or merge redundant views. Add Teams/Designations only if they have real ownership, schema and workflow.
4. **Separate personal and management work.** Keep `/my-tasks` and `/tasks` as clearly named personal vs team queues, share one workflow/data model, and remove the Task Handover preview from operational navigation until it has a supported lifecycle.
5. **Establish module ownership for workflows.** Attendance/leave should have one authoritative workflow; remove duplicate demo approval surfaces from HR. Define whether HR is a real staff system or a prototype; its current demo wording conflicts with enterprise records elsewhere.
6. **Rationalize Sales and follow-up concepts.** Establish lead/customer ownership and a common follow-up activity model across Sales, TeleCaller and Counselor; distinguish college partnership CRM from student-admissions CRM. Align “campaigns” across sales/media/workshops.
7. **Clarify learning IA.** Decide which concepts are courses, programmes, batches, sessions and education leadership; make catch-all routes resolve deliberately and hide unimplemented nav links. Connect faculty/trainer/student data to an authoritative model before exposing progress/attendance.
8. **Split Accounts by data sensitivity and maturity.** Separate TDS access/session from general Accounts if it has distinct auth and roles. Mark finance/GST/expense sections as preview until persistence, approvals and document storage exist.
9. **Make documents a governed capability.** Reconcile employee documents, HR register and technical documentation; define secure file storage, metadata, classification, retention and role-based access before collecting sensitive files.
10. **Clarify Projects and Technical work.** Use one project portfolio with scoped views; distinguish project work from tasks, bugs and releases, and place `/projects` only when backed by the intended page.
11. **Reduce dashboard duplication.** Prefer a small set of role-relevant KPIs with clear time window, data source and drill-down; avoid duplicating full module tables and mock figures on home dashboards.
12. **Improve forms and tables.** For each workflow retain fields needed for decisions/audit, use progressive disclosure for uncommon metadata, mark required/optional values, validate at server boundary, avoid duplicating derived fields (e.g. expiry dates if calculated), and expose row actions only when permitted. Column selection should favor identity, status, owner, due date and next action; sensitive notes/documents require scoped display.
13. **Make status/action ownership explicit.** Give each state machine a named owner, allowed transitions, reason/comment requirements, notification target and audit event. This is especially important for leave, attendance corrections, media publishing, project review and agreement renewal.
14. **Add genuine missing capabilities only after confirming business need.** Candidates implied by IA but lacking route/model evidence include Teams/Designations, expense claims/budget workflows, secure document storage, explicit expos/experts, trainer/counselor subflows, and email delivery. Treat these as discovery questions, not assumed requirements.

### Unclear responsibilities and test implications

- `/accounts` and `/hr` each display leave/attendance or employee-related information while core modules own their APIs; tests must identify whether these are summaries or competing write paths.
- `/media` and `/podcast` can share content workflows but use distinct models and approval rules; test separation and navigation terminology.
- Task, daily report, meeting action item and project activity all represent work/progress; establish what should be a task versus action item versus project audit event.
- Sales college data, Colleges directory, visits, leads and agreements need a canonical entity and de-duplication rules.
- Navigation descriptions call several routes dashboards/management pages when only one catch-all or no page exists. A 404, silent catch-all, redirect or preview should be explicitly expected per URL.
- For every user-visible button/card, the test oracle must verify meaningful effect or disabled/help state; visible UI is not proof of persisted behavior.
