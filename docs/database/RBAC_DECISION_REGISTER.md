# AWfisHub RBAC: Decision Register and Milestone 7 Plan

Status: **policy approved by the Founder; not implemented.** No schema, migration, data or route has been changed for RBAC.
All 42 temporarily locked API handlers stay locked until each is individually rewritten, tested and approved for unlocking.

Legend:
- **APPROVED**: Founder decision.
- **TECHNICAL**: approved technical requirement.
- **PENDING**: information still required, not to be assumed.
- **DEFERRED**: intentionally later.

---

## 1. Approved decisions

### 1.1 Core principles (APPROVED)

- An employee can hold multiple roles. Effective permissions = union of active roles, active bundles and active grants. There are no deny rules.
- Founder and Admin are separate roles. Director and Manager are formal roles *and* reporting relationships.
- Department membership grants nothing by itself. Access comes from: own record → reporting line → explicit department grant → organization-wide permission.
- All authorization happens on the server. The acting employee always comes from the verified Supabase session (`authUserId` → ACTIVE Employee). Never trust frontend permissions, localStorage, or employee IDs in the request body or query.
- Writes use allow-listed fields only. A body containing `employeeId`, `approvedById`, `role`, `authUserId`, actor or status fields is rejected with 400.
- Record scope is applied *inside* the database query. Out-of-scope records return 404. Unauthenticated returns 401. Authenticated but not permitted returns 403. Workflow state conflicts return 409.
- Role, bundle and grant changes are audit-logged. Revocation sets `revokedAt` and never deletes rows. Audit logs cannot be deleted by anyone through the application.

### 1.2 Roles (APPROVED)

| Role | Access |
|---|---|
| **FOUNDER** | Everything: all modules, Finance and TDS, role and permission management, account management and linking, granting and revoking any permission (including protected ones). |
| **DIRECTOR + ELEVATED_DIRECTOR** (Shubham Jadhav, ML-D03 only) | Founder-equivalent access while remaining a Director (see 1.3). |
| **DIRECTOR** (standard) | Director permissions over their reporting scope (see 1.7). No automatic Finance, TDS or account-management access. |
| **OPERATIONS_HEAD** (new person; see 1.9) | Operational oversight. Third mandatory stage of leave approval. Ranks below all Directors. |
| **ADMIN** (new person) | Organization-wide operations: employees, invitations, departments, attendance, leave, tasks, projects, meetings, LMS, events, assets, documents, operational reports. Sensitive department records need explicit permission. No Finance. Cannot touch protected grants, grant itself anything, or delete audit logs. |
| **HR** (new person) | Authorized employee profiles and employment data; attendance and leave administration; second mandatory stage of leave approval; administrative attendance corrections (1.6). No Finance. Cannot touch protected grants. |
| **MANAGER** | Direct reports only: attendance, leave, assigned tasks and progress. First stage of leave approval and of attendance corrections; can escalate. |
| **EMPLOYEE** | Own check-in and check-out; own leave (cancel only while PENDING); own attendance correction requests; own assigned tasks; permitted document uploads. |
| **SALES_DIRECTOR / SALES_EMPLOYEE** | Sales module scopes (team or own), held in addition to DIRECTOR / MANAGER / EMPLOYEE (see 1.5). |
| **FINANCE** | Only explicitly granted Finance permissions. Assignments are **DEFERRED**. |

### 1.3 Shubham Sir: ELEVATED_DIRECTOR (APPROVED)

- **Identity:** Shubham Jadhav, **ML-D03**. Remains role **DIRECTOR** and is **never** assigned FOUNDER.
- **Receives the protected bundle ELEVATED_DIRECTOR**, containing:
  - all operational modules, organization-wide
  - **Finance**
  - **TDS (full access)**
  - employee role and permission management
  - **account management, invitations, linking and unlinking**
  - broad permission delegation, including Finance
- **Restrictions:**
  - He cannot create, modify, extend, reduce or revoke **his own** roles, bundles or grants.
  - He cannot grant ELEVATED_DIRECTOR, or any protected grant, to anyone.
  - He cannot unlink, deactivate, or edit the profile or roles of the **Founder**.
  - **Only the Founder** can create, change or revoke the ELEVATED_DIRECTOR bundle.
  - He may delegate any other permission he holds, including Finance.
