# PostgreSQL Schema Proposal

**Proposal only.** These tables and types are not present in the current repository or company Supabase project. This is a target design for review; do not run as SQL or create migrations from it without approval.

## 1. PostgreSQL conventions

- One company database; no tenant discriminator/table unless future requirements change.
- All PKs: `id uuid PRIMARY KEY DEFAULT gen_random_uuid()` (or Prisma `String @id @default(uuid())` mapped to PostgreSQL UUID after version/extension confirmation). Business IDs remain separate `text UNIQUE`.
- All FKs are explicit. Referential actions are conservative: restrict deletion of referenced business/history rows; cascade only owned join/detail rows after retention policy is approved; set nullable references to null only when history remains meaningful.
- `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL`; `deactivated_at timestamptz NULL` for reversible deactivation where appropriate. Audit/history rows are append-only.
- Business dates: `date`; instants: `timestamptz`. Local timezone must be set by company policy; do not encode local dates as midnight UTC.
- Currency: `numeric(18,2)` with `currency_code char(3)`; choose precision/scale for taxes, rates, hours, and percentages explicitly. Never `real`, `float4`, or `float8` for currency.
- Short identifiers/statuses: bounded `text` plus validation or lookup tables. Use PostgreSQL/Prisma enums only after status vocabulary and evolution policy are approved.
- JSONB only for validated, non-relational extension data; don't store relationship lists or files as untyped JSON strings.
- Index every FK used in joins/filtering when justified by workload. Include actor/recipient, scope, status/date, and unique business constraints shown below.

## 2. Organization and identity

| Proposed table | Columns and constraints |
|---|---|
| `departments` | `id uuid PK`, `code text UNIQUE NOT NULL`, `name text NOT NULL`, `description text NULL`, `head_employee_id uuid NULL FK employees RESTRICT`, `is_active boolean NOT NULL DEFAULT true`, timestamps, `deactivated_at timestamptz NULL`. Unique normalized code; decide whether department names are unique. |
| `designations` | `id uuid PK`, `name text UNIQUE NOT NULL`, `level text NULL`, `is_active boolean`, timestamps. Employee designation FK nullable during staged migration. |
| `employees` | `id uuid PK`, `employee_number text UNIQUE NOT NULL`, `auth_user_id uuid NULL UNIQUE`, `name text NOT NULL`, `email text NOT NULL UNIQUE`, `phone text NULL`, `avatar_storage_key text NULL`, `designation_id uuid NULL FK`, optional `primary_department_id uuid NULL FK`, manager/director employee FKs, `joining_date date NULL`, `employment_status text NOT NULL`, `responsibilities text NULL`, timestamps, `deactivated_at timestamptz NULL`. **No password, password hash, or auth tokens.** `auth_user_id` maps to Supabase Auth UUID; decide whether a database FK to `auth.users(id)` is supportable with the chosen Prisma schema/migration setup or enforce mapping in the server auth service. |
| `employee_department_memberships` | `id uuid PK`, `employee_id uuid FK employees RESTRICT`, `department_id uuid FK departments RESTRICT`, `is_primary boolean`, `valid_from date NOT NULL`, `valid_to date NULL`, timestamps; index employee+dates and department+dates; prevent overlapping active memberships in application/approved DB constraint. |
| `reporting_history` | `id uuid PK`, employee, previous/new manager and director nullable employee FKs, `changed_by_employee_id uuid NULL FK`, `changed_at timestamptz`, reason; employee/time index. |
| `invitations` | `id uuid PK`, normalized `email text`, `invited_by_employee_id uuid FK`, `invited_role_id uuid NULL FK roles`, optional department FK, `token_hash text UNIQUE` (never raw token), `expires_at timestamptz`, `accepted_at timestamptz NULL`, status, timestamps; email/status/expiry indexes. Founder/Admin/HR invitation ability is enforced by permission. |

## 3. Authorization and department scope

