# Member 2 – Draft API Contracts (Milestone 2)

**Date:** 2026-12-04
**Status:** DRAFT for review with Member 1. Nothing here is implemented or approved.
**Inputs:**
- [MEMBER_2_MODULE_AUDIT.md](./MEMBER_2_MODULE_AUDIT.md)
- Member 1's planning documents: [DATABASE_ARCHITECTURE.md](../../DATABASE_ARCHITECTURE.md), [POSTGRESQL_SCHEMA_PROPOSAL.md](../../POSTGRESQL_SCHEMA_PROPOSAL.md), [EXISTING_MODEL_MAPPING.md](../../EXISTING_MODEL_MAPPING.md). These are currently untracked files at the repo root, not in `docs/database/`.

Each endpoint is labelled with one of:
- **READY**: buildable on the current Prisma schema once Member 1's auth helper exists.
- **SCHEMA**: blocked on a schema change listed in §13.
- **DECISION**: blocked on a business decision listed in §14.

No existing route has a frontend caller (see audit §1). Replacing their request and response shapes therefore breaks nothing in the UI.

---

## 1. Common Conventions

### 1.1 Identity and authorization
- Every route calls Member 1's auth helper first (§2). Unauthenticated requests get a **401**.
- The **actor is always the session employee**. The server ignores and never reads body or query fields named `employeeId`, `approvedById`, `reviewedById`, `conductedById` or `visitedById` when they identify the actor.
- Record-level scope is resolved on the server (§3). A record outside the actor's scope returns **404**, not 403, so its existence is not revealed. A record the actor can see but cannot act on returns **403**.
- Mutating routes also check same-origin, as the TDS routes do today, until Member 1 provides a CSRF strategy.

### 1.2 Formats
| Kind | Wire format | Notes |
|---|---|---|
| Business date | `"YYYY-MM-DD"` | Matches Member 1's `date` columns. "Today" is computed on the server in `COMPANY_TIMEZONE` (value pending, §14-D1). |
| Instant | ISO-8601 UTC string, e.g. `"2026-12-04T09:05:00.000Z"` | `timestamptz` |
| Money | Decimal **string** `"125000.00"` plus `currencyCode: "INR"` | Matches Member 1's `numeric(18,2)`. Never a JS float on the wire. |
| Duration | Integer minutes (`workedMinutes`) | Matches Member 1's attendance proposal |
| IDs | UUID strings | Business numbers (`leaveNumber` etc.) are separate fields |
| Enums | `UPPER_SNAKE_CASE` codes | The UI maps codes to display labels |

### 1.3 Envelopes
```ts
// Single resource
type Ok<T> = T;                                   // 200 or 201

// Lists (cursor pagination; limit defaults to 25, max 100)
type Page<T> = { data: T[]; nextCursor: string | null };

// Errors (every 4xx/5xx)
type ApiError = {
  error: {
    code: string;                                 // stable machine code, see 1.4
    message: string;                              // safe for display; no internals
    fields?: Record<string, string>;              // per-field validation messages
  };
};
```

### 1.4 Standard error codes
| HTTP | `code` | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Body or query fails validation (`fields` populated) |
| 401 | `UNAUTHENTICATED` | No or invalid session |
| 403 | `FORBIDDEN` | In scope but lacks the permission or action |
| 403 | `SELF_APPROVAL_FORBIDDEN` | The actor tries to approve or review their own record |
| 404 | `NOT_FOUND` | Missing or out of scope |
| 409 | `INVALID_STATE` | Illegal status transition |
| 409 | `CONFLICT` | Uniqueness clash, e.g. a duplicate college name |
| 409 | module-specific codes | Listed per endpoint |
| 500 | `INTERNAL` | Unexpected error. The server logs it without echoing request bodies. |

### 1.5 Shared response fragments
```ts
// Safe projection of an employee. Never a full Employee row (the legacy `password` column exists today).
type EmployeeSummary = { id: string; employeeNumber: string; name: string; designation: string | null; departmentId: string | null };
type CollegeSummary  = { id: string; name: string; city: string; state: string };
```

### 1.6 Side effects
- Notifications go through a server-side `notify(recipientId, {...})` helper inside the same transaction. No route lets a client create a notification.
- Approvals, reviews, status changes and asset custody changes write an `AuditLog` entry through Member 1's audit helper (§2).

---

## 2. Interfaces Requested from Member 1

Member 2 code will depend only on these interfaces. Member 1 chooses the names and locations. The signatures below say what Member 2 needs.

```ts
// Throws 401 if there is no valid Supabase session or no active Employee mapped to it.
requireEmployee(req: Request): Promise<SessionEmployee>;
type SessionEmployee = { id: string; departmentIds: string[]; permissions: Set<string> };

// Throws 403 when the permission code is missing.
requirePermission(actor: SessionEmployee, code: PermissionCode): void;

// Resolves which employees' records the actor may see for a permission.
resolveEmployeeScope(actor: SessionEmployee, code: PermissionCode):
  Promise<{ kind: 'ALL' } | { kind: 'EMPLOYEES'; employeeIds: string[] }>;

// Hierarchy check (direct or indirect manager/director), used by approvals and reviews.
isInReportingLine(managerId: string, employeeId: string): Promise<boolean>;

// Shared helpers
EMPLOYEE_SUMMARY_SELECT: Prisma.EmployeeSelect;
writeAudit(tx, entry: { actorId; action; entity; entityId; details? }): Promise<void>;
notify(tx, recipientId: string, n: { title; message; type; linkUrl? }): Promise<void>;
```