- **Founder recovery:** if the Founder account is unavailable, protected grants are managed only through a documented, offline, backup-first database procedure. Shubham Sir cannot do it in the application.

### 1.4 Leave approval workflow (APPROVED; mandatory)

**Reporting Manager → HR → Operations Head → Director escalation**

1. The **Reporting Manager** reviews first.
2. **HR** reviews next.
3. The **Operations Head** reviews after HR.
4. A **Director** handles escalations.

**Recorded for every action:** approver identity, decision (APPROVED / REJECTED / ESCALATED), timestamp, comment or reason, and the full escalation history.

**Rules:**
- **HR and Operations Head are separate new employee accounts.** Shubham Jadhav (ML-D03) is **not** the Operations Head.
- **Leave approvals must not be enabled** (the `/api/leave` route stays locked) until **both** HR and Operations Head exist, are verified, and are assigned their roles.
- **Mandatory stages are never skipped automatically.** This replaces the earlier "skip with a recorded reason" recommendation. If a stage cannot be acted on, the request is **escalated** to a Director, never skipped.
- An approver cannot approve their own request; that stage is escalated.
- Rejection at any stage closes the request.
- The employee can cancel their own request **only while it is PENDING**.
- The leave balance is deducted only at final approval.

### 1.5 Sales roles (APPROVED)

- **ML-D01 (Anchal Agawane):** DIRECTOR + SALES_DIRECTOR, once the record is verified as real (1.10).
- **ML-M01 (Ananya Iyer):** MANAGER, **plus SALES_EMPLOYEE only if she actively handles sales leads.** This condition must be verified by the Founder before assignment (Q4).

### 1.6 Attendance corrections (APPROVED)

- An employee may request corrections for the **previous 7 calendar days** only.
- The **Reporting Manager** is the first approver.
- If the manager does not act within **2 working days**, the request **escalates to a Director**.
- **HR** may make **direct administrative corrections without an employee request**, and must give a **reason**.
- **Every correction is audit-logged**, including before and after values, actor, reason and timestamp.

### 1.7 Director access scope (APPROVED)

A Director can access:
- **direct reports**
- **indirect reports** through the reporting-manager hierarchy (recursive, protected against loops)
- employees **explicitly assigned through `reportingDirectorId`**, even when their immediate manager is someone else.

No other employees are in scope by default. Department grants are explicit and separate.

### 1.8 Sensitive information (APPROVED / DEFERRED)

Salary, bank details and sensitive personal information are **out of scope for Milestone 7**. Dedicated permissions will be designed when those modules are introduced.

### 1.9 New employee accounts (APPROVED)

- **Admin:** a new employee and account.
- **HR:** a new employee and account. **Not** Sneha Kapoor (ML-M03) by default.
- **Operations Head:** a new employee and account. **Not** Shubham Jadhav.
- No existing employee receives these roles by assumption.
- **Finance employee assignments remain DEFERRED.**

### 1.10 Existing-employee verification and demo records (APPROVED)

- The 12 current employee records are a **mix of real and demo/seed records**.
- **No production role or permission** is assigned to any record until the **Founder verifies** it as a real employee.
- An explicit, Founder-approved **real-employee mapping** is maintained (section 3). Identities and reporting relationships are **never inferred** from names, designations, departments or the legacy `Employee.role`.
- **Add `isDemo` to the proposed Employee Prisma model** (Milestone 7B).
- **Demo employees cannot receive production roles or permissions.** This is enforced in the mapping script, in the role-assignment API, and by a database rule.
- **Demo records are preserved.** They are deactivated only after a dependency review of linked tasks, attendance, leave, reports and sales rows. They are **never deleted automatically**.
- **Founder identity reconciliation (approved, Supabase development):** `founder@awfishub.test` is a real employee login only for verified employee `ML-F01` (Pooja Ahire). The existing linked `DEMO-F01` record is retained as inactive history; other `@awfishub.test` and `DEMO-*` identities remain subject to the development-only demo restrictions.

### 1.11 TDS for this milestone (APPROVED)

- **Keep the existing separate TDS login.**
- The **Founder** has full TDS access.
- **Shubham Sir** receives **full TDS access through ELEVATED_DIRECTOR.**
- **Future Finance users** receive explicit **`TdsAccess`** grants (VIEW / MANAGE).
- **Removing the separate TDS login** is a **future, separately approved** migration. It is not part of Milestone 7.

---

