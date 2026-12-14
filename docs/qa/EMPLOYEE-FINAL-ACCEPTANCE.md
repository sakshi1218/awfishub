# EMP-010 Employee Workspace Final Acceptance

**Date:** 2026-12-13

**Status:** Implementation and production build verified; authenticated browser and real-database acceptance remain pending.

This acceptance record covers the dedicated Employee workspace and its existing Employee–HR workflow contracts. Test and source evidence is distinguished from live database/browser evidence below. No production or development database was written during this review.

## Completed feature inventory

- **EMP-001 Dashboard:** live employee summary, attendance actions, tasks, leave, report status, meetings, authorized notifications, and employee workflow shortcuts.
- **EMP-002 My Profile:** verified `/api/me` employee details, read-only restricted fields, and explicit HR contact guidance.
- **EMP-003 Attendance:** check-in/out, recorded duration, month/year history and summary.
- **EMP-004 Attendance corrections:** own request form/history, current stage and authorized decision comments.
- **EMP-005 Leave:** configured values, requests/history, cancellation rules, approval stage and permitted holidays.
- **EMP-006 Daily Work Reports:** submission, supported fields, history, search/date filters, details, and policy-limited edit/resubmission.
- **EMP-007 My Tasks:** assigned-only list, status/search filters, task summaries/details/comments and assignee-only progress/status updates.
- **EMP-008 Meetings:** authorized upcoming/previous meetings, date/status filters, details and safe meeting links.
- **EMP-009 Notifications:** own inbox, category/read filters, supported mark-read operations, safe workflow destinations and live unread count.
- **EMP-001B:** protected `/employee/workspace` route layout, dedicated sidebar and higher-priority role routing.

## Dedicated Employee route inventory

| Route | Workflow |
| --- | --- |
| `/employee/workspace` | Dashboard |
| `/employee/workspace/profile` | My Profile |
| `/employee/workspace/attendance` | Attendance and correction requests |
| `/employee/workspace/leave` | Leave management |
| `/employee/workspace/reports` | Daily Work Reports |
| `/employee/workspace/tasks` | Assigned tasks |
| `/employee/workspace/meetings` | Meetings |
| `/employee/workspace/notifications` | Notifications |

The Employee layout requires a signed-in, eligible, active identity mapped to the effective `EMPLOYEE` workspace. Founder, Administrator and HR routing priority remains with the existing verified dashboard resolver. Employee sidebar entries stay in the dedicated namespace and do not link to HR/Admin management or employee document routes. Attendance corrections are a section within the Attendance route.

The workspace pages use loading, empty, error and unavailable states. Operational routes use existing APIs; no browser-storage or mock-record source was found in the Employee workspace. Successful employee mutations refresh the dashboard; notification mutations also refresh the dashboard and Employee sidebar unread count.

## Employee–HR integration checklist

| Contract | Source/unit evidence | Live persistence/audit verification |
| --- | --- | --- |
| Employee check-in/out → HR attendance records | Existing attendance handlers and scope tests pass; employee identity is derived server-side. | **Pending.** No authorized DB target/session was available. |
| Correction request → Manager → HR escalation | Existing correction window, manager ownership, escalation and stage rules pass policy tests. | **Pending.** The correction decision timeline remains incomplete in the employee UI. |
| Leave request → Manager → HR → Operations Head | Existing stage sequence, reviewer separation, reasons, and HR view tests pass. | **Pending.** No workflow rows or approvals were manufactured. |
| HR department transfer → Employee profile/dashboard | Transfer mutation/audit unit tests pass. Profile and dashboard read current `/api/me` data when their route/page loads. | **Pending.** Cross-session database update and refresh behavior were not exercised. |
| Employee daily report → authorized management visibility | Report API scope, submission/edit policy and validation tests pass; service writes use existing audit helpers. | **Pending.** No database-backed report was created. |
| Assigned task → Employee progress → management visibility | Assigned-task API scope and assignee transitions are covered; task service uses existing audit and notification helpers. | **Pending.** No task row was changed in a database. |
| Workflow decisions → employee notification | Notification service/API own-recipient and mark-read authorization tests pass. | **Pending for real workflow events.** No live decision was made. |

For safe demo-data preparation, reuse the existing [HR-FINAL-02 demo-data runbook](./HR-FINAL-02-demo-data-runbook.md). It remains unexecuted and requires an explicitly approved development target and real authorized sessions. Do not seed or manually insert attendance, leave, correction or approval rows.

## Validation results

### Passed