Member 1 also needs to decide whether request validation uses `zod` (a new dependency, which touches `package.json`) or hand-written validators like the TDS routes. These contracts work with either.

---

## 3. Proposed Permission Codes (for Member 1's `permissions` catalogue)

The codes follow the `module.action` style of Member 1's `permissions.code`. Scope suffixes mean:
- `own`: records the actor owns or is assigned to.
- `team`: records in the actor's reporting line.
- `all`: every record, constrained by department grants.

| Code | Grants |
|---|---|
| `attendance.self` | Check in, check out, view own attendance |
| `attendance.view_team` / `attendance.view_all` | Roster and history of others |
| `leave.self` | Apply for, view and cancel own leave |
| `leave.approve_team` / `leave.approve_all` | Approve or decline leave in scope |
| `leave.view_all` | HR view of all leave |
| `daily_report.self` | Submit and edit own reports |
| `daily_report.review_team` / `daily_report.view_all` | Review in scope, or read all |
| `sales.own` | Create and manage own visits, leads and follow-ups |
| `sales.view_team` / `sales.manage_team` | Read in scope, or reassign and edit in scope |
| `sales.view_all` | Read everything |
| `sales.colleges.manage` | Create, edit and archive colleges and contacts |
| `sales.targets.manage` | Set targets |
| `sales.financials.view` | See deal values, revenue and targets |
| `lms.view` / `lms.manage` | Read catalogue / administer the LMS |
| `lms.faculty` | Act on **assigned batches only** |
| `events.view` / `events.manage` / `events.financials.view` | Read events / administer events / see expense fields |
| `assets.self` / `assets.manage` / `assets.financials.view` | Own assets and return requests / administer assets / see purchase value |

---

## 4. Attendance

> **IMPLEMENTED 2026-12-04.** See [modules/ATTENDANCE.md](./modules/ATTENDANCE.md) for the final endpoints. Differences from this draft:
> - A4 is now `GET /api/attendance/roster` (statuses include `NOT_CHECKED_IN`).
> - `GET /api/attendance/summary` was added for monthly summaries.
> - Permissions use the temporary `access.ts` rules instead of permission codes.

```ts
type AttendanceStatus = 'PRESENT' | 'LATE' | 'HALF_DAY' | 'ABSENT' | 'ON_LEAVE';
type AttendanceRecord = {
  id: string; employee: EmployeeSummary; workDate: string;
  checkInAt: string | null; checkOutAt: string | null; workedMinutes: number | null;
  status: AttendanceStatus; location: string | null;
};
```

| # | Method & path | Permission | Request | Response | Rules and errors | Label |
|---|---|---|---|---|---|---|
| A1 | `POST /api/attendance/check-in` | `attendance.self` | `{ location?: string ≤120 }` | 201 `AttendanceRecord` | The server sets the date and time. **409 `ALREADY_CHECKED_IN`** if today's record exists; the record is never overwritten. Status is `PRESENT`; the `LATE` rule is pending (D2). | READY |
| A2 | `POST /api/attendance/check-out` | `attendance.self` | `{}` | 200 `AttendanceRecord` | **409 `NOT_CHECKED_IN`**, **409 `ALREADY_CHECKED_OUT`**. `workedMinutes = checkOut − checkIn`. | READY |
| A3 | `GET /api/attendance/me?from&to` | `attendance.self` | Dates. Default is the current month. Range ≤ 93 days. | `AttendanceRecord[]` | Own records only | READY |
| A4 | `GET /api/attendance/roster?date&departmentId?` | `attendance.view_team\|all` | `date` defaults to today | `{ date; rows: { employee: EmployeeSummary; record: AttendanceRecord \| null; leave: LeaveSummary \| null; dayStatus: 'PRESENT'\|'ON_LEAVE'\|'WEEKLY_OFF'\|'ABSENT'\|'NOT_YET' }[] }` | Rows limited to the resolved scope. `dayStatus` mirrors the HRDashboard groups. | READY (`WEEKLY_OFF` is DECISION L1) |
| A5 | `GET /api/attendance?employeeId&from&to` | `attendance.view_team\|all` | | `AttendanceRecord[]` | 404 if the employee is out of scope | READY |

There are **no update or delete endpoints**, per the agreed rule that submitted attendance is not editable. HR correction is not in this contract until D3 is decided. The old `POST /api/attendance {type}` and its hardcoded date are retired.

---

## 5. Leave

> **IMPLEMENTED 2026-12-04 (Policy A).** See [modules/LEAVE.md](./modules/LEAVE.md) for the final endpoints. Differences from this draft: `totalDays` is a number (multiple of 0.5); `decisionComment` is replaced by `rejectionReason` (the approve comment is kept in the history); L7 is `GET /api/leave/balance?year&employeeId` (approvers can ask for in-scope employees); new `GET /api/leave/{id}` returns detail + history; paging uses `{ data, nextCursor }`; extra 409 `NOT_ELIGIBLE` during probation. No schema change (see LEAVE.md §4).