## 2. Remaining questions (PENDING; do not assume)

| # | Question | Blocks |
|---|---|---|
| Q1 | **Real or demo for each of the 12 records.** For real people, confirm name, email, department, designation, reporting manager and reporting director. | Employee role mapping (7D) |
| Q2 | **Admin** person: name, email, department, reporting line. | Admin account |
| Q3 | **HR** and **Operations Head** people: name, email, department; and **which Director the Operations Head reports to.** | Leave workflow (8.4), attendance admin |
| Q4 | Does **ML-M01** actively handle sales leads? Decides SALES_EMPLOYEE. | Sales scopes (8.7) |
| Q5 | **"Working days" definition** for the 2-working-day escalation: which weekdays, and is there a company holiday calendar? | Attendance escalation (8.4) |
| Q6 | **Which Director** receives escalations (attendance and leave): the employee's `reportingDirectorId`? And if that is empty, or the Director is the requester? | 8.4 |
| Q7 | **Leave escalation triggers:** manual only, or also time-based like attendance? If time-based, after how long at each stage? | 8.4 |
| Q8 | **Demo-record dependency review:** who signs off deactivating each demo record? | 7D clean-up |
| Q9 | ML-E05 currently reports to the Sales Director (ML-D01). Is that correct? Part of Q1. | 7D |

---

## 3. Employee mapping (proposal only; nothing assigned)

**Rule:** the 7D mapping script processes only IDs on the Founder-approved **verified-real list**. It refuses any record that is unverified or `isDemo = true`.

| ID | Name (current record) | Legacy role | Department | Mgr / Dir | Verification | Proposed roles once verified |
|---|---|---|---|---|---|---|
| ML-F01 | Pooja Ahire | FOUNDER | none | none / none | **Verified real** (linked Founder) | FOUNDER |
| ML-D03 | Shubham Jadhav | DIRECTOR | Operations | none / ML-F01 | **Identity confirmed** (Shubham Sir); other record details per Q1 | DIRECTOR + **ELEVATED_DIRECTOR** (protected, granted by Founder) |
| ML-D01 | Anchal Agawane | SALES_DIRECTOR | Sales & BD | none / ML-F01 | **UNVERIFIED** | DIRECTOR + SALES_DIRECTOR (approved, once verified) |
| ML-D02 | Rutuja Botre | DIRECTOR | Technology & Dev | none / ML-F01 | **UNVERIFIED** | DIRECTOR |
| ML-M01 | Ananya Iyer | MANAGER | Sales & BD | ML-D01 / ML-D01 | **UNVERIFIED** | MANAGER; + SALES_EMPLOYEE **only if she handles leads (Q4)** |
| ML-M02 | Rohit Verma | MANAGER | Technology & Dev | ML-D02 / ML-D02 | **UNVERIFIED** | MANAGER |
| ML-M03 | Sneha Kapoor | MANAGER | HR & Admin | ML-D03 / ML-D03 | **UNVERIFIED** | MANAGER only; **not HR** |
| ML-E01 | Amit Patel | SALES_EMPLOYEE | Sales & BD | ML-M01 / ML-D01 | **UNVERIFIED** | EMPLOYEE + SALES_EMPLOYEE |
| ML-E02 | Rohan Sen | SALES_EMPLOYEE | Sales & BD | ML-M01 / ML-D01 | **UNVERIFIED** | EMPLOYEE + SALES_EMPLOYEE |
| ML-E03 | Neha Gupta | EMPLOYEE | Technology & Dev | ML-M02 / ML-D02 | **UNVERIFIED** | EMPLOYEE |
| ML-E04 | Devanshi Shah | EMPLOYEE | Operations | ML-D03 / ML-D03 | **UNVERIFIED** | EMPLOYEE |
| ML-E05 | Tanmay Joshi | EMPLOYEE | Training & Education | ML-D01 / ML-D01 | **UNVERIFIED** (Q9) | EMPLOYEE |
| (new) | **Admin**: PENDING (Q2) | none | ? | ? | New record + invitation | ADMIN |
| (new) | **HR**: PENDING (Q3) | none | ? | ? | New record + invitation | HR (+ EMPLOYEE) |
| (new) | **Operations Head**: PENDING (Q3) | none | ? | ? / a Director | New record + invitation | OPERATIONS_HEAD (+ EMPLOYEE) |
| (later) | **Finance users**: DEFERRED | none | none | none | none | Explicit Finance / `TdsAccess` grants |