- `npx tsc --noEmit` — passed.
- Focused ESLint across Employee workspace routes, Employee components, shared dashboard/sidebar and login/home routing — passed.
- `npx next build` — passed. The build compiled, type-checked and generated all eight Employee workspace routes. Next's built-in lint step is disabled in the repository config; focused ESLint was run separately. No listener was detected on ports 3000–4000 before the build.
- Employee, identity, routing/navigation, transfer/profile, HR reporting and HR leave unit batch — **135 passed**.
- Attendance/correction/leave focused operations and authorization tests — **43 passed**.
- Daily report/task/meeting focused operations and authorization tests — **26 passed**.
- Notification API authorization/mutation tests — **19 passed**.
- Administrator delegation, six-permission policy and EMPLOYEE fingerprint migration tests — **21 passed**. The tests check the forward-only upgrade from the reviewed five-permission baseline to exactly six ORG permissions, preserve the EMPLOYEE-only role fingerprint, and retain Finance/system-role restrictions.
- `git diff --check` — passed; Git emitted line-ending normalization notices for existing modified files, but reported no whitespace errors.

### Failed tests and diagnosis

- Full `src/lib/ops/core-ops.test.ts`: **87 passed, 2 failed**. `Finance is untouched...` scans every file under `src/lib/ops` for the token `FINANCE`, so it flags `rbac-admin.ts`'s explicit Finance exclusion from the Admin delegated-role allowlist. `legacy Employee.role never authorizes...` scans `.role` broadly and flags the RBAC `Role` catalogue object (`item.role`) and a comment naming `Employee.role`; it does not identify a legacy Employee-role authorization read. The current authz core and dedicated RBAC tests verify the actual restrictions. These are outdated static assertions, not confirmed authorization defects. They were left unchanged rather than weakening or editing guards to silence them.
- The broader Employee/HR/RBAC batch: **135 passed, 2 failed** in `hr-overview-routing.test.ts`. One assertion expects the documents permission literal directly in the page, while the current page delegates it to `canViewHrDocumentDirectory`; that helper requires `documents.view:ORG`, and the API separately checks the existing `documents.view`/`documents.manage` permissions and record scope. The other expects holidays to remain unavailable, but the existing `/api/holidays` implementation is now present. These assertions are stale relative to the current implementation; HR code/tests were not changed in this integration pass.

### Blocked or not run

- `npx prisma validate` — blocked because the Prisma CLI could not download its schema engine (`ECONNREFUSED 127.0.0.1:9`).
- PostgreSQL integration suites — not run. `AWFISHUB_PG_TEST_URL` and `AWFISHUB_PG_TEST_APP_URL` are not configured, and the existing HR-FINAL-02 runbook does not identify an approved database target. No database writes were attempted.
- Authenticated browser acceptance — pending. No authenticated browser session was available; route behavior has not been represented as runtime acceptance.

## Known backend limitations

- Attendance correction decision history/timeline is incomplete in the Employee UI; current stage and available reviewer comments are shown.
- The leave service exposes configured employee values but does not calculate remaining balances. The UI does not infer an entitlement or remaining balance.
- Employee self-service document viewing remains deferred. No document storage changes were made.
- Browser acceptance and actual database persistence/audit verification remain pending.

## Authenticated browser acceptance checklist

Complete under real, authorized employee and reviewer accounts after confirming the approved development environment:

- [ ] Sign in as an eligible Employee and verify redirect to `/employee/workspace`; verify Founder/Admin/HR priority remains intact for those roles.
- [ ] Verify protected Employee routes deny signed-out, unlinked, inactive and non-Employee accounts.
- [ ] Verify sidebar active states, each route, dashboard quick links and refresh controls.
- [ ] Exercise check-in/out, correction submission/review/escalation, leave submission and each approval stage, report submission/edit, task progress, meeting visibility and notification read state.
- [ ] Verify corresponding HR/management records, actual approval actors/comments, notifications and audit rows in the approved environment.
- [ ] Transfer a test employee through the HR workflow, then reload the Employee profile/dashboard and verify the current department.
- [ ] Confirm missing permissions show unavailable states and no workflow exposes another employee's private records.

## Deferred functionality

- Employee self-service document viewing.
- Real email onboarding/delivery.
- Additional approval timeline display until supported by the existing authorized backend.
- Any new entitlements, permissions, migrations or parallel workflow service.

## Git readiness checklist

- [x] No migrations, permissions, RBAC behavior or workflow backend were changed for EMP-010.
- [x] Existing committed and uncommitted work was preserved.
- [x] `git diff --check` passed.
- [x] No commit or push was made.
- [ ] Review the complete pre-existing working-tree changes before staging or committing; this acceptance task intentionally did not stage or commit files.

## Final readiness

The dedicated Employee workspace is **code/build-ready for review and a desktop demo using an approved populated environment**. It is **not end-to-end accepted yet**: authenticated browser acceptance and real PostgreSQL persistence/audit verification remain pending. The two known core-operations failures are outdated static assertions; the two HR overview failures are stale checks for document gating and holiday availability. No confirmed functional defect required a product-code fix in this integration pass.
