# Member 2 – Module Audit (HR, Leave, Sales, College, LMS, Events, Assets)

**Audit date:** 2026-12-04
**Author role:** Member 2 – Business Modules and Frontend Integration
**Mode:** Read-only. No source, schema, migration, seed, SQL, database, or external-service changes. No database rows or environment values were read.
**Status:** Awaiting review. Nothing below is an approved contract.
**Revision 2 (2026-12-04):** Updated for the *Member 2 Independent Development* brief. Changes:
- New scope added: HR management, employee documents, attendance corrections and late tracking, leave balances, LMS content/submissions/student self-access, event registrations, asset maintenance.
- New sections: §6A Required Validations, §10A Testing Requirements, §2A Baseline Checks.
- Dependencies reframed for independent development (§10). Member 2 builds against documented local adapters and does not wait on Member 1.

**Inputs reused:** [docs/backend-audit/LOCAL_DATABASE_INSPECTION.md](../backend-audit/LOCAL_DATABASE_INSPECTION.md) (DB-level findings are referenced, not repeated).
**Not found:** `CLAUDE.md` and `docs/database/` do not exist in the repository.
**Update (later on 2026-12-04):** Member 1's planning documents have since appeared, untracked, at the repo root: `DATABASE_ARCHITECTURE.md`, `POSTGRESQL_SCHEMA_PROPOSAL.md`, `EXISTING_MODEL_MAPPING.md`, `ENTITY_RELATIONSHIP_DIAGRAM.md` and `MIGRATION_SEQUENCE.md`. They propose LMS, event and asset tables. [MEMBER_2_API_CONTRACTS.md](./MEMBER_2_API_CONTRACTS.md) §13 reconciles this audit's §7 with them.

---

## 1. Executive Summary