```ts
type LeaveType   = 'PAID' | 'UNPAID' | 'HALF_DAY' | 'WEEKLY_OFF';      // pending L1. Legacy DB values: CASUAL/SICK/PRIVILEGE/UNPAID
type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';  // UI shows REJECTED as "Declined"
type LeaveRequest = {
  id: string; leaveNumber: string; employee: EmployeeSummary;
  leaveType: LeaveType; startDate: string; endDate: string;
  halfDayPortion: 'FIRST_HALF' | 'SECOND_HALF' | null;
  totalDays: string;                         // decimal string, e.g. "0.5"
  reason: string; status: LeaveStatus;
  decidedBy: EmployeeSummary | null; decidedAt: string | null; decisionComment: string | null;
  cancelledAt: string | null; createdAt: string;
};
type LeaveSummary = Pick<LeaveRequest, 'id' | 'leaveType' | 'startDate' | 'endDate' | 'halfDayPortion' | 'status'>;
type LeaveBalance = {                         // same fields as the UI's PaidLeaveStatus
  year: number; eligibilityDate: string | null; isEligible: boolean;
  entitledDays: string; approvedPaidDays: string; pendingPaidDays: string; remainingDays: string; reason: string;
};
```

| # | Method & path | Permission | Request | Response | Rules and errors | Label |
|---|---|---|---|---|---|---|
| L1 | `POST /api/leave` | `leave.self` | `{ leaveType; startDate; endDate; halfDayPortion?; reason: 3–1000 chars }` | 201 `LeaveRequest` | The applicant is the actor. `startDate ≤ endDate`. `HALF_DAY` requires one date and a portion; other types forbid a portion. **`totalDays` is computed by the server.** **409 `OVERLAPPING_LEAVE`** on overlap with own PENDING or APPROVED leave. **409 `INSUFFICIENT_BALANCE`** for PAID (D5). Notifies the approver (D4). `leaveNumber` comes from a DB sequence, not `count()+1`. | SCHEMA (§13 L-a, L-b) + DECISION |
| L2 | `GET /api/leave/me?status&year` | `leave.self` | | `LeaveRequest[]` | Own only | READY |
| L3 | `POST /api/leave/{id}/cancel` | `leave.self` | `{}` | 200 `LeaveRequest` | **Owner only** (404 otherwise). **Only from `PENDING`**, otherwise 409 `INVALID_STATE`. Sets `cancelledAt`. | SCHEMA (`CANCELLED`) |
| L4 | `GET /api/leave/approvals?status=PENDING` | `leave.approve_team\|all` | | `Page<LeaveRequest>` | Scope from §2. Excludes the actor's own requests. | READY |
| L5 | `POST /api/leave/{id}/approve` | `leave.approve_team\|all` | `{ comment?: ≤500 }` | 200 `LeaveRequest` | **403 `SELF_APPROVAL_FORBIDDEN`** if the actor is the applicant. Only `PENDING`, otherwise 409. One transaction: status update, balance (if a ledger is approved), `notify(applicant)` and audit. | READY (approver rule D4) |
| L6 | `POST /api/leave/{id}/reject` | `leave.approve_team\|all` | `{ reason: 3–500 }` (required) | 200 `LeaveRequest` | Same rules as L5 | READY |
| L7 | `GET /api/leave/balance/me?year` | `leave.self` | | `LeaveBalance` | Computed with the current `lib/leave.ts` rules if they are approved | DECISION (D5) |
| L8 | `GET /api/leave?employeeId&status&from&to` | `leave.view_all` (or `approve_*` within scope) | | `Page<LeaveRequest>` | HR listing | READY |

The old `PATCH /api/leave`, which accepted any status from anyone, is retired.

---

## 6. Daily Reports

```ts
type DailyReportStatus = 'SUBMITTED' | 'REVIEWED' | 'CHANGES_REQUESTED';
type DailyReport = {
  id: string; employee: EmployeeSummary; reportDate: string;
  tasksWorkedOn: string[]; tasksCompleted: string[]; tasksPending: string[];   // free text now; task links later (Member 1's daily_report_tasks)
  timeSpentHours: string; workDescription: string; challengesFaced: string | null; planForTomorrow: string | null;
  status: DailyReportStatus; reviewComments: string | null; reviewedBy: EmployeeSummary | null; reviewedAt: string | null;
};
```

