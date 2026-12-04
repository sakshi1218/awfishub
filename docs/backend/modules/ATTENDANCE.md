# Attendance Module — API Reference and Self-Review

**Owner:** Member 2 · **Branch:** `backend/member-2-modules` · **Status:** Backend complete (Phase 3.1). Frontend not yet connected (Phase 7).
**Timezone:** Asia/Kolkata (confirmed 2026-12-04). **Late tracking:** off until an office start time and grace period are approved (`ATTENDANCE_POLICY.lateAfter` in [policy.ts](../../../src/server/attendance/policy.ts)).

## 1. Shared rules (all endpoints)

| Item | Rule |
|---|---|
| Authentication | `getActor()` ([actor.ts](../../../src/server/common/actor.ts)). **Temporary dev adapter**: header `x-dev-employee-id: <Employee.id>`. Works only when `NODE_ENV` is `development` or `test`; any other environment always returns 401. To be replaced by Member 1's Supabase session helper. |
| Authorization | [access.ts](../../../src/server/common/access.ts) (temporary, replaced by Member 1's RBAC). Everyone sees their own records. Founder and HR (department `HR_ADMIN`) see everyone. Directors and managers see their own department plus their direct reports. |
| Identity | The employee is always the caller. The server **rejects** any `employeeId` in a check-in/check-out body (unknown keys → 400). |
| "Today" | Computed on the server in Asia/Kolkata. The browser clock is never used. |
| Success format | JSON resource, `Cache-Control: no-store` |
| Error format | `{ "error": { "code", "message", "fields"? } }`. Codes: `UNAUTHENTICATED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `VALIDATION_ERROR` 400, conflict codes 409, `INTERNAL` 500 (no internal details). |
| Out-of-scope records | Returned as 404, not 403, so the existence of other employees is not revealed |
| POST protection | Same-origin check: the `Origin` header must match the site, otherwise 403 |
| Database models | `Attendance` (read/write). `Employee` (read, safe fields only: id, employee number, name, designation, department). `LeaveRequest` (read, roster only). |

```ts
// AttendanceRecord (response shape)
{ id, employee: { id, employeeNumber, name, designation, departmentId },
  workDate: "YYYY-MM-DD", checkInAt: ISO | null, checkOutAt: ISO | null,
  workedMinutes: number | null, status: "PRESENT"|"LATE"|"HALF_DAY"|"ABSENT"|"ON_LEAVE", location: string | null }
```

## 2. Endpoints

| # | Endpoint | Purpose | Permission | Query / body | Success | Errors |
|---|---|---|---|---|---|---|
| 1 | `POST /api/attendance/check-in` | Check in for today | Any active employee (self) | Body `{ "location"?: string 1–120 }` | **201** AttendanceRecord | 400 bad body/unknown key · 401 · 403 origin · **409 `ALREADY_CHECKED_IN`** |
| 2 | `POST /api/attendance/check-out` | Check out for today | Self | Body `{}` or empty | **200** AttendanceRecord with `workedMinutes` | 400 · 401 · 403 · **409 `NOT_CHECKED_IN`**, **409 `ALREADY_CHECKED_OUT`** |
| 3 | `GET /api/attendance/me` | Own history | Self | `from`, `to` (YYYY-MM-DD). Default: 1st of the month to today. Max 93 days; `from ≤ to`. | **200** `{ from, to, records: AttendanceRecord[] }` (newest first) | 400 · 401 |
| 4 | `GET /api/attendance` | Another employee's history | HR / founder: anyone. Manager / director: department + reports. | `employeeId` (required), `from`, `to` | **200** `{ employee, from, to, records }` | 400 · 401 · **403** (regular employee) · **404** (out of scope / unknown) |
| 5 | `GET /api/attendance/summary` | Monthly summary | Self, or same rules as #4 when `employeeId` is given | `month` (YYYY-MM, default current), `employeeId`? | **200** `{ employee, month, from, to, daysCheckedIn, presentDays, lateDays, halfDays, absentDays, onLeaveDays, missingCheckOutDays, totalWorkedMinutes, averageWorkedMinutes, lateTrackingEnabled }` | 400 · 401 · 403 · 404 |
| 6 | `GET /api/attendance/roster` | Daily attendance of the team | HR / founder / managers / directors | `date` (default today; not in the future), `departmentId`? | **200** `{ date, totals: { [dayStatus]: n }, rows: [{ employee, record \| null, dayStatus }] }`. `dayStatus` is the record status, or `ON_LEAVE` (approved leave), `ABSENT` (past day, no record), `NOT_CHECKED_IN` (today, no record). | 400 · 401 · **403** (regular employee) |

**Removed:** the old unauthenticated `POST /api/attendance {type}`. It used a hardcoded date `2026-11-25`, overwrote check-ins and trusted a client `employeeId`. No frontend code called it.

**Not implemented (decisions needed):**
- Attendance corrections: no existing business rule (audit Q4).
- Late rule: no office start time yet.
- Weekly-off status: depends on the leave policy.
- Overnight shifts: a check-out after midnight IST belongs to the next day, so it returns `NOT_CHECKED_IN`.

## 3. Files

| File | Role |
|---|---|
| `src/server/common/{errors,http,actor,access}.ts` | Shared helpers for all Member 2 modules (new) |
| `src/server/attendance/policy.ts` | Timezone, late rule, worked minutes, date ranges |
| `src/server/attendance/schemas.ts` | Zod validation |
| `src/server/attendance/repository.ts` | Prisma access. Race-safe: the DB unique index blocks double check-in; check-out is a conditional update. |
| `src/server/attendance/service.ts` | Business rules |
| `src/server/attendance/deps.ts` | Wires real dependencies |
| `src/server/attendance/testing.ts` | **Test-only** in-memory repository |
| `src/app/api/attendance/{route,check-in,check-out,me,summary,roster}` | Thin route handlers |

## 4. Self-review report (2026-12-04)

| Check | Result |
|---|---|
| `npx tsc --noEmit` | **0 errors** |
| `npm run lint` on `src/server`, `src/app/api/attendance` | **0 problems**. The project-wide count is unchanged at 78 pre-existing problems. |
| `npm test` (Vitest) | **39 passed / 0 failed** in 4 files: policy (6), service (22), routes (7), actor adapter (4) |
| Integration (real Prisma + SQLite, on a **copy** of `prisma/dev.db` in a temp folder) | **15/15 PASS**. Covers check-in, duplicate (service and DB constraint), `workHours` stays null until check-out, check-out, second check-out 409, history, summary, roster 403/200, cross-department 404, no `password` in responses. The original `dev.db` checksum is unchanged. |
| Authorization boundaries | Self-only for regular employees; HR/founder all; manager limited to department + reports; out-of-scope → 404; production disables the dev adapter (tested) |
| Data exposure | Explicit `select` everywhere; no `password`; 500 responses hide internals (tested) |
| Diff scope | Only `src/server/**`, `src/app/api/attendance/**`, this doc, the vitest config rename. No schema, migration, auth, middleware or global context changes. |

**Known issues / remaining dependencies:**
1. **Real login:** the dev adapter must be replaced by Member 1's Supabase session helper before deployment. Until then, production returns 401 for these endpoints by design.
2. **Late threshold:** needs the office start time and grace period.
3. **`Attendance.date` is a `String`:** Member 1's plan converts it to `date`. Only `repository.ts` needs to change then.
4. **Frontend:** `/attendance` and HRDashboard still use `localStorage`. They are wired in Phase 7, and their mock data stays until then.
5. **Dev log noise:** in development, Prisma logs a `prisma:error` line when two check-ins race. The request still correctly returns 409.

**Completion status:** backend **complete and tested** for the agreed scope. Not production-ready until real authentication exists (item 1).

## 5. Try it yourself (local, development only)

These commands write a real attendance row into your **local** `prisma/dev.db` (demo data). They never touch Supabase.

**Terminal 1** (VS Code terminal, folder `d:\Awfishub`): start the app and leave it running.
```powershell
npm run dev
```
Expected: `Ready` and `Local: http://localhost:3000`.

**Terminal 2** (new PowerShell terminal, folder `d:\Awfishub`):
```powershell
# 1. Pick the first employee's database id
$id = (Invoke-RestMethod http://localhost:3000/api/employees)[0].id
$h  = @{ 'x-dev-employee-id' = $id; 'Origin' = 'http://localhost:3000' }

# 2. Check in (expect: workDate = today, status = PRESENT)
Invoke-RestMethod -Method Post http://localhost:3000/api/attendance/check-in -Headers $h -ContentType 'application/json' -Body '{}'

# 3. Check in again (expect an error: 409 ALREADY_CHECKED_IN)
Invoke-RestMethod -Method Post http://localhost:3000/api/attendance/check-in -Headers $h -ContentType 'application/json' -Body '{}'

# 4. Check out, then view your history and monthly summary
Invoke-RestMethod -Method Post http://localhost:3000/api/attendance/check-out -Headers $h
Invoke-RestMethod http://localhost:3000/api/attendance/me -Headers $h | ConvertTo-Json -Depth 5
Invoke-RestMethod http://localhost:3000/api/attendance/summary -Headers $h
```
If a step shows something other than expected, copy the full output (including any red error text) and share it.
