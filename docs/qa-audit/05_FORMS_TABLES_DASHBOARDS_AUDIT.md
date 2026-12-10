# Forms, tables, and dashboards audit

## Evidence boundary

This source pass identifies representative form/table/KPI families and design risks. It does not claim a field-by-field or column-by-column rendered inspection; no browser runtime was used. Business/legal/financial retention decisions require the owning department.

## Forms by module

| Form family | Evidence and information purpose | Audit recommendation |
|---|---|---|
| Login, password setup, confirmation, account linking | Credentials/identity, verified user, invitation token. | Keep identity fields minimal; never accept employee identity from client body; test token expiry/replay and generic errors. |
| Employee/department | Profile, department, manager/head, status. | Require only fields needed for identity/operations; derive actor and audit fields server-side; make immutable IDs noneditable. |
| Task/comment/daily report | Owner, title, stage, due/progress, comments, work hours/deliverable/blocker/plan. | Clarify which fields are required at create vs submit; prevent duplicate daily submission; preserve audit notes on approvals/rework. |
| Meeting/action item | Organizer, time/type, participants, agenda/action owner/due date. | Avoid re-entering action-item details when converting to a task; conversion endpoint is locked, so do not imply it persists. |
| Attendance/leave/correction | Work date, check-in/out, leave dates/type/reason, requested corrections. | Ensure date and timezone semantics; keep sensitive leave reasons scoped; approval stages must remain gated until policy is ready. |
| Sales/CRM | College/contact, lead stage/value, visit, follow-up, agreement, FDP session. | Establish canonical college/contact IDs; calculate derived expiry where policy permits; avoid duplicate free-text contacts. |
| TDS | Enrollment, filings, deductees, assignment/responsibility. | Preserve separate access boundary; minimize and mask tax identifiers; server/database validate every status and actor. |
| Asset/project/media | Tag/category/holder/status; project owner/members/review; content/author/publisher/state. | Keep immutable actor fields server-derived; require transition reason where audit rules demand; restrict URL schemes and sensitive notes. |
| HR prototype | Candidate, onboarding, attendance, leave, documents, appraisal, offboarding, notice. | Treat as nonproduction demo: source explicitly describes sample/fictitious data and no secure file storage. Do not collect genuine employee records here. |

## Tables and columns confirmed in source

- Trainer dashboard table: Trainer, Active batches, Sessions, Open work, Workload, Status (`src/components/trainer/TrainerDashboard.tsx`).
- HR employee table: Name, Employee ID, Designation, Department (`src/components/hr/HRDashboard.tsx`).
- Additional inline tables exist throughout pages and modules; exact column inventory requires rendered inspection and route-specific screenshots.

Recommended review: prioritize identity/status/owner/due date/next action; hide personal/sensitive values unless needed for the current task; make sorting/filtering match the user’s job; verify pagination/empty state and keyboard access. Do not remove legally or operationally required fields without owner review.

## Dashboard/KPI audit

| Dashboard family | Source/data concern | Recommendation |
|---|---|---|
| Role dashboards at `/` | Multiple role components; Founder pillars include mock data; AppContext can explicitly enter demo presentation. | Show source label, as-of date and scope for each KPI; separate preview persona from real identity. |
| Counselor | Counts and conversion derived from fixed demo arrays/date. | Keep as illustrative only; never report as live admissions performance. |
| Trainer/LMS | Demo batches, students, sessions, progress, assessment data. | Mark every KPI and chart as sample; do not combine with real employee data. |
| Finance | UI prototype; budgets/purchases/allowances can be client state. | Avoid financial decision use until persisted and reconciled to an authoritative source. |
| Accounts/TDS | Real TDS endpoints coexist with broader workflow sections. | Label TDS records separately; test authorization and avoid implying all finance sections are live. |
| Placement | KPI components exist; source and drill-down need runtime verification. | Require actual data source/date range and a useful drill-down for each KPI. |

For each real KPI, capture audience, query/API, calculation, date window, permission scope, refresh behavior, drill-down, and whether it duplicates a report. No numeric KPI correctness was verified in this source-only audit.