| # | Method & path | Permission | Request | Response | Rules and errors | Label |
|---|---|---|---|---|---|---|
| R1 | `POST /api/daily-reports` | `daily_report.self` | `{ reportDate?; tasksWorkedOn?; tasksCompleted?; tasksPending?; timeSpentHours: 0–24; workDescription: 10–5000; challengesFaced?; planForTomorrow? }` | 201 `DailyReport` | Date defaults to today. Back-dating window pending (D6). **409 `REPORT_EXISTS`** for the same date; R2 is the edit path. Notifies the manager. | READY |
| R2 | `PUT /api/daily-reports/{id}` | `daily_report.self` | Same fields as R1, except the date | 200 | Owner only. Allowed only in `SUBMITTED` or `CHANGES_REQUESTED`; resets the status to `SUBMITTED`. **409 `INVALID_STATE`** once `REVIEWED`. | READY (D6) |
| R3 | `GET /api/daily-reports/me?from&to` | `daily_report.self` | | `DailyReport[]` | | READY |
| R4 | `GET /api/daily-reports?date&departmentId&employeeId` | `daily_report.review_team\|view_all` | | `{ reports: DailyReport[]; missing: EmployeeSummary[] }` | `missing` only when `date` is given, limited to scope | READY |
| R5 | `POST /api/daily-reports/{id}/review` | `daily_report.review_team` | `{ status: 'REVIEWED'\|'CHANGES_REQUESTED'; comments? }` | 200 | `comments` is required for `CHANGES_REQUESTED`. 403 `SELF_APPROVAL_FORBIDDEN`. The reviewer must be in the employee's reporting line. Notifies the employee. | READY |

---

## 7. Notifications

Ownership is unconfirmed (audit §9.5). This is a proposed contract.

```ts
type Notification = { id: string; title: string; message: string; type: string; linkUrl: string | null; readAt: string | null; createdAt: string };
```

| # | Method & path | Request | Response | Rules | Label |
|---|---|---|---|---|---|
| N1 | `GET /api/notifications/me?unreadOnly&cursor&limit` | | `Page<Notification> & { unreadCount: number }` | Recipient = actor | READY |
| N2 | `POST /api/notifications/{id}/read` | `{}` | 200 `Notification` | 404 if not the actor's | READY |
| N3 | `POST /api/notifications/me/read-all` | `{}` | `{ updated: number }` | Affects only the actor's notifications. The current route marks every user's notifications as read. | READY |

The public `POST /api/notifications` is **removed** and replaced by the server-side `notify()` helper (§2).

---

## 8. Sales and College

**Scope rule for all sales lists:**
- `sales.own`: records where the actor is the visitor, assignee or conductor.
- `sales.view_team`: plus the actor's reporting line.
- `sales.view_all`: everything.

**Money fields** (`estimatedDealValue`, revenue) are omitted from responses unless the actor has `sales.financials.view` (D8).

Phase A uses the current schema. Phase B needs the §13 S-items.

### 8.1 Colleges and contacts
```ts
type College = CollegeSummary & { code: string | null; address: string | null; website: string | null;
  tier: 'TIER_1'|'TIER_2'|'TIER_3'; type: 'ENGINEERING'|'MANAGEMENT'|'ARTS_SCIENCE'|'UNIVERSITY'|'POLYTECHNIC';
  status: 'ACTIVE'|'INACTIVE'; notes: string | null;
  counts: { visits: number; fdpSessions: number; agreements: number; openLeads: number } };
type CollegeContact = { id: string; collegeId: string; name: string; designation: string; department: string | null; phone: string; email: string; isPrimary: boolean };
```

| # | Method & path | Permission | Request | Response | Rules and errors | Label |
|---|---|---|---|---|---|---|
| C1 | `GET /api/sales/colleges?search&state&city&tier&type&status` | `sales.own`+ | | `Page<College>` | Counts only; no full relation dumps | READY |
| C2 | `GET /api/sales/colleges/{id}` | `sales.own`+ | | `College & { contacts; recentVisits (10); fdpSessions; agreements; leads (summary) }` | Nested lists are filtered by sales scope | READY |
| C3 | `POST /api/sales/colleges` | `sales.colleges.manage` | `{ name: 2–200; code?: 2–20 [A-Z0-9-]; state; city; address?; website? (URL); tier?; type?; notes? }` | 201 `College` | **409 `CONFLICT`** on a case-insensitive duplicate name or code. The code is **not** derived from the name. | READY |
| C4 | `PATCH /api/sales/colleges/{id}` | `sales.colleges.manage` | Partial of C3 | 200 | Same uniqueness rules | READY |
| C5 | `POST /api/sales/colleges/{id}/archive` | `sales.colleges.manage` | `{}` | 200 | Sets `INACTIVE`. **No hard delete**, because TDS and sales history reference colleges. | READY |
| C6 | `GET\|POST /api/sales/colleges/{id}/contacts` | read `sales.own`+ / write `sales.colleges.manage` (D9) | `{ name; designation; department?; phone; email; isPrimary? }` | `CollegeContact[]` / 201 | `isPrimary=true` clears the other primaries in the same transaction | READY |
| C7 | `PATCH\|DELETE /api/sales/contacts/{id}` | `sales.colleges.manage` | Partial | 200 / 204 | | READY |

### 8.2 Visits
```ts
type CollegeVisit = { id: string; college: CollegeSummary; visitedBy: EmployeeSummary; visitDate: string;
  contactPersonName: string; contactDesignation: string; contactPhone: string | null; contactEmail: string | null;
  purpose: string; discussionDetails: string; outcome: VisitOutcome; interestLevel: 'HIGH'|'MEDIUM'|'LOW';
  nextFollowupDate: string | null; status: 'SCHEDULED'|'COMPLETED' };
type VisitOutcome = 'POSITIVE'|'NEUTRAL'|'FOLLOWUP_REQUIRED'|'CLOSED_DEAL'|'NOT_INTERESTED';  // the UI has 7 values (§13 S-c)
```