| Proposed table | Columns and constraints |
|---|---|
| `roles` | `id uuid PK`, `code text UNIQUE`, `name text UNIQUE`, `description text NULL`, `is_system boolean`, `is_active boolean`, timestamps. Founder and Admin are separate records/permissions. |
| `permissions` | `id uuid PK`, `code text UNIQUE` (module + action), `module text`, `action text`, description; unique module/action. |
| `employee_roles` | `employee_id uuid FK`, `role_id uuid FK`, `assigned_by_employee_id uuid NULL FK`, `valid_from timestamptz`, `valid_to timestamptz NULL`, createdAt; composite unique for active assignment managed transactionally; index employee/time. Supports multiple roles. |
| `role_permissions` | `role_id uuid FK`, `permission_id uuid FK`, composite PK. |
| `employee_permission_grants` | `id uuid PK`, employee/permission/grantor FKs, optional `department_id uuid FK`, grant/revoke timestamps, reason. For explicit user grants such as specifically authorized finance access; unique active grant scope. |
| `department_access_grants` | `id uuid PK`, employee/department/grantor FKs, scope/action text or permission FK, optional validity window, createdAt/revokedAt; unique active employee+department+scope. Cross-department access is explicit and auditable. |

Do not treat an employee's current department, a UI role selector, or a request parameter as authorization. Record-level access is derived from ownership/assignment plus applicable permission and department grants.

## 4. Work, attendance, leave, reports, meetings

| Proposed table | Main columns, keys, relations |
|---|---|
| `projects` | `id uuid PK`, `project_code text UNIQUE`, name, description, status, owner employee FK, start/end `date`, timestamps, deactivatedAt. |
| `project_members` | project and employee FKs, project role, valid dates; composite unique project+employee. |
| `tasks` | `id uuid PK`, `task_number text UNIQUE`, project/department nullable FKs, title, description, priority/status/approval status, `progress_percent smallint CHECK 0..100`, `start_date/deadline date`, creator FK, optional completion timestamp, timestamps. Index status/deadline, project, department. |
| `task_assignees` | task/employee FKs, assigned_by employee FK, assignment state/timestamps; composite unique task+employee. Supports single or collaborative assignment without duplicate columns. |
| `task_comments` | task and author FKs, content, createdAt; task/time index. |
| `task_attachments` | task/uploader FKs, `storage_key text`, original filename, MIME type, byte size bigint, createdAt; no public permanent URL. |
| `attendance` | `id uuid PK`, employee FK, `work_date date`, check-in/out `timestamptz NULL`, status, worked minutes integer, notes/location, timestamps; unique employee+work_date. |
| `leave_requests` | `id uuid PK`, `leave_number text UNIQUE`, employee FK, leave type, start/end date, `total_days numeric(6,2)`, reason, status, approver FK nullable, approval time/rejection reason, timestamps; employee/status/date index. |
| `leave_balances` | employee FK, leave type, period year, granted/used/adjustment numeric values; unique employee+type+year. Optional if company approves a balance ledger instead. |
| `daily_reports` | `id uuid PK`, employee FK, `report_date date`, time spent numeric, work description, challenges/plan, status, reviewer FK nullable, review fields, timestamps; unique employee+report_date. |
| `daily_report_tasks` | report/task FKs and work/completion state; unique report+task. |
| `daily_report_attachments` | report/uploader FKs, storage key, file metadata, createdAt. |
| `meetings` | `id uuid PK`, title/type/agenda, scheduled_at `timestamptz`, duration minutes, location/link, host FK, status, notes/decisions, timestamps. |
| `meeting_participants` | meeting/employee FKs, attendance status/notes; composite PK or unique meeting+employee. |
| `meeting_action_items` | meeting and assigned employee FKs, title, deadline `timestamptz`, status, optional unique converted_task_id FK, timestamps. |
| `notifications` | `id uuid PK`, recipient employee FK, title/message/type, optional link, read_at nullable, createdAt; index recipient+read_at+createdAt. Only recipient or authorized system service may read/change. |

## 5. Sales and college management