Facts from the local development data (read-only inspection):
- No department has a head set.
- Finance & Accounts and Marketing have no members.
- `ReportingHistory` is empty.
- Only ML-F01 is linked to a Supabase account.

---

## 4. Technical design (TECHNICAL)

### 4.1 Schema (additive; Milestone 7B)

**New tables:**
- `Role`, `Permission`, `RolePermission` (with scope)
- `EmployeeRole`
- `PermissionBundle` + `BundlePermission`
- `EmployeePermissionGrant` (permission **or** bundle; optional department; `protected`)
- `DepartmentAccessGrant`
- `LeaveApproval` (stage, actor, decision, comment, timestamp; escalation rows)
- `AttendanceCorrectionRequest` (requested change, reason, stage, reviewer, decision, `escalatedAt`, administrative-correction flag)

**Changes to existing tables:**
- **`Employee.isDemo Boolean @default(false)`.** Existing rows are classified only from the Founder's verified list. This is never inferred.
- `LeaveRequest`: add `currentStage`, `cancelledAt`, `cancelledById`; add statuses CANCELLED and IN_REVIEW.

**Rules:**
- `Employee.role` is retained as a legacy display field. The RBAC tables are the authority.
- The catalogue seeds ADMIN, HR, OPERATIONS_HEAD and FINANCE roles and the protected ELEVATED_DIRECTOR bundle, **with no assignments**.

### 4.2 Assignments, expiry and grants

- **Expiry is checked at request time.** A role or grant is active only if `revokedAt IS NULL AND validFrom <= now AND (validTo IS NULL OR validTo > now)`. Nothing is cached across requests.
- **Millisecond precision (7B-H2, approved Option A).** `now` above is `now()::timestamptz(3)`, the precision of the stored `validFrom` and `validTo` columns. This fixes the same-transaction issue: a row stored with the database default `validFrom` is active immediately in the transaction that created it. Approved boundary: a row may become active up to 0.5 ms earlier than its stored `validFrom` and may expire up to 0.5 ms later than its stored `validTo`. Future-dated rows stay inactive, and expired rows stay inactive under the normalized comparison. Application code must not supply a JavaScript-clock `validFrom` for an immediate assignment or grant: it omits `validFrom` and lets the database default apply. Details: RBAC.md section 13.
- **Transaction-safe reassignment:** revoke the old row (`revokedAt`, `revokedById`, `revokeReason`) and insert the new row in **one transaction**. The partial unique index "one active (employee, role)" blocks duplicates. Concurrent changes run under SERIALIZABLE, with conflicts returned as 409.
- **Self-grants are blocked** in application code **and** by a database check (`grantedById <> employeeId`, `assignedById <> employeeId`).
- **Delegation:** a grantor can grant only permissions they currently hold, within their own scope.
  - Admin and HR can never grant Finance or protected items.
  - Only the Founder can create, change or revoke protected grants.
- **Demo guard:** assignments to `isDemo = true` employees are rejected, in the API and by the database.
- **Reporting changes:** update the manager or director and append to `ReportingHistory` in the same transaction.
- **Pending approvals** are re-resolved at decision time: the current manager or approver acts, and the change is recorded.
- **Deactivation and unlinking are separate, safe operations:**
  - Deactivation (status INACTIVE, with role and grant revocation) is one audited operation.
  - Unlinking the Supabase account uses the existing audited unlink path, as its own explicit step.
  - Neither deletes history. Authentication already rejects INACTIVE employees.
- **Audit:** every grant, revoke, assignment, reassignment, deactivation, unlink and correction writes an `AuditLog` row, and history rows are never deleted. **Review database ownership** before revoking DELETE on audit and history tables from the application role, because the app currently connects as the owner of those tables.

### 4.3 Authorization helpers (Milestone 7C)

`src/lib/authz-core.ts` (pure, dependency-injected) + `src/lib/authz.ts` (Prisma wiring):

- `loadActorContext(employeeId)`: active roles, effective permission scopes, direct reports, indirect reports, `reportingDirectorId` assignees, department grants, protected flags. Loaded once per request.
- `requirePermission(permission, opts)`: builds on the existing `requireUser()`; the existing 401 and 403 behaviour is unchanged.
- `canAccessRecord(ctx, permission, subject)`: allow, forbidden or not_found (404).
- `scopeWhere(ctx, permission, model)`: a Prisma `where` that query filters can only narrow.
- `assertCanGrant(ctx, target, item)` and `pickWritable(body, allowlist)`.