| # | Method & path | Permission | Request | Response | Rules | Label |
|---|---|---|---|---|---|---|
| V1 | `GET /api/sales/visits?collegeId&from&to&outcome&visitedById` | `sales.own`+ | | `Page<CollegeVisit>` | `visitedById` must be within scope | READY |
| V2 | `GET /api/sales/visits/{id}` | `sales.own`+ | | `CollegeVisit` | | READY |
| V3 | `POST /api/sales/visits` | `sales.own` | Fields above, without `visitedBy`; plus `saveContact?: boolean` | 201 | Visitor = actor. `nextFollowupDate ≥ visitDate`. The optional contact upsert runs in the same transaction. | READY |
| V4 | `PATCH /api/sales/visits/{id}` | owner or `sales.manage_team` | Partial | 200 | | READY |
| V5 | `POST /api/sales/visits/{id}/documents` | owner | multipart | `Document` | Needs Member 1's Storage and `documents` tables | SCHEMA |

### 8.3 FDP sessions
| # | Method & path | Permission | Notes | Label |
|---|---|---|---|---|
| F1 | `GET /api/sales/fdp?collegeId&status&from&to`, `GET /api/sales/fdp/{id}` | `sales.own`+ | Current fields. The trainer is returned as `EmployeeSummary \| null` plus the legacy `trainerName`. | READY |
| F2 | `POST /api/sales/fdp`, `PATCH /api/sales/fdp/{id}` | `sales.own` | `participantsCount ≥ 0`; `0 < durationHours ≤ 24`; `certificatesIssuedCount ≤ participantsCount`. Status: `PLANNED → ONGOING → COMPLETED`. | READY for conducted sessions; the UI's proposal pipeline is SCHEMA + DECISION (S-d) |

### 8.4 Agreements
```ts
type Agreement = { id: string; college: CollegeSummary; agreementType: string; signingDate: string; validityMonths: number;
  expiryDate: string; authorizedSignatoryCompany: string; authorizedSignatoryCollege: string;
  storedStatus: 'ACTIVE'|'RENEWED'|'EXPIRED'; effectiveStatus: 'ACTIVE'|'EXPIRING_SOON'|'EXPIRED'|'RENEWED'; daysToExpiry: number;
  renewalDate: string | null; notes: string | null };
```

| # | Method & path | Permission | Rules | Label |
|---|---|---|---|---|
| G1 | `GET /api/sales/agreements?collegeId&effectiveStatus&expiringWithinDays` | `sales.own`+ | `effectiveStatus` is computed (30-day window, same as today) | READY |
| G2 | `GET /api/sales/agreements/{id}` | `sales.own`+ | | READY |
| G3 | `POST /api/sales/agreements` | `sales.manage_team` (D9) | **The server computes `expiryDate = signingDate + validityMonths`**; a client `expiryDate` is rejected. `validityMonths` 1–120. | READY |
| G4 | `POST /api/sales/agreements/{id}/renew` | `sales.manage_team` | `{ signingDate; validityMonths }`. Proposed: create a new agreement row and mark the old one `RENEWED`, in one transaction, so history is kept. | READY (DECISION on semantics) |
| G5 | Document upload, history log, reference numbers, `TERMINATED`/draft lifecycle | — | §13 S-e | SCHEMA |

### 8.5 Leads and follow-ups
```ts
type LeadStage = 'NEW_LEAD'|'CONTACTED'|'INTERESTED'|'MEETING_SCHEDULED'|'PROPOSAL_SENT'|'NEGOTIATION'|'CONVERTED'|'LOST';
type Lead = { id: string; college: CollegeSummary | null; clientName: string; contactPerson: string; phone: string; email: string;
  interestedService: string; leadSource: string; assignedTo: EmployeeSummary | null; interestLevel: 'HIGH'|'MEDIUM'|'LOW';
  estimatedDealValue?: string; currencyCode?: 'INR'; currentStage: LeadStage; lostReason: string | null;
  lastInteractionDate: string; nextFollowupDate: string | null; notes: string | null };
type LeadFollowup = { id: string; leadId: string; conductedBy: EmployeeSummary; followupDate: string;
  interactionType: 'CALL'|'EMAIL'|'IN_PERSON'|'ONLINE_MEETING'; summary: string;
  outcome: 'POSITIVE'|'NEUTRAL'|'RESCHEDULED'|'CONVERTED'|'DROPPED'; nextFollowupDate: string | null };
```

| # | Method & path | Permission | Rules and errors | Label |
|---|---|---|---|---|
| E1 | `GET /api/sales/leads?stage&assignedToId&due=overdue\|today\|week&search` | `sales.own`+ | Scoped | READY |
| E2 | `GET /api/sales/leads/{id}` | `sales.own`+ | Includes `followups: LeadFollowup[]` | READY |
| E3 | `POST /api/sales/leads` | `sales.own` | Without `sales.manage_team`, the assignee is forced to the actor. With it, the assignee must be in scope. `email` and `phone` validated. `estimatedDealValue ≥ 0`. Notifies the assignee if it isn't the actor. | READY |
| E4 | `PATCH /api/sales/leads/{id}` | assignee or `sales.manage_team` | `LOST` requires `lostReason`. Leaving `CONVERTED` or `LOST` requires `sales.manage_team` (D10). Invalid stage → 400. | READY |
| E5 | `POST /api/sales/leads/{id}/assign` | `sales.manage_team` | `{ assignedToId }` in scope. Notifies the new assignee. Audited. | READY |
| E6 | `POST /api/sales/leads/{id}/followups` | assignee or `sales.manage_team` | Conductor = actor. **One transaction**: insert the follow-up and update the lead's `lastInteractionDate` and `nextFollowupDate`. | READY |
| E7 | `GET /api/sales/follow-ups?due&assignedToId` | `sales.own`+ | Lead follow-ups only in Phase A. Follow-ups linked to visits, FDP, tie-ups and agreements are §13 S-f. | READY / SCHEMA |

