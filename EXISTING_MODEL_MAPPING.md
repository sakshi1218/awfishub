# Existing Model and API Mapping

**Verified against current repository:** 2026-12-04. Planning document only.

Current source: [Prisma schema](../../prisma/schema.prisma), [API route tree](../../src/app/api), [prior read-only audit](../backend-audit/LOCAL_DATABASE_INSPECTION.md). The prior audit is referenced for detailed field directives; this document rechecks the present branch and reports the verified current counts.

## 1. Current inventory

- 28 Prisma models; no Prisma enums.
- SQLite provider, `String` UUID-style IDs via Prisma `uuid()`, string-valued status/role fields, and one checked-in SQLite migration file.
- 32 `route.ts` API files and 60 exported HTTP method declarations.
- No separate Prisma service layer located beyond the Prisma singleton and TDS auth helper.
- One local seed script; it starts with broad deletes. Do not run it against shared/production data.

## 2. Existing models: fields, relations, and disposition

Field types below are the current Prisma types, not proposed PostgreSQL types. `?` is nullable; relation properties are identified after scalar fields. Existing defaults and indexes are recorded in the source schema and the linked audit inventory. Reuse means a migration candidate, not an instruction to copy the schema unchanged.

| Existing model | Existing scalar fields and constraints | Existing relationships | Proposed disposition |
|---|---|---|---|
| `Department` | `id String PK`; `name String unique`; `code String unique`; `description String?`; `headOfDepartmentId String?`; `isActive Boolean`; `createdAt/updatedAt DateTime` | employees, tasks, sales targets. `headOfDepartmentId` currently has no relation/FK. | Reuse/modify; add explicit head relation, stable status/deactivation semantics. |
| `Employee` | `id String PK`; `employeeId String unique`; `name String`; `email String unique`; `password String` (legacy default must not be carried forward); `phone/avatarUrl String?`; `designation/role String`; `departmentId String?`; `reportingManagerId/reportingDirectorId String?`; `joiningDate DateTime`; `status String`; `responsibilities String?`; three leave-balance `Int`s; timestamps | Department; two self-reporting relations; assigned/created tasks, comments, reports/reviewed reports, hosted meetings/participation/action items, sales visits/FDP/leads/follow-ups/targets, attendance, leave/approvals, notifications, audit, TDS relations. | Reuse/modify; remove password storage; add Supabase `auth_user_id`; normalize role, designation and department membership. |
| `ReportingHistory` | `id String PK`; `employeeId String`; prior/new manager/director IDs `String?`; `changeDate DateTime`; `reason String?`; `changedById String?` | No Prisma relations/FKs despite employee-like IDs. | Reuse/modify; add validated employee FKs and history/actor policy. |
| `TdsCredential` | `id String PK`; `employeeId String unique`; `passwordHash String?`; `setupTokenHash String? unique`; `setupTokenExpiresAt DateTime?`; `failedLoginAttempts Int`; `lockedUntil DateTime?`; timestamps | One-to-one Employee, cascade delete. | Retire or retain only for a specifically approved transitional purpose; do not migrate TDS password auth blindly. |
| `TdsSession` | `id String PK`; `employeeId String`; `tokenHash String unique`; `expiresAt/createdAt DateTime`; index employee+expiry | Employee one-to-many, cascade. | Usually retire with custom login; decide session revocation and transition. |
| `TdsAccess` | `id String PK`; `employeeId String unique`; `permission String`; `grantedById String`; timestamps | Employee grantee and grantor (grantor delete restricted). | Replace global access representation with standard RBAC/permissions if approved; preserve equivalent access grants. |
| `TdsFiling` | `id String PK`; deductee name/key/category/reference; employee/college deductee IDs; PAN/TAN; financial year/quarter/return type; revision/correction reason/correction ID; `tdsAmount Float`; status/due/filing/acknowledgement; assignee and responsibility fields; creator/updater IDs; timestamps | Optional Employee/College deductee, self correction chain, optional assignee, required creator/updater; status and assignment histories. Composite unique over deductee category/key/year/quarter/type/revision; several indexes. | Preserve/modify; use exact decimal money, verify sensitive data controls and correction uniqueness. |
| `TdsStatusHistory` | `id String PK`; `filingId/actorId String`; action/from/to status/details; createdAt | Filing cascade; Employee actor restrict. | Preserve as append-only history; index by filing/time. |
| `TdsAssignmentHistory` | `id String PK`; `filingId String`; assigned/former assignee IDs nullable; actor ID; from/to status; remarks; createdAt | Filing cascade; optional Employee assignees set null; actor restrict. | Preserve as append-only history. |
| `Task` | `id String PK`; `taskId String unique`; title/description; optional department; required assigner and assignee; priority; start/deadline; status/progress; approval status/comments; completion; timestamps | Department set null; Employee assigner/assignee currently cascade; attachments/comments; optional converted action item. | Reuse/modify; decide project association, multiple assignees, ownership and delete retention. |
| `TaskAttachment` | `id String PK`; task ID; file name/URL/size; uploader ID; createdAt | Task cascade. Uploader has no Employee FK. | Reuse/modify; replace permanent URL with private storage key; add uploader FK. |
| `TaskComment` | `id String PK`; task/author IDs; content; createdAt | Task and Employee, both cascade. | Reuse; review historical retention/deletion behavior. |
| `DailyReport` | `id String PK`; employee ID; `reportDate String`; tasks worked/completed/pending `String`; hours `Float`; description/challenges/plan; attachments `String?`; status/review fields; timestamps; unique employee+reportDate | Employee cascade; optional reviewer set null. Task lists and attachments are JSON-like strings. | Reuse/modify; use `date`, normalized task links/attachment rows or validated JSONB. |
| `Meeting` | `id String PK`; title/type/agenda; scheduledAt; duration; location/link; host ID; status/notes/decisions; timestamps | Employee host; participant and action-item rows. | Reuse; standardize timestamps/status, avoid deleting history when employee leaves. |
| `MeetingParticipant` | `id String PK`; meeting/employee IDs; attendance status/notes; unique meeting+employee | Meeting and Employee, cascade. | Reuse as many-to-many join; review cascade policy. |
| `MeetingActionItem` | `id String PK`; meeting/title; assignee; deadline/status; nullable unique convertedTaskId; timestamps | Meeting and Employee, cascade; optional Task set null. | Reuse; retain one-to-one task conversion relation. |
| `College` | `id String PK`; name unique; nullable unique code; state/city/address/website; tier/type/status/notes; timestamps | contacts, visits, FDP, agreements, leads, TDS filings. | Reuse; normalize/case review and preserve sales relationships. |
| `CollegeContact` | `id String PK`; college ID; name/designation/phone/email; department optional; primary flag; timestamps | College cascade; no limit on primary contacts. | Reuse; add approved uniqueness rule for primary contacts. |
| `CollegeVisit` | `id String PK`; college/employee IDs; visit date/contact details; purpose/discussion; outcome/interest; optional follow-up; photo/docs string; status; timestamps | College and visiting Employee, cascade. | Reuse/modify; use private document references and valid date/time types. |
| `FDPSession` | `id String PK`; college; topic/date; trainer name/optional trainer employee; participant count; duration `Float`; attendance/photo strings; feedback/certificates/status; timestamps | College cascade; optional Employee trainer set null. | Reuse/modify; replace denormalized attendance/docs as appropriate. |
| `CollegeAgreement` | `id String PK`; college; agreement type; signing/expiry dates; validity; signatories; status/document URL/renewal/notes; timestamps | College cascade. | Reuse/modify; private storage key, review expiry/status derivation. |
| `SalesLead` | `id String PK`; optional college; client/contact/phone/email/service; source; optional assignee; interest; estimated value `Float`; stage/lost reason; interaction/follow-up dates; notes; timestamps | Optional College/Employee set null; follow-ups. | Reuse/modify; exact decimal currency and stage validation. |
| `SalesFollowup` | `id String PK`; lead/employee IDs; follow-up date/type/summary/outcome/next date; createdAt | Lead and Employee, cascade. | Reuse; review history retention and actor source. |
| `SalesTarget` | `id String PK`; optional employee/department; month/year; target/achieved visits/FDPs/agreements; target/achieved revenue `Float`; timestamps | optional Employee/Department set null; no period uniqueness. | Reuse/modify; fixed-precision money and unique scope+period. |
| `Attendance` | `id String PK`; employee; `date String`; optional check-in/out; status; optional workHours `Float`; notes/location; timestamps; unique employee+date | Employee cascade. | Reuse/modify; date-only value, timezone and attendance rules need agreement. |
| `LeaveRequest` | `id String PK`; leave number unique; employee; type/start/end; `totalDays Float`; reason/status; optional approver/time/rejection; timestamps | Employee cascade; approver set null. | Reuse/modify; enforce dates, decimal/whole-day policy, approval authorization. |
| `Notification` | `id String PK`; recipient; title/message/type/link; read flag; createdAt | Employee recipient cascade. | Reuse/modify; recipient-only read/update scopes and retention/indexes. |
| `AuditLog` | `id String PK`; optional user; action/entity/entityId/details/IP; createdAt | optional Employee set null; no declared indexes. | Preserve concept; define immutable event schema and actual write coverage. |