| Proposed table | Main columns and constraints |
|---|---|
| `colleges` | `id uuid PK`, name, optional code, state/city/address/website, tier/type/status/notes, timestamps; normalized name/code uniqueness to be decided. |
| `college_contacts` | college FK, name/designation/department/phone/email, is_primary; timestamps; enforce at most one active primary per college if approved. |
| `sales_leads` | `id uuid PK`, optional college FK, client/contact details, interested service/source, optional assignee FK, interest/stage/lost reason, `estimated_deal_value numeric(18,2)`, currency code, interaction/follow-up dates, notes, timestamps; indexes stage/assignee/follow-up. |
| `sales_followups` | lead and conducting employee FKs, follow-up time, interaction type, summary/outcome, next date, createdAt; lead/time index. |
| `college_visits` | college and visitor employee FKs, visit timestamp, contact/purpose/discussion/outcome/interest, next follow-up date, status, timestamps. Attachments use document metadata, not JSON URLs. |
| `fdp_sessions` | college FK, topic/date, optional trainer employee FK, participant count, duration numeric, feedback, certificates count, status, timestamps. Legacy free-text trainer name may be retained as a migration snapshot until resolved. |
| `college_agreements` | college FK, type, signing/expiry dates, validity months, signatories, status, optional document FK, renewal date/notes, timestamps. |
| `sales_targets` | optional employee and/or department FK (require at least one), month/year, visits/FDP/agreement target and achieved counts, target/achieved revenue numeric+currency, timestamps; unique target scope+period. Define scope uniqueness before migration. |

## 6. TDS management

Retain filing semantics and both history streams. Use a protected data domain with least-privilege reads and audit coverage. Keep TDS feature permissions in shared RBAC rather than introducing a second company-wide identity system.

| Proposed table | Main columns and constraints |
|---|---|
| `tds_filings` | `id uuid PK`; deductee name/key/category/reference; optional employee and college FKs; sensitive PAN/TAN (encrypted/tokenized where approved); financial year/quarter/return type/revision; correction self-FK; `tds_amount numeric(18,2)` plus currency; status/due/filing/acknowledgement; optional assignee FK and responsibility fields; creator/updater employee FKs; timestamps. Preserve unique deductee key+period+type+revision and query indexes after data validation. |
| `tds_status_history` | `id uuid PK`, filing FK, actor employee FK, action/from/to/details, createdAt; filing+time index; append-only. |
| `tds_assignment_history` | `id uuid PK`, filing FK, optional current/former assignee FKs, actor FK, from/to status, remarks, createdAt; filing+time and assignee+time indexes; append-only. |

Existing `TdsCredential`/`TdsSession` are not proposed as default target tables. Confirm the TDS custom-auth flow, migrate employee identity/access to Supabase Auth/RBAC as approved, invalidate/revoke legacy sessions, and never move raw passwords/tokens.

## 7. LMS and learning data

| Proposed table | Main columns and constraints |
|---|---|
| `programmes` | id, unique code/name, description, status, start/end dates, timestamps. |
| `specializations` | id, programme FK, code/name/description/status; unique programme+code. |
| `courses` | id, optional specialization FK, code/name/description, duration, status, timestamps. |
| `students` | id, student number unique, name, email/phone, optional college FK or external institution text, status, timestamps. Define student PII access/retention before importing. |
| `batches` | id, course FK, unique code, name, start/end dates, schedule JSONB only if validated, enrollment capacity/status, timestamps. |
| `batch_faculty` | batch FK, faculty Employee FK, role, valid dates; unique active batch+employee. Only assigned trainers/faculty can access batch data. |
| `enrollments` | id, student/batch FKs, enrolled_at/status, completion date; unique student+batch. |
| `batch_sessions` | id, batch FK, topic, scheduled start/end timestamptz, status, optional instructor FK. |
| `student_attendance` | session/student FKs, attendance status, recorded_by employee FK, recordedAt; unique session+student. |
| `assessments` | id, batch/course FK, title/type, max_score numeric, due_at, status, created_by FK. |
| `assessment_results` | assessment/student FKs, score numeric, feedback, graded_by FK, graded_at; unique assessment+student. |
| `student_progress` | id, enrollment FK, course/module reference, progress numeric/check, status, updatedAt; unique enrollment+unit. |