1. **No module page calls its backend.** Prisma-backed routes exist for attendance, leave, daily reports, notifications and six sales endpoints, but **no frontend code calls any of them**. The only frontend `fetch` callers are Employees, Departments, Tasks and TDS.
2. **Two parallel data models exist.** For attendance, leave, sales and daily reports, the UI's TypeScript types, enums and workflows differ from the Prisma models, which are older. Swapping in the API is not enough: each module needs a mapping decision and, in most cases, schema changes.
3. **LMS, Events, Assets and most HR features have no Prisma models and no APIs.** HR features here means recruitment, onboarding, performance, offboarding, announcements and documents. Member 1's [POSTGRESQL_SCHEMA_PROPOSAL.md](../../POSTGRESQL_SCHEMA_PROPOSAL.md) proposes tables for LMS, events, assets and documents, but nothing for those HR features. Member 2 will build them behind repository interfaces with clearly marked local fixtures (§10) until the real tables exist.
4. **No server-side identity exists outside TDS.** Every route in scope trusts IDs from the request body or query (`employeeId`, `approvedById`, `reviewedById`, `conductedById`). None of the agreed Employee rules is enforced on the server.
5. **Two role vocabularies exist.** The UI uses `CHAIRPERSON, DIRECTOR, OPERATION_HEAD, TEAM_LEAD, FACULTY, STAFF, INTERN` ([roles.ts](../../src/data/constants/roles.ts#L12)). The DB uses `FOUNDER, DIRECTOR, MANAGER, EMPLOYEE, SALES_DIRECTOR, SALES_EMPLOYEE` ([schema L37](../../prisma/schema.prisma#L37)). Authorization cannot be specified until Member 1 settles one model.
6. **No test framework or Zod is installed.** `package.json` has no `test` script, there are no `*.test.*`/`*.spec.*` files, and `zod` is not a dependency even though the brief requires it. Both need a `package.json` change (§10A).
7. **The baseline is red before any Member 2 change** (§2A): `tsc` reports 79 errors and lint reports 78 problems. Self-reviews must compare against this baseline.

---

## 2. Existing Functionality Inventory

| Module | UI entry points | Current data source | Prisma API exists? | UI → API wired? |
|---|---|---|---|---|
| HR management | [app/hr/page.tsx](../../src/app/hr/page.tsx) → [HRDashboard.tsx](../../src/components/hr/HRDashboard.tsx) (1,130 lines). Ten features: employees, recruitment, onboarding, attendance, leave, documents, performance, offboarding, announcements, HR reports ([L74-L85](../../src/components/hr/HRDashboard.tsx#L74)). | **Component-local `SEED_*` arrays** ([L87-L121](../../src/components/hr/HRDashboard.tsx#L87)) that reset on reload; demo names do not match `MOCK_EMPLOYEES`. Attendance and leave panels also read the `localStorage` libraries. | No. `Employee` exists (Member 1's Employee APIs). No model exists for candidates, onboarding, reviews, offboarding or announcements. | No |
| Employee documents | [app/documents/page.tsx](../../src/app/documents/page.tsx), HRDashboard "Employee Documents" | AppContext `MOCK_DOCUMENTS` (`DocumentRecord`: 9 categories, classification incl. "Chairperson Confidential" ([types/index.ts:549](../../src/types/index.ts#L549))). Uploads are mock (file name only). Staff upload categories are limited by [employeeAccess.ts:21](../../src/lib/employeeAccess.ts#L21). | None. Member 1 proposes `documents` + `document_versions` with private Storage keys. | No |
| Attendance | [app/attendance/page.tsx](../../src/app/attendance/page.tsx), [HRDashboard.tsx](../../src/components/hr/HRDashboard.tsx) | Browser `localStorage` via [lib/attendance.ts](../../src/lib/attendance.ts#L9) | Yes: `/api/attendance` | No |
| Leave | [app/leave/page.tsx](../../src/app/leave/page.tsx), HRDashboard, [PaidLeaveBalance.tsx](../../src/components/leave/PaidLeaveBalance.tsx) | `localStorage` via [lib/leave.ts](../../src/lib/leave.ts#L18); [MOCK_LEAVE_HISTORY](../../src/data/mock/leave-history.ts#L11) in employee/department views; hardcoded leaves in [HRDashboard.tsx:106](../../src/components/hr/HRDashboard.tsx#L106) | Yes: `/api/leave` | No |
| Daily reports | [app/daily-reports/page.tsx](../../src/app/daily-reports/page.tsx) | AppContext state from `MOCK_DAILY_REPORTS` | Yes: `/api/daily-reports` | No |
| HR notifications | [app/notifications/page.tsx](../../src/app/notifications/page.tsx) | AppContext state from `MOCK_NOTIFICATIONS` | Yes: `/api/notifications` | No |
| Sales (visits, FDP, tie-ups, clients/leads, agreements, follow-ups, analytics) | `/sales/*` → [SalesView.tsx](../../src/modules/crm/SalesView.tsx) + [modules/crm/*](../../src/modules/crm/) | [data/mock/salesCRM.ts](../../src/data/mock/salesCRM.ts); visit documents read to base64 `dataUrl` in memory ([visitDocuments.ts](../../src/modules/crm/visitDocuments.ts)) | Partially: 6 routes | No |
| Sales nav without pages | `/sales/follow-ups`, `/sales/targets`, `/sales/reports` ([navigation.ts:125-128](../../src/lib/navigation.ts#L125)) | Fall through to the catch-all placeholder [ModulePage](../../src/app/%5B...slug%5D/page.tsx) | — | — |
| College directory | [app/colleges/page.tsx](../../src/app/colleges/page.tsx) | AppContext `MOCK_COLLEGES` ([data/mock/crm.ts:110](../../src/data/mock/crm.ts#L110)). This is a third college shape, separate from `salesCRM.mockColleges` | `/api/sales/colleges` (GET/POST only) | No |
| LMS | `/learning/*` → [LearningManagement.tsx](../../src/components/learning/LearningManagement.tsx) (2,111 lines), [ProgrammeCatalogue](../../src/components/learning/ProgrammeCatalogue.tsx), [TrainerDashboard](../../src/components/trainer/TrainerDashboard.tsx), [app/education/page.tsx](../../src/app/education/page.tsx), [my-learning](../../src/app/my-learning/page.tsx), [FacultyDashboard](../../src/components/dashboard/FacultyDashboard.tsx) | [lib/lms-demo-data.ts](../../src/lib/lms-demo-data.ts), [lib/course-catalogue.ts](../../src/lib/course-catalogue.ts), and separately [data/mock/education.ts](../../src/data/mock/education.ts) via AppContext | None | No |
| Events | [app/events/page.tsx](../../src/app/events/page.tsx) (read-only view) | AppContext `MOCK_EVENTS` (read-only state, no setter) | None | No |
| Assets | [app/assets/page.tsx](../../src/app/assets/page.tsx); employee profile | AppContext `MOCK_ASSETS`, mutated by `assignAsset`/`returnAsset` ([AppContext.tsx:993-1030](../../src/context/AppContext.tsx#L993)); [employees/page.tsx:147](../../src/app/employees/page.tsx#L147) reads `MOCK_ASSETS` directly | None | No |
| Placement drives / counsellor / telecaller | [placement-drives](../../src/app/placement-drives/page.tsx), [counselor/*](../../src/components/counselor/), [telecaller](../../src/app/telecaller/page.tsx) | Mock only | None | — |

> The placement, counsellor and telecaller modules are **outside my assigned scope** but sit next to LMS and Sales. Before anyone builds them, Member 1 needs to confirm who owns them.

### Business rules currently implemented (client-side only)

- **Attendance** ([lib/attendance.ts](../../src/lib/attendance.ts)):
  - One record per employee per local date.
  - Check-out requires a check-in and is allowed only once ([L108-L120](../../src/lib/attendance.ts#L108)).
  - Times are stored as display strings such as "09:05 AM".
  - **Rule violation:** for non-STAFF roles, the attendance switch can remove today's own record ([attendance/page.tsx:103-113](../../src/app/attendance/page.tsx#L103)).
- **Leave** ([lib/leave.ts](../../src/lib/leave.ts)):
  - Types are `Weekly Off | Paid Leave | Unpaid Leave | Half Day`.
  - Statuses are `Pending | Approved | Declined | Cancelled`.
  - A Half Day is a single date with a `First Half`/`Second Half` portion.
  - Paid leave is 16 days a year, starts after a 6-month probation from joining, and is pro-rated in half-days during the eligibility year ([L299-L371](../../src/lib/leave.ts#L299)).
  - The employee can cancel only their own `Pending` request ([leave/page.tsx:178-188](../../src/app/leave/page.tsx#L178)).
  - Approve/Decline happens in HRDashboard ([L811-L812](../../src/components/hr/HRDashboard.tsx#L811)).
- **Agreements:** the API computes `EXPIRED`/`EXPIRING_SOON` (30 days) at read time and does not persist it ([agreements/route.ts:13-35](../../src/app/api/sales/agreements/route.ts#L13)).
- **Assets:** the Chairperson sees the full inventory and assigns/returns. Others see only their own assets and can only "Initiate Return" (→ `Return Pending`) ([assets/page.tsx:33-35,187](../../src/app/assets/page.tsx#L33)). Each assignment and return is recorded in a custody history.
- **LMS:** a faculty member sees only assigned batches ([education/page.tsx:34](../../src/app/education/page.tsx#L34)). Student attendance is a simulated ±% adjustment, not per-session records ([AppContext.tsx:979](../../src/context/AppContext.tsx#L979)).

---

## 2A. Baseline Checks (run 2026-12-04 on branch `backend_kshitij` @ `6d62248`, before any Member 2 code change)

| Check | Command | Result | Cause | In Member 2 files? |
|---|---|---|---|---|
| Type check | `npx tsc --noEmit` | **FAIL: 79 errors** (26 × TS2307, 44 × TS2339, 5 × TS2551, 2 × TS2353, 2 × TS7006) | (a) `cn`, `@base-ui/react` and `class-variance-authority` are in `package.json` but **not installed** in `node_modules` (affects `src/components/ui/*`, `src/lib/utils.ts`). (b) The **generated Prisma client is stale**: it has no TDS models, so the TDS routes and `tds-auth.ts` fail. | **No.** All errors are in TDS routes, `components/ui/*` and `lib/utils.ts`. |
| Lint | `npm run lint` | **FAIL: 78 problems** | Mostly `no-explicit-any`, unused variables, unescaped entities | **Yes, pre-existing**, in 9 files: `api/daily-reports/route.ts`, `education/page.tsx`, `LearningManagement.tsx`, `TrainerDashboard.tsx`, `crm/CollegeProfile.tsx`, `crm/FDPSessions.tsx`, `crm/FollowUps.tsx`, `crm/InterestedClients.tsx`, `crm/Tieups.tsx` |

Likely local fixes are `npm install` (restores the declared packages) and `npx prisma generate` (rebuilds the client from the existing schema; no DB access). **Neither was run** because this audit is read-only. Both need the user's go-ahead before Phase 3.

**Phase 3.0 setup (user-approved, 2026-12-04, branch `backend/member-2-modules`):**

| Step | Result |
|---|---|
| `npm install` | OK. The 3 missing packages are installed. The lockfile change is metadata only (newer npm dropped `"peer": true` flags; no version changes). npm reports 12 known vulnerabilities in existing dependencies; left untouched. |
| `npx prisma generate` | OK. Client v6.19.3 regenerated, no DB access. The upgrade banner was ignored, since the version is pinned. |
| Add `zod@^4.6.7` (dependency), `vitest@^4.1.12` (devDependency) | OK. Vitest 5 was **rejected**: its peer `@types/node ≥22` conflicts with the project's `@types/node ^20`, and the shared typings were not changed. Vitest 4 supports `^20`. |
| `test` / `test:watch` scripts, [vitest.config.ts](../../vitest.config.ts) (`@` alias, Node env, `src/**/*.test.ts`) | OK. `npx vitest run --passWithNoTests` exits 0 (no tests yet). |
| **New baseline** | `npx tsc --noEmit`: **0 errors** (was 79). `npm run lint`: **78 problems** (unchanged, all pre-existing). |

---

## 3. Existing API Route Inventory (Member 2 scope)

None of these routes has authentication or authorization. All return a generic 500 for any error.

| Route | Methods | Models | Defects found (beyond missing auth) |
|---|---|---|---|
| [/api/attendance](../../src/app/api/attendance/route.ts) | GET, POST (`type: CHECK_IN \| CHECK_OUT`) | Attendance, Employee | Date is **hardcoded `2026-11-25`** (L7, L34). A repeated `CHECK_IN` **overwrites** `checkInTime` (L60-63), so a submitted record can be edited. `CHECK_OUT` without a check-in throws a 500, and repeated check-outs overwrite. If computed hours are ≤ 0, `workHours` falls back to 8.5. Default location strings differ between the route and the schema. |
| [/api/leave](../../src/app/api/leave/route.ts) | GET, POST, PATCH | LeaveRequest, Employee, Notification | `leaveNumber` comes from `count()+1` with a hardcoded year, which can produce duplicates under concurrency or deletion (L34-35). `totalDays` is trusted from the client. Dates, ranges and overlaps are not validated. There is no balance check or deduction, although the README claims one. PATCH accepts **any status from anyone**, including self-approval. `approvedAt` is set for every status. There is no `CANCELLED` path. Notification links point to `/attendance`, not `/leave`. |
| [/api/daily-reports](../../src/app/api/daily-reports/route.ts) | GET, POST (upsert), PATCH (review) | DailyReport, Employee, Notification | The upsert lets an already **REVIEWED** report be overwritten and reset to SUBMITTED. The reviewer ID is client-supplied, and nothing checks that the reviewer is the employee's manager. GET returns missing submitters for all departments. |
| [/api/notifications](../../src/app/api/notifications/route.ts) | GET, POST, PATCH | Notification | Without `recipientId`, GET returns everyone's notifications. **PATCH marks every notification in the DB as read** (L29-32). POST lets any caller notify anyone. |
| [/api/sales/colleges](../../src/app/api/sales/colleges/route.ts) | GET, POST | College (+ all relations) | GET includes every relation, with no pagination. The derived `code` (first 4 letters of the name) can collide with the unique `code` and produce a 500. There is no GET by id, PUT or DELETE. |
| [/api/sales/visits](../../src/app/api/sales/visits/route.ts) | GET, POST | CollegeVisit, CollegeContact | `visitedById` comes from the body. The contact upsert is not in a transaction. There is no PUT or DELETE. |
| [/api/sales/fdp](../../src/app/api/sales/fdp/route.ts) | GET, POST | FDPSession | The duration default (4.0) differs from the schema default (3.0). There is no PUT or DELETE. |
| [/api/sales/agreements](../../src/app/api/sales/agreements/route.ts) | GET, POST, PUT | CollegeAgreement | `expiryDate` is trusted from the client and not derived from `signingDate + validityMonths`. PUT allows any status. |
| [/api/sales/leads](../../src/app/api/sales/leads/route.ts) | GET, POST, PUT | SalesLead, SalesFollowup, Notification | The stage is not validated against the pipeline. `conductedById` comes from the body. The follow-up write is outside a transaction. There is no DELETE. |
| [/api/sales/performance](../../src/app/api/sales/performance/route.ts) | GET | All sales models, Employee | Aggregates the full tables in memory and returns full Employee rows, including the `password` column through `include: { employee: true }` on targets and `visitedBy: true`. |
| [/api/reports](../../src/app/api/reports/route.ts) | GET | Includes Attendance, LeaveRequest, CollegeVisit, CollegeAgreement | Shared reporting route. **Ownership needs confirmation** (see §9). |

> **Security note for Member 1:** several includes (`visitedBy: true`, `assignedTo: true`, `employee: true`, `reviewedBy: true`, `approvedBy: true`) return the full `Employee` row, including `password`. The fix is Member 1's: either a shared safe-select helper or removing the column with Auth. Member 2 routes should use explicit `select`s from now on.

---

## 4. Prisma Model Dependencies

| Module | Models used | Owner of change |
|---|---|---|
| Attendance | `Attendance` ([L546](../../prisma/schema.prisma#L546)), `Employee` | Member 1 |
| Leave | `LeaveRequest` ([L565](../../prisma/schema.prisma#L565)), `Employee.leaveBalance*` ([L54-56](../../prisma/schema.prisma#L54)), `Notification` | Member 1 |
| Daily reports | `DailyReport` ([L279](../../prisma/schema.prisma#L279)), `Notification` | Member 1 |
| Sales / College | `College` ([L361](../../prisma/schema.prisma#L361)), `CollegeContact`, `CollegeVisit`, `FDPSession`, `CollegeAgreement`, `SalesLead`, `SalesFollowup`, `SalesTarget` ([L361-L540](../../prisma/schema.prisma#L361)); `Department`; `TdsFiling.deducteeCollegeId` references `College` | Member 1 |
| LMS | **None exist** | Member 1 (new) |
| Events | **None exist** | Member 1 (new) |
| Assets | **None exist** | Member 1 (new) |
| Cross-cutting | `Employee` (identity, manager/director links, `role`, `departmentId`), `AuditLog` (never written to) | Member 1 |

`College` is also referenced by TDS (Member 1's module). Any change to `College` must keep the `TdsClientDeductee` relation intact.

---

## 5. Missing Endpoint Requirements (draft, to become contracts in Milestone 2)

The paths below are proposals for discussion. They follow the existing `/api/<module>` convention. Each is labelled **[schema OK]** if it can be built on the current schema or **[needs schema]** if it is blocked.

### HR and Attendance
- `POST /api/attendance/check-in` and `POST /api/attendance/check-out` for the caller only, with the date computed on the server. Both reject repeats. **[schema OK]** Business timezone still to be confirmed.
- `GET /api/attendance/me?from&to` for own history. **[schema OK]**
- `GET /api/attendance?date&departmentId` for the team or department roster, scoped by role. **[schema OK]**
- Attendance correction or regularisation by HR/manager, if wanted. **[needs schema]** Requires correction metadata or an audit trail. Business rule not yet defined.

### Leave
- `POST /api/leave` (caller is the applicant). **[needs schema]** The UI types, half-day portion and Weekly Off do not exist in the schema.
- `GET /api/leave/me` and `GET /api/leave/pending-approvals`. **[schema OK]** once role/hierarchy rules are fixed.
- `POST /api/leave/{id}/cancel` for the owner while `PENDING` only. **[needs schema]** `CANCELLED` status is missing.
- `POST /api/leave/{id}/approve` and `POST /api/leave/{id}/decline` for the approver, never the applicant. **[schema OK]** Who the approver is must be confirmed.
- `GET /api/leave/balance/me` for paid-leave entitlement. **[needs schema / decision]** The current columns (casual 12 / sick 10 / privilege 15) do not match the UI rule (16 paid days after probation).

### Daily reports
- Split the current upsert into create and an edit allowed only while not reviewed (or allowed after `CHANGES_REQUESTED`). Add a review endpoint restricted to the manager. **[schema OK]**

### Notifications
- `GET /api/notifications/me`, `PATCH /api/notifications/{id}/read` and `PATCH /api/notifications/me/read-all`. Remove public POST and replace it with a server-side `notify()` helper. **[schema OK]** The helper's location needs agreement, because it may be a Member 1 shared utility.

### Sales and College
- Colleges: `GET /{id}`, `PUT /{id}`, archive. **[schema OK for basics]** UI fields are missing (see §7).
- College contacts: `GET/POST /api/sales/colleges/{id}/contacts`, `PUT/DELETE /contacts/{id}`, plus a primary-contact rule. **[schema OK]**
- Visits: `GET /{id}`, `PUT /{id}`, document upload. **[needs schema / Storage]**
- FDP: `GET /{id}`, `PUT /{id}`, status transitions. **[needs schema]** The UI's FDP is a proposal pipeline.
- Tie-ups: full CRUD. **[needs schema]** No model exists.
- Agreements: `GET /{id}`, renew, terminate, history, document upload. **[needs schema]**
- Follow-ups: `GET /api/sales/follow-ups` plus CRUD and status changes, linked to visit, FDP, tie-up, client or agreement. **[needs schema]** `SalesFollowup` only links to a lead.
- Leads / interested clients: `GET /{id}`, DELETE/archive, and a separate `POST /leads/{id}/followups`. **[mostly schema OK]**
- Targets: `GET/POST/PUT /api/sales/targets`. **[schema OK, plus uniqueness constraint]**
- Performance and reports: scoped by role, using DB aggregation. **[schema OK]**

### LMS — all **[needs schema]**
Programmes, (specializations), courses, batches, faculty assignment, students, enrollments, session attendance, assessments, results, progress. CRUD and list endpoints per entity, with faculty access limited to assigned batches.

### Events — **[needs schema]**
Events CRUD, participant/department registration, lead capture counts. Expense fields must be restricted.

### Assets — **[needs schema]**
Inventory CRUD, `POST /assets/{id}/assign`, `POST /assets/{id}/return-request` (employee), `POST /assets/{id}/return` (admin), `GET /assets/me`, custody history.

---

## 6. Frontend Mock Data Dependencies

Do not remove any of these until the replacement API is tested.

| Mock source | Consumers | Replace with |
|---|---|---|
| `localStorage` `officehub.attendance.records.v1` ([lib/attendance.ts:9](../../src/lib/attendance.ts#L9)) | attendance page, HRDashboard | Attendance API |
| `localStorage` `officehub.leave.requests.v1` ([lib/leave.ts:18](../../src/lib/leave.ts#L18)) | leave page, HRDashboard, PaidLeaveBalance | Leave API |
| `MOCK_LEAVE_HISTORY` ([leave-history.ts:11](../../src/data/mock/leave-history.ts#L11)) | [employees/page.tsx:126](../../src/app/employees/page.tsx#L126), [departments/page.tsx:73](../../src/app/departments/page.tsx#L73) | Leave API. These pages belong to Member 1's Employee area, so coordinate first. |
| Hardcoded leave rows ([HRDashboard.tsx:106](../../src/components/hr/HRDashboard.tsx#L106)) | HRDashboard | Leave API |
| `MOCK_DAILY_REPORTS` ([tasks.ts:596](../../src/data/mock/tasks.ts#L596)) via AppContext | daily-reports page | Daily report API |
| `MOCK_NOTIFICATIONS` ([operations.ts:185](../../src/data/mock/operations.ts#L185)) via AppContext | notifications page, navbar | Notification API |
| `mockColleges`, `mockCollegeVisits`, `mockFDPSessions`, `mockTieups`, `mockInterestedClients`, `mockAgreements`, `mockSalesFollowUps` ([salesCRM.ts](../../src/data/mock/salesCRM.ts#L242)) | all of [modules/crm/*](../../src/modules/crm/) | Sales APIs |
| `MOCK_CRM_LEADS`, `MOCK_COLLEGES` ([crm.ts](../../src/data/mock/crm.ts)) via AppContext | colleges page, dashboards | Sales/College APIs |
| `MOCK_EMPLOYEES` imported directly in [SalesView.tsx:34](../../src/modules/crm/SalesView.tsx#L34) | sales team views | Employee API (Member 1) |
| `demoBatches/Students/Faculty/Assessments/TrainerSessions/PlacementApplications` ([lms-demo-data.ts](../../src/lib/lms-demo-data.ts)), `courseCatalogue` ([course-catalogue.ts](../../src/lib/course-catalogue.ts#L20)) | LearningManagement, TrainerDashboard, ProgrammeCatalogue | LMS APIs |
| `MOCK_COURSES/BATCHES/STUDENTS` ([education.ts](../../src/data/mock/education.ts)) via AppContext | education page, FacultyDashboard, my-learning | LMS APIs. This is a **second, incompatible LMS model**: courses are an enum `Capsule \| CDAC \| C3RIHub \| MindlyftAI`. |
| `MOCK_EVENTS` ([operations.ts:168](../../src/data/mock/operations.ts#L168)) | events page | Events API |
| `MOCK_ASSETS` ([financeAssets.ts:3](../../src/data/mock/financeAssets.ts#L3)) | assets page, [employees/page.tsx:147](../../src/app/employees/page.tsx#L147) | Assets API |

**Identity caveat:** mock and UI employee IDs (`currentEmployee.id` from `MOCK_EMPLOYEES`) are not DB `Employee.id` UUIDs. Integration depends on Member 1 replacing the AppContext/AuthContext persona switcher with a real session.

---

## 6A. Required Validations

**Applies to all endpoints:**
- Validate every query and body with **Zod**. Use `.strict()` to reject unknown keys.
- Trim strings and enforce maximum lengths.
- Use enum membership checks.
- Business dates must be real calendar dates in `YYYY-MM-DD`.
- Pagination `limit` must be ≤ 100.
- Money is a decimal string with 2 decimal places, ≥ 0 (never `Float`).
- Validate email and phone formats.
- **Never accept an actor ID or role** (`employeeId`, `approvedById`, `visitedById`, …): the actor comes from the session.
- **Do not assume every ID is a UUID.** `Employee.employeeId` and `leaveNumber` are business identifiers. Validate DB primary keys as non-empty strings ≤ 64 until the PostgreSQL ID strategy is final.

| Module | Validations required (✗ = missing in current code) |
|---|---|
| Attendance | ✗ Date is computed on the server in company timezone (currently hardcoded). ✗ One check-in per employee per day; reject repeats instead of overwriting. ✗ Check-out only after check-in, only once, and `checkOut > checkIn`. ✗ Late status from an approved threshold. Correction request: date in the past and within an allowed window, reason required, plausible requested times, at most one pending request per date. |
| Leave | ✗ Type in the approved list. ✗ `startDate ≤ endDate`. ✗ Back-dating window. ✗ Half-day means a single date with a portion. ✗ Reason length. ✗ No overlap with own PENDING or APPROVED leave. ✗ Sufficient balance for paid types. ✗ Decisions only from PENDING; cancel only own PENDING. ✗ Rejection reason required. ✗ Approver ≠ applicant and the approver is in scope. ✗ `totalDays` computed on the server. |
| Daily reports | Hours 0–24. ✗ Date not in the future. ✗ One per day (exists as a DB unique). ✗ Edits only before review. ✗ Reviewer in scope and ≠ owner. |
| HR / documents | File type allowlist (e.g. PDF/JPG/PNG/DOCX) and size limit (value to approve). Category allowlist per role (rule already exists in `employeeAccess.ts`). Classification is required, and confidential classes are restricted. No public URLs. |
| Sales | ✗ Stage enum; `LOST` requires `lostReason`. ✗ Deal value ≥ 0, as a decimal. ✗ Assignee is an active employee in scope. ✗ `nextFollowupDate ≥ followupDate`. ✗ Target `month` 1–12, sane `year`, targets ≥ 0, unique per scope and period. ✗ Email and phone format. |
| College | ✗ Case- and whitespace-insensitive unique name. ✗ Unique code, never derived from the name (it can collide today). ✗ Website URL. ✗ At most one primary contact per college. ✗ No duplicate contact per college (same email or phone). ✗ Visit date sanity. ✗ Agreement expiry derived on the server; validity 1–120 months. |
| LMS | Unique programme, specialization and course codes. Batch `start ≤ end`; capacity ≥ 1. Enrollment unique per student and batch, and ≤ capacity. No duplicate active faculty assignment. Attendance only for enrolled students and sessions of that batch. Score 0..maxScore. Submissions only while open, with a late flag after the due date. Progress 0–100. |
| Events | `end ≥ start`. Registration unique per event and participant, closed when the event is full, completed or cancelled. Status transitions follow an allowed graph. |
| Assets | Unique asset tag and serial number. Assign only when `AVAILABLE`. Return closes the open assignment. Condition enum. Maintenance dates are consistent (`completed ≥ started`). Purchase value is a decimal. |

---

## 7. Required Database Changes for Member 1

Each item states the requirement and its source. Items marked **(confirm)** are inferred from UI prototypes and need business confirmation before Member 1 models them. I am not asserting them as requirements.

### 7.1 Attendance
- A1: Calendar date type and timezone convention for `date`. Today it is a `String`. Already flagged in the DB inspection.
- A2: Correction audit for HR edits (who, when, why), if HR may correct records. **(confirm)**
- A3: Consistent default `location`. The schema says "Headquarters / MindLyft Campus" and the API says "MindLyft HQ Campus".

### 7.2 Leave — UI and schema conflict, needs a business decision first
- L1: Leave types. UI: `Weekly Off, Paid Leave, Unpaid Leave, Half Day`. DB: `CASUAL, SICK, PRIVILEGE, UNPAID`. **(confirm the authoritative policy)**
- L2: Add a `CANCELLED` status, plus `cancelledAt`, and probably `cancelledById`. **Required by the agreed Employee rule.** Also align `Declined` (UI) with `REJECTED` (DB).
- L3: Half-day support: a `portion` field (`FIRST_HALF`/`SECOND_HALF`). `totalDays` is already a `Float`.
- L4: Balance model. The UI rule is 16 paid days a year after 6-month probation, pro-rated. The DB has three fixed columns on `Employee`. Choose between computing the balance (no column) and a per-year balance/ledger table. **(confirm)**
- L5: A collision-safe `leaveNumber` (sequence or DB default), not `count()+1`.
- L6: An index on `(employeeId, startDate)` for overlap checks.

### 7.3 Daily reports
- D1: No change required for the basic workflow. JSON-in-string columns are already flagged in the DB inspection.

### 7.4 Sales / College — the UI is richer than the schema
- S1: `College`: `affiliation`, `principalName`, `studentStrength`, `assignedSalespersonId` → Employee, `workshopStatus`. **(confirm)** TPO can map to `CollegeContact` with a role or designation.
- S2: `CollegeVisit`: `requirements`, `followUpOwnerId`, `materialsTaken`, a team-members relation (many-to-many Employee), and documents (relation to a Storage-backed document table). Visit outcome enums need aligning: the UI has 7 values, the DB has 5.
- S3: `FDPSession`: the UI treats FDP as a **proposal pipeline** (`proposedDate`, `actualDate`, `proposedOffering`, `expectedParticipants`, statuses `Not Started → Approved/Rejected`). The DB treats it as a **conducted session** (`participantsCount`, `certificatesIssuedCount`, `PLANNED/ONGOING/COMPLETED`). The team must decide between one model with both phases or two models. **(confirm)**
- S4: **New `Tieup` / partnership model**: partnershipType, the discussion → signed → active → expired lifecycle, scope, validity dates. **(confirm)** It could instead be merged into `CollegeAgreement`.
- S5: `CollegeAgreement`: `title`, `referenceNumber` (unique), `effectiveDate`, `assignedEmployeeId`, an optional `tieupId`, statuses `Draft … Terminated`, and an **agreement history** table. The UI types differ from the DB's.
- S6: Generalised follow-ups. The UI links them to Visit, FDP, Tie-up, Client or Agreement and gives them `priority` and `status` (`Pending/Completed/Rescheduled/Overdue`). `SalesFollowup` links only to `SalesLead` and has no status. Options: polymorphic `relatedType` + `relatedId`, or nullable FKs per type.
- S7: `SalesLead`: `orgType`, `location`, `requirementDetails`, multi-select `interestedServices`, `competitorInfo`. Stage names must align: UI `Won` vs DB `CONVERTED`, UI `New` vs DB `NEW_LEAD`.
- S8: `SalesTarget`: unique `(employeeId, month, year)` and `(departmentId, month, year)`. Already flagged.
- S9: `CollegeContact`: at most one primary contact per college. Already flagged.
- S10: Money fields as Decimal. Already flagged.

### 7.5 LMS — new models (all **(confirm)**; derived from [lms-demo-data.ts](../../src/lib/lms-demo-data.ts), [course-catalogue.ts](../../src/lib/course-catalogue.ts), [types/index.ts:416-459](../../src/types/index.ts#L416))
- `Provider` (MindLyftAI, …) → `Programme` → `Course` (slug, curriculum modules). `/learning/specializations` currently **redirects to courses** ([learning page](../../src/app/learning/%5B...slug%5D/page.tsx#L11)), so a `Specialization` entity is **not defined by any existing code**. The business must define it before it is modelled.
- `Batch` (course, dates, capacity, delivery mode, status, schedule).
- `BatchFaculty` (assignment of faculty to batches).
- `Faculty`: decide whether this is a role on `Employee` or a separate entity.
- `Student`: decide the relationship to `College` and whether students are login users. This affects Supabase Auth.
- `Enrollment` (student × batch, status).
- `LearningSession` (scheduled class) and `StudentAttendance` (session × student). Today attendance is only a percentage.
- `Assessment` (batch, due date, status) and `AssessmentResult` (student score, evaluation state).
- Progress: stored or derived. **(confirm)**
- Placement applications and rounds exist in the demo data, but placement is **not in my scope list**. Ownership needs confirming.

### 7.6 Events — new models (**(confirm)**; derived from `CompanyEvent` [types/index.ts:461](../../src/types/index.ts#L461))
- `Event`: name, type, date, venue, organizer (internal Employee or external name/org), boothDetails, status, lead counters, and an **expense reference restricted to Chairperson**.
- `EventDepartment` and/or `EventParticipant` (Employee × Event, role). The UI tracks participating *departments*, not individuals. The participant requirement needs confirming.
- Link to sales leads captured at an event, if wanted.

### 7.7 Assets — new models (**(confirm)**; derived from `CompanyAsset` [types/index.ts:489](../../src/types/index.ts#L489))
- `Asset`: name, category (8 values, including software licences and email accounts), unique serialNumber, purchaseRef, purchaseValue (**restricted**), condition, status (`Available/Assigned/In Use/Return Pending/Returned`), current holder FK.
- `AssetAssignment` (custody history): asset, employee, issueDate, expectedReturnDate, actualReturnDate, issuedBy, receivedBy.

### 7.8a Revision 2 additions (new brief scope; reconciled with [POSTGRESQL_SCHEMA_PROPOSAL.md](../../POSTGRESQL_SCHEMA_PROPOSAL.md))

| Area | Requirement (source: new brief) | In Member 1's proposal? | Model need |
|---|---|---|---|
| HR documents | Employee document workflows | Yes: `documents`, `document_versions` (private Storage key) | Use as proposed. Add employee-subject link and classification values. |
| HR recruitment, onboarding, performance, offboarding, announcements | "HR dashboard data / employee HR workflows" | **No** | New models only if confirmed in scope (Q11). The UI shapes are in [HRDashboard.tsx:55-63](../../src/components/hr/HRDashboard.tsx#L55). |
| Attendance correction requests | "if required by existing business rules" | No | `attendance_correction_requests` (attendance/date, requested in/out, reason, status, decided by/at). **Only if the rule is confirmed (Q3).** No existing code implements corrections. |
| Late tracking | Late arrival tracking | `attendance.status` exists | Needs an approved shift start and grace period (config, not schema) |
| Monthly summaries | Monthly attendance summaries | — | Computed by query; no table |
| Leave balances | Maintain balance correctly | Yes: optional `leave_balances` | Use the ledger if the policy is approved (Q1) |
| Leave approval history | Preserve approval history | Partly (approver fields only) | `leave_request_events` (append-only), or rely on `audit_logs` |
| LMS course content | Course modules, learning resources | No (only `student_progress` with a "unit reference") | `course_modules` (course, order, title), `learning_resources` (module, type, Storage key or URL) |
| LMS submissions | Assessment submissions | No (results only) | `assessment_submissions` (assessment, student, submitted_at, Storage key, late flag) |
| LMS grades | Grades | Results with a score only | Grade derived from the score via an approved grading scale (config) |
| Students' own records | Students access their own learning records | `students` has no `auth_user_id` | `students.auth_user_id` (nullable, unique) if students log in (Q7) |
| Event categories and registrations | Event categories, registrations | `events.type`, `event_participants` | `event_categories` (or a fixed enum); registration status, capacity and `registered_at` on participants |
| Asset categories | Asset categories | `assets.category` (text) | `asset_categories` table or a fixed enum |
| Asset maintenance | Maintenance records | **No** | `asset_maintenance` (asset, type, description, vendor, cost decimal, started/completed dates, recorded by) |

### 7.8 Cross-cutting (Member 1 owned)
- X1: One role model reconciling UI and DB roles, plus how "HR", "Faculty" and "Sales" capabilities are expressed (role, department or permission).
- X2: A document/Storage model for visit docs, agreement PDFs and FDP proposals.
- X3: A shared `AuditLog` write helper for approvals, asset custody and attendance corrections.

---

## 8. Authorization Requirements

**Dependencies on Member 1's interfaces** (names to be agreed):
- `getSessionEmployee(request)`, which returns the verified employee or throws a 401.
- `requirePermission(employee, module, action)`, which throws a 403.
- Hierarchy helpers: `isManagerOf`, `isInDepartmentScope`.
- A safe employee `select` constant.

All Member 2 routes will derive the actor from the session and ignore actor IDs in the body.

| Module | Rule | Notes |
|---|---|---|
| Attendance | Employee may check in or out **only for self, only today**. The record cannot be edited once created. Check-out happens at most once and only after check-in. | Agreed rule. The current API and the non-STAFF UI switch both violate it. |
| Attendance | Viewing others: manager sees their reports, director sees their division, HR/Chairperson see all. | **(confirm)** scoping |
| Leave | Employee applies only for self and can cancel **only own PENDING** requests. | Agreed rule. |
| Leave | Approve/reject: never on one's own request. The approver is the reporting manager, the director or HR. | **(confirm)** The current code notifies manager → director, while the UI approves from the HR dashboard. |
| Leave | Applicant data shown to approvers must be limited to what they need. | |
| Daily reports | Submit or edit own report only. Only the reporting manager (or someone above) reviews. | **(confirm)** whether edits are allowed after review |
| Notifications | Read and mark-read only one's own notifications. Notifications are created only by the server. | |
| Sales | Executive: own visits, leads and follow-ups, plus colleges they are assigned to. Sales manager/director: whole department. Chairperson: everything. Revenue and targets are restricted to managers and above. | **(confirm)** |
| College | Who can create, edit and archive colleges and contacts. | **(confirm)** |
| LMS | Faculty: **only assigned batches** for attendance, assessments and results. LMS admin: everything. Student self-access is out of scope until student auth is defined. | The assigned-batch restriction comes from the brief. |
| Events | Expense fields visible only to the Chairperson (UI [events/page.tsx:374,521](../../src/app/events/page.tsx#L374)). | |
| Assets | Admin/Chairperson assigns and completes returns. An employee sees only own assets and can only request a return. `purchaseValue` is visible only to the Chairperson. | Mirrors the current UI. |
| HR (rev. 2) | HR sees authorized employees' HR records (attendance, leave, documents). Managers see only their permitted department(s). Employees see only their own records. **No duplicate Employee model:** HR reads `Employee` through a safe projection (no `password`, no other confidential fields). | Per new brief |
| Attendance (rev. 2) | Employees: own records. **HR:** authorized employees. **Managers:** permitted departmental attendance. | Per new brief |
| Leave (rev. 2) | **HR and authorized managers** approve or reject. This resolves part of Q2; the exact manager scope is still needed. | Per new brief |
| Documents | Private Storage; access through short-lived signed URLs after a server check. "Chairperson Confidential" is restricted as in the UI today. Uploads are limited to the categories allowed for the uploader's role. | |
| LMS (rev. 2) | **Students** read only their own enrollments, attendance, submissions, results and progress. This requires student identity (Q7). | Per new brief |

---

## 9. Potential Conflicts

1. **Role vocabularies** (§1.5): UI and DB roles differ. This blocks all authorization work. Member 1 decides.
2. **Persona switcher vs real session:** AppContext defaults to the CHAIRPERSON mock user, and AuthContext stores an employee in `localStorage`. Frontend integration cannot complete until Member 1 ships auth.
3. **Shared pages:** [employees/page.tsx](../../src/app/employees/page.tsx) and [departments/page.tsx](../../src/app/departments/page.tsx) (Member 1) consume leave history and assets mocks. Swapping them requires agreement with Member 1.
4. **`/api/reports`:** reads my modules' tables. Ownership is unconfirmed.
5. **`/api/notifications`:** a cross-module utility. Ownership is unconfirmed, and I need a server `notify()` helper.
6. **AppContext:** Member 2 modules read from and mutate the global context ([AppContext.tsx](../../src/context/AppContext.tsx)). Is it shared global state? Removing collections from it touches a shared file.
7. **`College` ↔ TDS:** TDS (Member 1) has an FK to `College`. Any College refactor must keep it.
8. **Duplicate mock models:** three college shapes (Prisma, `CollegePartner`, `CollegeProfile`), two LMS models (`education.ts` vs `lms-demo-data.ts`), and two lead shapes (`CRMLead` vs `InterestedClient`). The team must choose one canonical UI model per entity before integration.
9. **Destructive seed:** [prisma/seed.ts](../../prisma/seed.ts) deletes module data. It must not be run against shared or company data. Member 1 owns any new seed.
10. **File storage:** visit documents are base64 `dataUrl`s in memory. Persisting them needs Supabase Storage (Member 1's configuration).
11. **No test tooling:** adding Jest/Vitest/Playwright changes `package.json`, which is shared. Agree with Member 1 first.
12. **Git branch:** the brief requires `backend/member-2-modules`, but the current branch is `backend_kshitij` (rev. 2 audit was made at `6d62248`). That branch does not exist locally or on the remote yet.
13. **Required packages are missing:** Zod (required by the brief) and a test runner both need `package.json`/lockfile changes, which the brief says to avoid "unnecessarily". These are necessary, and are covered in §10A.
14. **Development identity without a second auth system:** until Member 1's Supabase helper exists, Member 2 code calls a single `getActor()` adapter (§10). Its development implementation must be **disabled in production** (`NODE_ENV === 'production'` → always 401) so it can never become a hidden login.

---

## 10. Independent Development Approach and Implementation Order (rev. 2)

### 10.1 How Member 2 works without waiting on Member 1

| Concern | Approach | Production safety |
|---|---|---|
| Identity / RBAC | Every Member 2 route calls one adapter, `getActor(req)`, which returns `{ employeeId, role, departmentIds, permissions }`. Once Member 1's Supabase helper exists, the adapter delegates to it. Until then, a **dev-only** implementation resolves a DB employee from a development header. Permissions are mapped from `Employee.role` in one documented table. | The dev implementation runs only when `NODE_ENV !== 'production'` **and** an explicit dev flag is set; otherwise it returns 401. It has no passwords, sessions or tokens, so it is **not a second auth system**. |
| Models that exist | Prisma repositories on the current models: Attendance, LeaveRequest, DailyReport, Notification, AuditLog, and all sales/college models | Real integration |
| Models that are missing (LMS, events, assets, HR extras, documents) | A repository **interface** per module, plus an in-memory **fixture** implementation for development and tests | Responses carry `x-data-source: fixture`. The fixture repository refuses to load in production. Documented as **not** a database integration. |
| Status vocabularies | `LeaveRequest.status`/`leaveType` and the sales statuses are **plain `String` columns**. New values (e.g. leave `CANCELLED`) are validated in Zod with no schema change. | Values documented for Member 1 to adopt as constraints later |
| History | Approval, cancellation, correction and custody events are written to the existing, unused **`AuditLog`** model | Real integration |
| Fields that truly need a schema change | Leave half-day portion, attendance correction requests, asset maintenance, LMS content tables, etc. | Kept in fixtures or behind flags and listed in §7 / §7.8a. **No Prisma migration will be generated.** |

New code lives in a new module-owned folder (proposed `src/server/<module>/`: `schemas.ts` (Zod), `service.ts` (rules), `repository.ts`, route handlers kept thin). Shared files, AppContext and layouts are edited only where frontend integration needs it.

### 10.2 Order (follows the brief's roadmap)

| Phase | Work | Uses | Remaining external dependency |
|---|---|---|---|
| 3.0 | Tooling: restore `node_modules` (`npm install`), `npx prisma generate`, add `zod` + `vitest`, create branch `backend/member-2-modules`, actor adapter, error/response helpers | — | **User approval** (changes `package.json`/lockfile) |
| 3.1 | **Attendance**: check-in/out, history, daily roster, monthly summary, working minutes, late status (if a threshold is given) | Prisma `Attendance` | Company timezone (Q3); corrections only if Q4 confirms the rule |
| 3.2 | **Leave**: apply, overlap/date checks, cancel pending, approve/reject (HR + authorized managers), history via AuditLog, **computed** balance | Prisma `LeaveRequest`, `AuditLog` | Leave policy (Q1). Half-day portion needs a field (§7.2 L3). `Employee.leaveBalance*` are `Int`, so they can't hold half days; compute the balance instead. |
| 3.3 | **HR**: HR dashboard aggregates and HR reports over attendance/leave/headcount; HR notifications; employee documents (metadata via fixture until Storage) | Prisma + fixture | Scope of recruitment/onboarding/etc. (Q11); Storage |
| 4 | **Sales & College** on the existing 8 models: leads, assignment, follow-ups, pipeline, targets (computed achievements), revenue (decimal-safe), reports; colleges, contacts, primary contact, visits, FDP, agreements | Prisma | Q5, Q6 for the richer UI-only features |
| 5 | **LMS** (programmes → courses → batches → students/faculty → enrollment → attendance → assessments → results → progress) | Fixture repository shaped like Member 1's §7 tables | Real tables; student identity (Q7) |
| 6 | **Events, Assets** (incl. registrations, maintenance) | Fixture repository | Real tables |
| 7 | Frontend integration per module; mock data removed only after its API passes tests | — | Real login session to replace the persona switcher |
| 8–9 | Security and regression passes; Render build | — | Supabase/Render access (user-authorized only) |

---

## 10A. Testing Requirements

**Current state:** there are no tests and no runner (§1.6). The baseline type check and lint already fail (§2A).

**Proposed minimal tooling** (needs approval; changes `package.json`):
- `zod` (dependency), required by the brief.
- `vitest` (devDependency) for unit and route-handler tests.

No browser test tool for now. Frontend checks use a written manual checklist until Phase 8, when Playwright can be proposed.

**Test layers:**
1. **Unit:** pure rules such as dates/timezone, working minutes, leave day counting, overlap, balance, status transitions, scope filters, money arithmetic.
2. **Route handler:** call the exported `GET`/`POST` functions with `new Request(...)`, a fake actor and fake repositories. No network, no database.
3. **Integration (optional):** against a **throw-away local SQLite file** only, never `prisma/dev.db` and never Supabase. Creating that file needs `prisma db push` to a temp path, so it needs explicit user approval first.

**Minimum matrix for every endpoint:**
- 401 with no actor.
- 403 with the wrong permission.
- 404 for an out-of-scope record.
- 400 for invalid input (unknown key, bad date, bad enum).
- 409 for an illegal state or a duplicate.
- The happy path.
- The response contains no sensitive fields (e.g. no `password`).

| Module | Required cases (brief + audit findings) |
|---|---|
| HR | Employee visibility by role; HR vs manager vs employee scope; department restriction; validation; no confidential fields in responses |
| Attendance | Check-in; check-out; duplicate check-in → 409 (record unchanged); check-out without check-in / twice → 409; own history; monthly summary; **timezone boundary** (an instant late in UTC that is already the next day in company time); late status |
| Leave | Create; `start > end` → 400; overlap → 409; approve; reject (reason required); **self-approval → 403**; cancel own pending; cancel approved → 409; cancel someone else's → 404; balance after approve/cancel; history written |
| Sales | Lead create; assignment (manager only); follow-up create (atomic lead update); stage update incl. `LOST` requires reason; target calculation (computed achievements, decimal money); **access to another executive's lead → 404** |
| College | Create; duplicate name (case/space-insensitive) → 409; contact CRUD; single primary contact; visit + follow-up records |
| LMS | Programme and course create; batch allocation within capacity; faculty assignment; enrollment unique; attendance only for enrolled students; assessment; result calculation; progress; **faculty on an unassigned batch → 404**; student sees only own records |
| Events | Create; registration (unique, capacity, closed states); participant management; status transitions |
| Assets | Create; assign only when available; return closes assignment; availability; history preserved; employee sees only own assets |
| Frontend | For each page: loading, API error, empty, validation, success, unauthorized, data refresh after mutation, and regression of existing UI |

**Self-review gate per module:**
- No new `tsc` or lint errors in touched files compared with §2A.
- All module tests executed and passing.
- The diff contains only module files.
- Results are reported exactly as run.

---

## 11. Open Questions for Review

1. **Leave policy:** UI (Weekly Off / Paid 16 days after probation / Unpaid / Half Day) or DB (Casual 12 / Sick 10 / Privilege 15)?
2. ~~Who approves leave?~~ The brief answers this: HR and authorized managers. Still open: is a manager limited to direct reports or to the department?
3. Company timezone and late threshold (shift start + grace period).
4. Are attendance correction requests an existing business rule? (The brief says "if required by existing business rules"; no current code implements them.) Can employees edit a daily report after review?
5. FDP: proposal pipeline, conducted session, or both?
6. Should tie-ups be separate from agreements?
7. What is an LMS "Specialization"? Do students log in? (Needed for student self-access.)
8. Events: individual participants, departments, or both? Who may register?
9. Who owns `/api/reports`, `/api/notifications`, placement drives, counsellor and telecaller?
10. ~~Where are the database planning documents?~~ Resolved: they are at the repo root (`DATABASE_ARCHITECTURE.md` etc.). `docs/database/` does not exist.
11. **HR scope:** recruitment, onboarding, performance, offboarding and announcements exist only as demo UI. Should they get backends (new models), or stay out of scope?
12. Document uploads: allowed file types and maximum size.
13. **Tooling approval:** may Member 2 run `npm install` and `npx prisma generate`, add `zod` + `vitest`, and create branch `backend/member-2-modules`?
