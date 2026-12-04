# Leave Module — API Reference and Self-Review

**Owner:** Member 2 · **Branch:** `backend/member-2-modules` · **Status:** Backend complete (Phase 3.2). Frontend not yet connected (Phase 7).
**Policy:** Policy A (confirmed 2026-12-04), see §3. **Timezone:** Asia/Kolkata.

## 1. Shared rules

Authentication, authorization scope, error format, same-origin POST check and the 404-for-out-of-scope rule are the same as Attendance (see [ATTENDANCE.md §1](./ATTENDANCE.md)). Specific to leave:

| Item | Rule |
|---|---|
| Identity | The applicant is always the caller. `employeeId`, `status`, `totalDays` or any unknown key in a body → 400. |
| Approvers | Founder and HR (`HR_ADMIN`): anyone. DIRECTOR / SALES_DIRECTOR / MANAGER: their direct reports, plus **regular employees** (`EMPLOYEE`, `SALES_EMPLOYEE`) of their own department. A manager can **see** but not decide a request from their own director or a peer manager (403, "must be approved by HR or the founder"); those go to the Founder/HR. `approvalScope()` in [access.ts](../../../src/server/common/access.ts), temporary until Member 1's RBAC. |
| Self-approval | Never allowed (403 `SELF_APPROVAL_FORBIDDEN`), even for the Founder. |
| State changes | Only `PENDING` can be cancelled, approved or rejected. Done with a conditional update, so two simultaneous approvals give one 200 and one 409. |
| Concurrency | Overlap and balance are re-checked **inside** a serializable write transaction (retried on write conflict), so a double-clicked "Apply" stores one request, and two simultaneous approvals cannot overspend the balance. |
| History | Every create/cancel/approve/reject writes an `AuditLog` row (entity `LeaveRequest`) in the same transaction as the change. |
| Notifications | Apply → reporting manager, else reporting director, else HR. Cancel → the same approvers. Approve/reject → the applicant. Type `LEAVE`, link `/leave`. Same transaction. |
| Database models | `LeaveRequest` (read/write), `AuditLog` (write/read), `Notification` (write), `Employee` (read, safe fields only). **No schema change.** |

```ts
// LeaveRequest (response shape)
{ id, leaveNumber: "LV-2026-001", employee: { id, employeeNumber, name, designation, departmentId },
  leaveType: "PAID"|"UNPAID"|"HALF_DAY"|"WEEKLY_OFF" (old rows may show CASUAL/SICK/...),
  halfDayPortion: "FIRST_HALF"|"SECOND_HALF"|null, startDate: "YYYY-MM-DD", endDate: "YYYY-MM-DD",
  totalDays: number (multiple of 0.5), reason, status: "PENDING"|"APPROVED"|"REJECTED"|"CANCELLED",
  decidedBy: EmployeeSummary|null, decidedAt: ISO|null, rejectionReason: string|null,
  cancelledAt: ISO|null, createdAt: ISO }

// LeaveBalance
{ year, joiningDate, eligibilityDate, isEligible, entitledDays, approvedPaidDays, pendingPaidDays,
  remainingDays /* entitled − approved */, availableToRequestDays /* remaining − pending */, reason }
```

## 2. Endpoints

| # | Endpoint | Purpose | Permission | Query / body | Success | Errors |
|---|---|---|---|---|---|---|
| 1 | `POST /api/leave` | Apply | Any active employee (self) | `{ leaveType, startDate, endDate?, halfDayPortion?, reason 3–1000 }` | 201 `LeaveRequest` | 400 validation; 409 `NOT_ELIGIBLE`, `OVERLAPPING_LEAVE`, `INSUFFICIENT_BALANCE` |
| 2 | `GET /api/leave/me` | Own requests | Self | `?status&year` | 200 `LeaveRequest[]` | 400 |
| 3 | `GET /api/leave/balance` | Paid-leave balance | Self; approvers for in-scope employees | `?year&employeeId` | 200 `LeaveBalance` | 403 (employee asking for others), 404 (out of scope) |
| 4 | `GET /api/leave/approvals` | Pending queue | Approvers | `?cursor&limit≤100` | 200 `{ data, nextCursor }` | 403 |
| 5 | `GET /api/leave` | Team / HR list | Approvers (scope) | `?employeeId&status&from&to&cursor&limit≤100` | 200 `{ data, nextCursor }` | 403, 400 |
| 6 | `GET /api/leave/{id}` | Detail + history | Owner or in-scope approver | — | 200 `{ leave, history, canDecide }` | 404 |
| 7 | `POST /api/leave/{id}/cancel` | Cancel own pending | Owner only | `{}` | 200 `LeaveRequest` | 404, 409 `INVALID_STATE` |
| 8 | `POST /api/leave/{id}/approve` | Approve | Approvers (scope) | `{ comment? ≤500 }` | 200 `LeaveRequest` | 403 `FORBIDDEN` / `SELF_APPROVAL_FORBIDDEN`, 404, 409 `INVALID_STATE` / `INSUFFICIENT_BALANCE` |
| 9 | `POST /api/leave/{id}/reject` | Reject | Approvers (scope) | `{ reason 3–500 }` (required) | 200 `LeaveRequest` | same as 8, 400 if no reason |