### 4.4 Shubham Sir's TDS and account-management access (roadmap)

There are two current code blockers. Each is fixed only in its approved milestone:

1. **Account management. Resolved in Step 8.0; the legacy helper was removed in Phase 8.3.**
   - The 4 `/api/admin/employees/*` routes authorize through `requirePermission('accounts.link.manage')` (`src/lib/account-link-server.ts`), held by FOUNDER and ELEVATED_DIRECTOR.
   - Only the Founder can unlink or modify the Founder (Founder-record guard).
   - The linking logic and tokens are unchanged. Regression tests cover both actors.
   - The obsolete `requireFounderRole`, `requireFounder` and `resolveCurrentFounder` helpers, and `AUTH_ERRORS.founderOnly`, have been removed. They trusted the legacy `Employee.role` column.
   - **Founder authorization is exclusively RBAC-based:** the protected FOUNDER role (`public.rbac_is_founder`), assigned and revoked only by the database owner, plus the permission engine in `src/lib/authz-core.ts`. `Employee.role` is display-only and never authorizes anything.
2. **TDS.** `src/lib/tds-auth.ts` treats only `Employee.role === 'FOUNDER'` as TDS ADMIN.
   - **Step 8.8:** make the check RBAC-aware, so FOUNDER and ELEVATED_DIRECTOR get full TDS access.
   - Keep the separate TDS login. `TdsAccess` remains the grant mechanism for future Finance users.
   - The TDS bootstrap remains Founder-only (recommended).

### 4.5 Route roadmap (all 42 handlers remain locked until each step is approved)

| Step | Routes |
|---|---|
| 8.0 | Account-management routes → `accounts.link.manage` (Shubham Sir access) |
| 8.1 | Employees, employee details, departments, hierarchy |
| 8.2 | Tasks, task details |
| 8.3 | Daily reports |
| 8.4 | Attendance + corrections (7-day window, 2-working-day escalation, HR admin corrections); leave + mandatory four-stage approvals. **Blocked until HR and Operations Head exist** (Q3, Q5–Q7). Member 2 routes. |
| 8.5 | Meetings, action-to-task, notifications |
| 8.6 | Reports |
| 8.7 | Sales (Member 2 routes; Q4) |
| 8.8 | TDS RBAC integration (Founder + ELEVATED_DIRECTOR full; `TdsAccess` for Finance users) |

Each step: restore the original handler, remove trust in client-supplied IDs, apply `requirePermission`, `scopeWhere` and `pickWritable`, run the route test matrix, review, then unlock with approval.

---

## 5. Risks and migration prerequisites

| # | Risk | Mitigation |
|---|---|---|
| R1 | Production roles assigned to demo records | `isDemo` + verified-real list; demo guard in the API and database |
| R2 | Leave enabled without HR or Operations Head | `/api/leave` stays locked until both exist; stages never auto-skipped |
| R3 | Shubham Sir self-modification or Founder takeover | Protected bundle is Founder-only; database check grantor ≠ grantee; guard on Founder records; tests |
| R4 | Two sources of truth (legacy `Employee.role` vs RBAC tables) | RBAC tables are authoritative; the legacy field is display-only |
| R5 | Original handlers trust client-supplied IDs | Rewrite, not unlock; tests per route |
| R6 | TDS dual authorization | Step 8.8 with its own review; separate login retained |
| R7 | Concurrent approvals and reassignments | SERIALIZABLE and row locks; real-PostgreSQL tests |
| R8 | Frontend vs server permission drift (Member 2) | Milestone 9 drives the UI from a server permissions endpoint |
| R9 | Undefined working-day calendar | Q5 must be answered before attendance escalation is built |

**Migration prerequisites (7B / 7D):**
1. Drift and fingerprint check on `awfishub_dev`.
2. Verification on temporary databases only (apply, re-apply, rollback rehearsal).
3. Fresh verified backup before any deploy.
4. Additive-only changes, with row-level security enabled and `anon`/`authenticated` access revoked on every new table.
5. Ownership review before any audit-log privilege restriction.
6. Checksums recorded after deploy.
7. Employee mapping only from the Founder-approved verified-real list.