For exact current default expressions, all field-level relation directives, and every declared index, see [the verified local inspection inventory](../backend-audit/LOCAL_DATABASE_INSPECTION.md#5-model-fields-and-relationships).

## 3. Current API route dependencies (32 files)

The current API review found 60 exported method declarations. This table lists all route files and their principal model dependencies; read/write methods are stated where useful. Generic routes have no verified user authentication or department authorization except where explicitly noted. Route inventory is evidence of current integration, not proof the UI uses each route.

| Route | Current purpose/models; proposed mapping |
|---|---|
| `/api/employees` | Employee/Department reads; writes return 401. Map to Employee, Department, membership and authenticated admin/HR service. |
| `/api/employees/[id]` | Employee and ReportingHistory reads; writes return 401. Map to employee profile/reporting service with field allowlist and scope. |
| `/api/departments` | Department with Employee reads, create/update. Map to department administration with Founder/Admin/authorized HR grants. |
| `/api/hierarchy` | Employee hierarchy read. Map to Employee + reporting history; scope and minimize fields. |
| `/api/attendance` | Attendance and Employee read/upsert/update. Map to Attendance; actor must be current employee or authorized HR. |
| `/api/leave` | LeaveRequest and Notification read/create/update. Map to LeaveRequest; actor and approver from verified identity. |
| `/api/tasks` | Task, Department, Employee, comments/attachments read; create Task/Notification. Map to Project/Task/TaskAssignee and related rows. |
| `/api/tasks/[id]` | Task/comment reads and updates, comment/notification creation. Map to scoped Task workflow and audit. |
| `/api/daily-reports` | DailyReport/Employee read/upsert/review and Notification. Map to DailyReport plus task/attachment relation; authorized reviewer. |
| `/api/meetings` | Meeting/participants/action-items/tasks reads; meeting/nested rows/notifications created. Map to Meeting join/action rows. |
| `/api/meetings/action-to-task` | Action item to Task conversion and Notification. Map to atomic task conversion. |
| `/api/reports` | Broad reads of Employee, Department, Task, DailyReport, sales visits/agreements, Attendance, LeaveRequest. Map to reporting/read models with explicit per-domain access. |
| `/api/notifications` | Notification list, mark-read, create. Map to recipient-scoped Notification service. |
| `/api/sales/colleges` | College and related data reads/create. Map to College/CollegeContact/CRM. |
| `/api/sales/visits` | CollegeVisit/College/Employee reads; visit and possible contact writes. Map to sales activity. |
| `/api/sales/fdp` | FDPSession/College/Employee reads/create. Map to FDP session and later LMS linkage only if approved. |
| `/api/sales/agreements` | CollegeAgreement/College reads/create/update. Map to agreement metadata and private document reference. |
| `/api/sales/leads` | SalesLead/College/Employee/SalesFollowup reads/create/update; optional Notification. Map to CRM pipeline/history. |
| `/api/sales/performance` | Reads visits, FDP, agreements, leads, targets, employees and aggregates. Map to authorized sales reporting. |
| `/api/accounts/tds/auth/bootstrap` | Employee/TdsCredential read/write and TdsSession creation. Custom bootstrap secret; migration/retirement decision required. |
| `/api/accounts/tds/auth/enrollment` | Employee/TdsCredential/TdsSession enrollment updates. TDS ADMIN/same-origin checks and transactions. |
| `/api/accounts/tds/auth/login` | Employee/TdsCredential/TdsSession login and lockout. Custom TDS auth only; do not make this company identity. |
| `/api/accounts/tds/auth/logout` | TdsSession revocation and cookie clear. Reconcile with Supabase session/logout lifecycle. |
| `/api/accounts/tds/auth/session` | TdsSession/Employee/TdsAccess session and permission status. Map to authenticated employee + TDS permission. |
| `/api/accounts/tds/access` | Employee/TdsAccess grant/list/revoke. Replace/align with standard permission assignment, preserving grants. |
| `/api/accounts/tds/deductees` | Limited Employee/College options; TDS VIEW gate. Keep minimal projection. |
| `/api/accounts/tds/staff` | Active Employee list; TDS permission gate. Keep minimal projection. |
| `/api/accounts/tds/records` | TdsFiling filters and aggregates; create filing plus two histories transactionally. Preserve behavior and audit. |
| `/api/accounts/tds/records/[id]` | TdsFiling read/update and TdsStatusHistory append, transactionally. |
| `/api/accounts/tds/records/[id]/history` | TdsFiling existence check and status/assignment history reads. |
| `/api/accounts/tds/responsibilities` | TdsFiling plus Employee/College assignment listing and counts. |
| `/api/accounts/tds/responsibilities/[id]` | TdsFiling responsibility update and TdsAssignmentHistory append, transactionally. |

The 13 TDS-specific route files are protected by `src/lib/tds-auth.ts` permission checks (with route-specific validation/origin checks). The other 19 files include unprotected endpoints; employee write routes explicitly reject requests until server auth exists. See the [API findings](../backend-audit/LOCAL_DATABASE_INSPECTION.md#7-api-to-database-mapping) before porting behavior.

## 4. Frontend data requirements and gaps

Verified data sources include `src/context/AppContext.tsx`, `src/context/AuthContext.tsx`, `src/data/mock/*.ts`, `src/lib/attendance.ts`, `src/lib/leave.ts`, `src/lib/permissions.ts`, and module/page implementations.

| Frontend area | Current evidence and database requirement |
|---|---|
| Organization/profile | Mixed Employee API and mock state; localStorage user switching is not authentication. Need Auth user mapping, employee profile, designation, reporting, membership, and invitation flow. |
| Attendance/leave | Prisma API/model exists, but `/attendance` and `/leave` UI use browser localStorage. Need migrate real requests, own-record scope, approvals, balances/policy. |
| Tasks/projects/reports/meetings | Prisma Task/report/meeting APIs exist; UI uses mock collections in AppContext. Project entity, task/project membership, report task links, and authorized reads are absent. |
| Sales/college | Sales schema/APIs exist, while CRM UI imports mock sales data. Need connect UI, normalize money and validate pipeline/actor access. |
| TDS | Real Prisma-backed UI/API includes custom auth and filing workflows. Preserve records/history and explicitly plan custom-auth conversion. |
| LMS/placement | Courses, batches, students, faculty, attendance, assessments, progress, and placement data currently use static/mock sources; no Prisma LMS routes/models found. |
| Finance | TDS is implemented; finance views also hold in-memory budget/purchase/allowance state and mock claims, bills, GST. General accounting is missing. |
| Media/podcasts, events, assets, documents | UI uses mock operation/finance data. No domain Prisma models/APIs for these were found (except generic Notification). Add models only after validating required workflows. |
| Notifications | Prisma model/API exists, but mock state also drives UI. Must bind reads and mark-read to authenticated recipient. |
| Permissions | Permission store is localStorage-backed. Replace as authorization source with server-side RBAC; frontend may render affordances but cannot enforce access. |

## 5. Missing or partial target capabilities

Missing: normalized Designation; role/permission catalog and employee multi-role assignments; employee Auth mapping; invitation records; explicit department memberships/grants; Project; comprehensive LMS; general accounting/finance; Media/Podcast, Event, Asset, Document metadata/storage references. Partial: Employee/Department, attendance/leave, tasks/reports/meetings, sales/college, TDS, Notification, AuditLog. A current model with a similar name is not proof that the required workflow is implemented.