## 8. Finance, media, events, assets, documents, audit

Scope and accounting policy require company approval. The following is a starting domain model, not accounting advice or a complete general ledger specification.

| Proposed table | Main columns and constraints |
|---|---|
| `accounts` | id, unique account code, name/type/currency, active status, optional parent FK; chart-of-accounts baseline. |
| `financial_transactions` | id, transaction number, date, description, status, creator FK, createdAt; totals are not the only ledger source. |
| `transaction_lines` | transaction/account FKs, debit and credit `numeric(18,2)`, currency, optional department FK; approved balance constraints and posting lifecycle. |
| `vendors` | id, legal name, contact/tax references as approved, status, timestamps. |
| `expense_claims` | id, claimant employee FK, amount numeric+currency, category/date/status, approver FK, receipt document FK, timestamps. |
| `vendor_bills` | id, vendor FK, invoice reference, issue/due dates, amount/tax numeric, currency, status, document FK, timestamps; vendor+invoice unique if policy allows. |
| `payments` | id, bill/transaction FK, paid_at, amount numeric, currency, payment reference/status. Never store bank secrets/card credentials. |
| `gst_records` | id, period, filing/reference/status, amount numeric as approved, document FK, timestamps. Tax details need accountant review. |
| `media_campaigns` | id, code/name/objective/status, start/end dates, owner employee FK, optional budget numeric+currency, timestamps. |
| `media_content` | id, optional campaign FK, title/type/platform, owner/creator employee FK, workflow status, scheduled/published dates, storage key, timestamps. |
| `social_metrics` | id, content FK, measured_at, reach/views/likes/comments/shares bigint; unique content+measurement window as approved. |
| `podcast_episodes` | id, title/topic, guest metadata, presenter employee FK nullable, recording/publish timestamps, production status, timestamps. |
| `podcast_steps` | id, episode FK, step name/status/due/completed timestamps; episode+step unique. |
| `events` | id, unique code/name/type, start/end timestamptz, venue, organizer employee FK, status, expense numeric+currency if approved, timestamps. |
| `event_departments` | event/department FKs; composite unique. |
| `event_participants` | event FK, optional employee FK, external participant details only if necessary, role; indexes by event/employee. |
| `assets` | id, asset tag unique, name/category/serial, purchase value numeric+currency, purchase date/condition/status, optional storage/document FK, timestamps. |
| `asset_assignments` | id, asset and employee FKs, issued/returned dates, issuer/receiver employee FKs, notes; asset+issued index; preserve custody history. |
| `documents` | id, display name, classification, owner employee FK, related module/entity reference, current version, status, createdAt; access policy metadata. |
| `document_versions` | id, document FK, version number, private bucket/object key, MIME type, byte size, checksum, uploader FK, createdAt; unique document+version. No public object URL. |
| `audit_logs` | id, actor employee FK nullable (retain actor snapshot on deletion if required), action, entity type/id, timestamp, request/correlation ID, safe metadata JSONB, source IP only if approved; indexes actor/time and entity/time. Append-only with limited reader role. |

## 9. Indexes, constraints, and deletion rules to validate

At minimum: unique employee number/email/auth UUID; unique active role and department grants; indexes for all FKs; task status/deadline/assignee; attendance and daily report employee/date; leave employee/status/date; notification recipient/read/time; sales lead stage/assignee/follow-up; TDS period/status/assignee; LMS batch/session/student; and audit actor/entity/time.

Use composite unique constraints for natural scopes (meeting participant, batch faculty, student enrollment, session attendance, targets by scope+period). Avoid guessed uniqueness where current data may conflict. Prefer `RESTRICT` on core business parents and `CASCADE` only for dependent join rows. Deactivation is not deletion. Verify all policies against retention, legal holds, and company data before implementation.