### 8.6 Targets and performance
| # | Method & path | Permission | Rules | Label |
|---|---|---|---|---|
| T1 | `GET /api/sales/targets?year&month&employeeId&departmentId` | `sales.own` (own) / `sales.view_team`+ | Returns targets plus **computed** achievements from visits, FDPs, agreements and converted leads in the period. The stored `achieved*` columns are ignored (D11). | READY |
| T2 | `PUT /api/sales/targets` | `sales.targets.manage` | `{ scope: { employeeId } \| { departmentId }; year; month 1–12; targetVisits; targetFDPs; targetAgreements; targetRevenue }`. Upsert by scope and period, in a transaction until the unique constraint S-h exists. | READY |
| T3 | `GET /api/sales/performance?year&month&departmentId` | `sales.view_team`+ | DB aggregation, scoped. Employee data uses `EmployeeSummary` only. Revenue requires `sales.financials.view`. | READY |

---

## 9. LMS (provisional; follows Member 1's §7 tables)

**Scope rule:**
- `lms.manage`: everything.
- `lms.faculty`: only batches where the actor has an active `batch_faculty` row. Every other batch returns 404.
- `lms.view`: catalogue only.

| # | Method & path | Permission | Request / response highlights | Label |
|---|---|---|---|---|
| M1 | `GET\|POST /api/lms/programmes`, `PATCH /api/lms/programmes/{id}` | view / manage | `{ code; name; description?; status; startDate?; endDate? }` | SCHEMA |
| M2 | `GET\|POST /api/lms/programmes/{id}/specializations`, `PATCH /api/lms/specializations/{id}` | view / manage | Unique `(programmeId, code)` → 409 | SCHEMA + DECISION (S-i) |
| M3 | `GET\|POST /api/lms/courses`, `GET\|PATCH /api/lms/courses/{id}` | view / manage | `{ code; name; specializationId?; duration; status; curriculum? }`. The `slug` the UI routes on is derived from `code`. | SCHEMA |
| M4 | `GET\|POST /api/lms/batches`, `GET\|PATCH /api/lms/batches/{id}` | faculty (assigned) / manage | `{ courseId; code; name; startDate ≤ endDate; capacity ≥ 1; deliveryMode; status; schedule? }`. The response includes counts: enrolled, sessions done/total, attendance average. | SCHEMA |
| M5 | `POST /api/lms/batches/{id}/faculty`, `DELETE /api/lms/batches/{id}/faculty/{employeeId}` | manage | `{ employeeId; role }`. 409 if already active. Ending an assignment sets `validTo` and keeps history. | SCHEMA |
| M6 | `GET\|POST /api/lms/students`, `GET\|PATCH /api/lms/students/{id}`, `POST /api/lms/students/import` | manage (faculty: read only, students in own batches) | Import returns `{ created; skipped: { row; reason }[] }`. PII visibility depends on D12. | SCHEMA + DECISION |
| M7 | `GET\|POST /api/lms/batches/{id}/enrollments`, `PATCH /api/lms/enrollments/{id}` | manage | Unique `(studentId, batchId)` → 409. 409 `BATCH_FULL` at capacity. | SCHEMA |
| M8 | `GET\|POST /api/lms/batches/{id}/sessions`, `PATCH /api/lms/sessions/{id}` | faculty (assigned) / manage | Schedule and reschedule. Status `SCHEDULED\|COMPLETED\|CANCELLED\|RESCHEDULED`. | SCHEMA |
| M9 | `GET\|PUT /api/lms/sessions/{id}/attendance` | faculty (assigned) | Bulk `{ records: { studentId; status: 'PRESENT'\|'ABSENT'\|'LATE'\|'EXCUSED' }[] }`. Students must be enrolled in that batch (400 otherwise). `recordedBy` = actor. Idempotent upsert on `(sessionId, studentId)`. | SCHEMA |
| M10 | `GET\|POST /api/lms/batches/{id}/assessments`, `PATCH /api/lms/assessments/{id}` | faculty (assigned) / manage | `{ title; type; maxScore > 0; dueAt; status }` | SCHEMA |
| M11 | `GET\|PUT /api/lms/assessments/{id}/results` | faculty (assigned) | Bulk `{ results: { studentId; score (0..maxScore); feedback? }[] }`. `gradedBy` = actor. | SCHEMA |
| M12 | `GET /api/lms/batches/{id}/progress`, `GET /api/lms/students/{id}/progress` | faculty (assigned) / manage | `{ student; attendancePct; avgScorePct; progressPct; status: 'ACTIVE'\|'AT_RISK'\|'COMPLETED' }`. The at-risk threshold is pending; the UI uses attendance < 75 %. | SCHEMA + DECISION |

