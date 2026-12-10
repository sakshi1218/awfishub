# Business workflow audit

## Workflow trace and status

| Workflow | Initiator → owner/approver | Source of truth / dependencies | Status and test concerns |
|---|---|---|---|
| Account linking | Founder/elevated authorized admin issues → employee redeems; server verifies identity | Supabase Auth, Employee.authUserId, AccountLinkToken, audit | Implemented domain; test success, expiry, revocation, replay, race, last-founder rule. |
| Employee onboarding/activation | Employee record created through approved provisioning; Founder verifies identity; authorized link manager issues token; employee redeems; role/department assigned through RBAC | Employee, Supabase Auth, AccountLinkToken, AuditLog, Department, EmployeeRole | Founder-only verification endpoint and UI are implemented with atomic audit. General employee creation remains unavailable; dev-only QA script creates unverified/unlinked fixture only. Link, role assignment and actual browser flow remain unverified pending owner connection/session actions. |
| Department/reporting | Authorized HR/admin changes department/head/reporting | Employee/Department, ReportingHistory, permissions | Verify no cycles, inactive head, unauthorized scope or inconsistent old/new history. |
| Task lifecycle | Assigner → owner submits → permitted manager reviews/requests rework | Task, comments, department and RBAC | API/domain present; test allowed transitions, visibility, notification/audit and stale update. |
| Project lifecycle | Employee proposes → authorized reviewer decides → owner/member progresses | Project, members, reviews, activity, Department | Backend model/API present; test reviewer-owner separation, immutable owner and invalid state changes. |
| Meeting action item | Organizer/participant creates action → conversion to task (if approved) | MeetingActionItem, Task, employee identity | Conversion is explicitly locked; do not expect a task until policy unblocks it. |
| Daily report | Employee submits → supervisor reviews/uses dashboard | DailyReport, Employee reporting hierarchy | API exists; test date uniqueness, hours and scope. UI may use AppContext. |
| Attendance | Employee check-in/out; correction admin/reviewer if enabled | Attendance, correction request, HR permissions | Attendance API present; corrections are phased; verify timezone and duplicate check-in/out. |
| Leave | Employee requests → manager → HR → Operations Head/escalation | LeaveRequest, LeaveApproval, role prerequisites | Leave endpoints intentionally locked pending HR/Ops roles and approval policy. No approval E2E until enabled. |
| College acquisition | Sales identifies college/contact → visit/lead/follow-up → agreement | College, CollegeContact, CollegeVisit, SalesLead/Followup, Agreement | Sales API methods may be locked; legacy UI/mock CRM may not persist. Define duplicate matching. |
| Agreement renewal | Sales owner tracks expiry → renewal | CollegeAgreement, notifications/reporting | Legacy description says expiry/renewal; active handler status must be confirmed. Do not assert 30-day behavior without handler evidence. |
| FDP/STP | Sales/education schedules delivery → trainer/session/attendance/feedback | FDPSession, education data, trainer fixtures | Model exists for FDP; learning/trainer dashboards are demo-heavy. Define department ownership. |
| Education delivery | Programme/course → batch/faculty/student → attendance/assessment/progress | Catalogue and LMS demos; no full persistent model set established in inspected schema | Largely illustrative; business workflow and source of truth are missing. |
| Media/podcast | Author/host creates → submits → separate publisher publishes/archives | MediaItem, Podcast, state transition APIs and employee roles | Backend state machine exists; test distinct publisher, URL validation, history and UI persistence. |
| Asset custody | Asset admin assigns/transfers/returns; custodian records maintenance | Asset, AssetAssignment, AssetMaintenance, Employee/Department | Backend and append-only histories exist. Test actor/holder alignment and status consistency. |
| TDS | Authorized staff enrolls/authenticates → access-gated records/responsibilities → filing/history | TdsCredential, TdsSession, TdsAccess and filing history | Separate security boundary; test lockout, expiry, access isolation and no demo identities. |
| Reports/export | Scoped user requests report/download | source module APIs, report service, xlsx/jsPDF | Verify role scope, data freshness, export safety and no formula injection. |
| Notifications | Business event produces recipient-scoped notification | Notification and source event | UI/API exist; event generation across modules needs confirmation; test recipient isolation. |

## Identity verification workflow update

The verified workflow now separates employee-record creation, Founder identity verification, Auth account creation, one-time account linking, and RBAC role assignment. The verification endpoint rejects self-verification, requires an active non-demo target and a reason, and commits the identity fields with an audit event atomically. The dev-only fixture script creates only an unverified/unlinked employee. The first dry run stopped before connecting because the available direct URL did not specify `sslmode=require`; no fixture exists and live workflow persistence remains unverified.

## Simplification principles

- Use one canonical entity per employee, department, college/contact, task and project; represent alternate views as filters rather than parallel records.
- Keep approval stages and audit records explicit; do not collapse required HR/operations approvals.
- When converting an action item into a task, preserve source link and prevent duplicate conversion. Current route remains locked.
- Make reporting submission a distinct employee action and analytics a scoped consumer of authoritative reports.
- Keep demo flows isolated from production writes and label them persistently.

## Unresolved business rules

Leave stage owners/escalation timing, attendance correction policy, task approval authority, college/contact deduplication, lead ownership across Sales/TeleCaller/Counselor, education student lifecycle, media publishing rights, financial approval matrix, document retention, report definitions, and notification triggers require named business owners.