Retired: the old `PATCH /api/leave` (anyone could set any status).

## 3. Policy A (in [policy.ts](../../../src/server/leave/policy.ts))

- Types: `PAID`, `UNPAID`, `HALF_DAY` (one date + portion), `WEEKLY_OFF`.
- 16 paid days per calendar year after a 6-month probation from the joining date.
- The year in which probation ends is pro-rated (remaining days of the year ÷ 365 × 16), rounded **down** to 0.5.
- `HALF_DAY` uses 0.5 paid days. `UNPAID` and `WEEKLY_OFF` don't use the balance (and are allowed during probation).
- On apply, pending requests count against the balance. On approve, it is re-checked against approved requests only.
- Requests spanning two years are checked against each year separately. Max 92 days per request.

## 4. Temporary choices (no schema change)

| What | How | To fix later (Member 1 schema) |
|---|---|---|
| Half-day portion | Stored in `leaveType` as `HALF_DAY_FIRST_HALF` / `HALF_DAY_SECOND_HALF`. Decoded only in [repository.ts](../../../src/server/leave/repository.ts). | Add a `halfDayPortion` column |
| Approve comment | Kept in the audit history, not on the row | Add `decisionComment` |
| `cancelledAt` | `updatedAt` when status is `CANCELLED` | Add `cancelledAt` |
| Balance | Computed from requests. `Employee.leaveBalance*` columns are Int and are not used. | Ledger table if HR wants manual adjustments |
| `totalDays` | Existing Float column. Values are always multiples of 0.5, which are exact in floating point. | Decimal if preferred |

## 5. Self-review (2026-12-04)

| Check | Result |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npx next lint --file src/server --file src/app/api/leave --file src/app/api/attendance` | No ESLint warnings or errors |
| `npm test` (run from PowerShell) | 7 files, 78 tests passed (leave: policy, service, routes) |
| Integration check on a **copy** of `prisma/dev.db` | 29/29 passed: apply, half-day storage, overlap, approve, self/applicant approval blocked, cancel, reject, simultaneous approvals (one wins), double submit (one stored), simultaneous approvals over the balance (one refused), manager vs own director (403), audit + notifications, legacy rows load, no password in output. Original `dev.db` checksum unchanged; copy deleted. |
| HTTP smoke test (`next dev` on a **copy** of `dev.db`) | 39/39 passed for attendance + leave: 401 without identity, 403 cross-site/no Origin, 400 for client `employeeId`/`status`, bad JSON, impossible dates; 409 duplicates; 404 out of scope; 405 for the retired PATCH; no `password` in any response; no server errors in the log. |
| `next build` | Not run (your dev server was using `.next`). |

Self-review fixes (2026-12-04): manager could approve their own director's / a peer manager's leave (High, fixed); double submit or simultaneous approvals could bypass overlap/balance checks (Medium, fixed).

Known limits: approval scope is still the temporary rule (open question: department vs direct reports only; any HR employee can approve the Founder's leave); weekends and holidays count as leave days (no holiday calendar); no email notifications; if the applicant's reporting manager is inactive, the notification still goes to them (HR/Founder can still decide).

## 6. Manual test (PowerShell, dev server)

Terminal 1, in `D:\Awfishub`: `npm run dev`. Terminal 2, in `D:\Awfishub`:

```powershell
# 1. Find two employee IDs in your LOCAL dev.db (an employee and their manager):
npx prisma studio   # open Employee table, copy an id and its reportingManagerId

$emp = "<employee id>"; $mgr = "<manager id>"
$h = @{ "x-dev-employee-id" = $emp; "Origin" = "http://localhost:3000" }
$base = "http://localhost:3000/api/leave"

# 2. Balance
Invoke-RestMethod "$base/balance" -Headers $h

# 3. Apply (unpaid works even during probation)
$body = '{"leaveType":"UNPAID","startDate":"2026-12-28","endDate":"2026-12-29","reason":"Family function"}'
$leave = Invoke-RestMethod $base -Method Post -Headers $h -ContentType "application/json" -Body $body
$leave.status        # expected: PENDING

# 4. Approve as the manager
$m = @{ "x-dev-employee-id" = $mgr; "Origin" = "http://localhost:3000" }
Invoke-RestMethod "$base/$($leave.id)/approve" -Method Post -Headers $m -ContentType "application/json" -Body '{}'
# expected: status APPROVED

# 5. Approving again -> 409
try { Invoke-RestMethod "$base/$($leave.id)/approve" -Method Post -Headers $m -ContentType "application/json" -Body '{}' } catch { $_.ErrorDetails.Message }
# expected: {"error":{"code":"INVALID_STATE",...}}
```

This writes to your local `dev.db` only. If a step fails, share the command and the `error` JSON (never your `.env`).