---

## 10. Events (provisional; follows Member 1's §8 `events`, `event_departments`, `event_participants`)

```ts
type Event = { id: string; code: string; name: string; eventType: string; startAt: string; endAt: string | null; venue: string;
  organizer: EmployeeSummary | null; externalOrganizerName: string | null; externalOrganizerOrganization: string | null;
  departmentIds: string[]; boothDetails: string | null; status: 'UPCOMING'|'ONGOING'|'COMPLETED'|'CANCELLED';
  leadMetrics?: { collected: number; qualified: number; conversions: number };          // §13 V-b
  expense?: { amount: string; currencyCode: string } };                                // only with events.financials.view
```

| # | Method & path | Permission | Rules | Label |
|---|---|---|---|---|
| V-1 | `GET /api/events?status&from&to&departmentId`, `GET /api/events/{id}` | `events.view` | `expense` is stripped unless the actor has `events.financials.view` (matches today's Chairperson-only UI) | SCHEMA |
| V-2 | `POST /api/events`, `PATCH /api/events/{id}` | `events.manage` | `endAt ≥ startAt`. At least one organizer: an employee or an external name. | SCHEMA |
| V-3 | `PUT /api/events/{id}/departments` | `events.manage` | `{ departmentIds: string[] }` replaces the set | SCHEMA |
| V-4 | `GET\|POST /api/events/{id}/participants`, `DELETE /api/events/{id}/participants/{participantId}` | view / manage | `{ employeeId; role }`. Unique `(eventId, employeeId)` → 409. | SCHEMA + DECISION (D13) |

---

## 11. Assets (provisional; follows Member 1's §8 `assets` and `asset_assignments`)

```ts
type AssetStatus = 'AVAILABLE' | 'ASSIGNED' | 'RETURN_PENDING' | 'IN_SERVICE' | 'RETIRED';    // §13 X-a
type Asset = { id: string; assetTag: string; name: string; category: string; serialNumber: string | null;
  condition: 'EXCELLENT'|'GOOD'|'NEEDS_SERVICE'; status: AssetStatus;
  currentHolder: EmployeeSummary | null; issueDate: string | null; expectedReturnDate: string | null;
  purchase?: { reference: string | null; date: string | null; value: string; currencyCode: string } };  // only with assets.financials.view
type AssetAssignment = { id: string; employee: EmployeeSummary; issuedAt: string; expectedReturnDate: string | null;
  returnRequestedAt: string | null; returnedAt: string | null; issuedBy: EmployeeSummary; receivedBy: EmployeeSummary | null;
  returnCondition: string | null; notes: string | null };
```

| # | Method & path | Permission | Rules and errors | Label |
|---|---|---|---|---|
| X1 | `GET /api/assets?status&category&holderId&search` | `assets.manage` | All assets | SCHEMA |
| X2 | `GET /api/assets/me` | `assets.self` | Only assets where the actor is the current holder | SCHEMA |
| X3 | `GET /api/assets/{id}` | manage, or the holder | Includes `assignments: AssetAssignment[]` (custody history). Holders see only their own assignment rows. | SCHEMA |
| X4 | `POST /api/assets`, `PATCH /api/assets/{id}` | `assets.manage` | Unique `assetTag` and `serialNumber` → 409. `status` cannot be set directly; it changes only through X5–X7. | SCHEMA |
| X5 | `POST /api/assets/{id}/assign` | `assets.manage` | `{ employeeId; expectedReturnDate? }`. Only from `AVAILABLE`, otherwise **409 `ASSET_NOT_AVAILABLE`**. Creates an assignment row, notifies the employee and writes an audit entry, in one transaction. | SCHEMA |
| X6 | `POST /api/assets/{id}/return-request` | `assets.self` | Current holder only (404 otherwise). `ASSIGNED → RETURN_PENDING`. Notifies the asset admins. | SCHEMA |
| X7 | `POST /api/assets/{id}/return` | `assets.manage` | `{ condition; notes? }`. From `ASSIGNED` or `RETURN_PENDING` → `AVAILABLE` (or `IN_SERVICE` if the condition is `NEEDS_SERVICE`). Closes the assignment and sets `receivedBy` to the actor. | SCHEMA |

---

## 12. Retired or Replaced Endpoints

| Current | Replaced by | Reason |
|---|---|---|
| `POST /api/attendance {type}` | A1, A2 | Hardcoded date; overwrites check-ins |
| `GET /api/attendance` (unscoped) | A3–A5 | Scope |
| `POST/PATCH /api/leave` | L1, L3, L5, L6 | Client actor IDs; any status from anyone |
| `POST/PATCH /api/daily-reports` | R1, R2, R5 | Overwrites reviewed reports; client reviewer ID |
| `GET/POST/PATCH /api/notifications` | N1–N3, `notify()` | Global mark-read; public create |
| `PUT /api/sales/leads` (with `newFollowup`) | E4, E6 | Client conductor ID; no transaction |
| `PUT /api/sales/agreements` | G4 and later lifecycle actions | Arbitrary status writes |
| Existing sales `GET`s | Same paths with scope, pagination and safe selects | Data exposure |

When each replacement ships, the old handler is removed in the same change. No callers exist.

---

## 13. Gaps Between These Contracts and Member 1's Schema Proposal

These are requests to Member 1. Each lists the business source and the contract that needs it.

| ID | Table | Request | Needed by | Source |
|---|---|---|---|---|
| L-a | `leave_requests` | Status vocabulary including **`CANCELLED`**, plus `cancelled_at timestamptz` | L3 | Agreed Employee rule: cancel pending only |
| L-b | `leave_requests` | `half_day_portion text NULL` with CHECK (`FIRST_HALF`/`SECOND_HALF`, required when type is `HALF_DAY`) | L1 | Current UI ([lib/leave.ts](../../src/lib/leave.ts#L151)) |
| L-c | `leave_requests` | `decision_comment text NULL` (approval comment; rejection reason already exists) | L5, L6 | Contract |
| L-d | `leave_number` | A DB-generated sequence or similar collision-safe source | L1 | Audit §3 |
| A-a | `attendance` | Confirm `status` vocabulary; a `WEEKLY_OFF` day status if weekly off stays a leave type | A4 | HRDashboard groups |
| S-c | `college_visits` | Visit outcome vocabulary (UI has 7, DB has 5); `requirements`, `materials_taken`, follow-up owner FK, visit team (`college_visit_members`) | V3 | [salesCRM.ts](../../src/data/mock/salesCRM.ts#L65) |
| S-d | `fdp_sessions` | Proposal-pipeline fields and statuses (or a separate `fdp_proposals` table) | F2 | UI FDP pipeline |
| S-e | `college_agreements` | `reference_number UNIQUE`, `title`, `effective_date`, owner employee FK, draft/terminated statuses, `agreement_events` history | G5 | UI Agreements |
| S-f | `sales_followups` | Polymorphic link (`related_type`, `related_id`) or nullable FKs for visit/FDP/tie-up/agreement; `priority`; `status` | E7 | UI Follow-ups |
| S-g | *(new)* `college_tieups` | Partnership lifecycle, or merge into agreements | — | UI Tie-ups |
| S-h | `sales_targets` | Partial unique indexes on `(employee_id, year, month)` and `(department_id, year, month)` | T2 | Already in Member 1's plan; confirm |
| S-i | `programmes`/`courses` | The UI has a **Provider** level (Provider → Programme → Course) that the proposal lacks. The UI has no Specialization data. | M1–M3 | [course-catalogue.ts](../../src/lib/course-catalogue.ts#L6) |
| S-j | `courses` | `slug`/`code` unique and a curriculum store (modules and topics) | M3 | UI routes `/learning/courses/{slug}` |
| S-k | `batches` | `delivery_mode`, `capacity` | M4 | UI batch fields |
| V-a | `events` | External organizer name and organisation columns; `booth_details` | V-2 | `CompanyEvent` type |
| V-b | `events` | Lead metrics (collected, qualified, conversions): stored counters or links to `sales_leads.event_id`? | V-1 | `CompanyEvent` type |
| X-a | `assets` | Status vocabulary including `RETURN_PENDING`; `serial_number` unique; `current_holder_id` (or derive it from the open assignment) | X5–X7 | Asset UI workflow |
| X-b | `asset_assignments` | `expected_return_date`, `return_requested_at`, `return_condition` | X5–X7 | Asset UI workflow |

---

## 14. Decisions Needed (business owner / Member 1)

| ID | Question | Blocks |
|---|---|---|
| D1 | Company timezone for "today" (attendance, reports) | A1–A4, R1 |
| D2 | Late, half-day and absent thresholds for attendance status | A1 |
| D3 | Can HR or managers correct attendance? If so, who, and with what audit? | (future A6) |
| D4 | Leave approver: reporting manager, director, HR, or a chain? | L1, L4–L6 |
| D5 | Leave policy and balances: UI rule (16 paid days after 6-month probation, pro-rated) vs legacy (12/10/15); ledger table or computed? | L1, L7 |
| D6 | Daily reports: back-dating window; edits after review? | R1, R2 |
| D7 | Who owns `/api/notifications` and `/api/reports`? | §7 |
| D8 | Which roles see deal values and revenue? | §8 |
| D9 | Who creates and edits colleges, contacts and agreements? | C3–C7, G3 |
| D10 | Can a closed lead (CONVERTED or LOST) be reopened, and by whom? | E4 |
| D11 | Sales "achieved" figures: computed from records, or entered manually? | T1 |
| D12 | Student PII: who sees phone and email; retention; are students login users? | M6 |
| D13 | Events: individual participants, departments, or both? | V-4 |
| D14 | Validation library (`zod` vs hand-written) and test framework | All |

---

## 15. Next Steps

1. Member 1 reviews §2 (interfaces), §3 (permission codes) and §13 (schema gaps). Business owner answers §14.
2. Once the auth helper exists and D1 is answered, implement **Attendance A1–A5** (Milestone 3, step 1), followed by daily reports and notifications. These are READY and need no schema change.
3. Leave starts when L-a/L-b land and D4/D5 are answered.
