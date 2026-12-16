# HR-FINAL-02 demo data preparation

Status: prepared, **not executed**. No database or employee records were changed for this preparation.

## Safety boundary

Use the application's signed-in UI and its ordinary workflows. Do not run `prisma/seed.ts` for this task: that seed is local-only, non-idempotent for child rows, and its attendance/leave inserts bypass the HR workflow and audit trail. Do not issue SQL writes or call mutation APIs with an invented actor ID. Never switch to or act as the Founder to manufacture approval records.

Before execution, confirm the intended development project/database identity in the approved deployment/environment dashboard and verify the app's signed-in environment banner. The current repository does not contain an approved cloud project identity or verified HR/Operations Head employee identities; therefore no cloud target can be allowlisted here. Stop if either identity is unclear. Execution requires a separately approved development environment and real, authorized employee sessions. The existing persona list in README is not proof of authorization; RBAC_DECISION_REGISTER marks most synthetic identities unverified and ML-M03 is not HR.

For any scripted execution, require an operator to type the exact environment identity and `PREPARE HR-FINAL-02`; reject production and every identity other than the approved development identity before making any request. Preflight all target dates and existing rows, then skip exact existing scenario records. Never update or delete collisions. This document is a UI runbook, not a cloud-writing script, so it has no hidden execution mode.

## Reusable scenario plan

Use ISO dates in the application's Asia/Kolkata date. For dates relative to execution, let **D** be today's India date, **D−1** the prior date, **D+7** an upcoming date, and **D+30** a date in the next month. Pick weekdays for work scenarios. Check the attendance daily and monthly views, leave requests/reports, and holiday calendar before adding anything. If a matching employee/date, leave scenario, or holiday already exists, treat it as present and do not create another. Do not repurpose a conflicting record.

### Attendance

Use only verified synthetic employee accounts with approved employee permissions. For a genuine completed pair, sign in as that employee and use the employee attendance check-in and check-out actions on D; leave it untouched afterward. Do not use HR administrative corrections to simulate ordinary clock activity.

For other statuses, use the employee's Attendance Correction request workflow against an existing row (or permitted missing-row correction) with a truthful reason and requested status: `LATE`, `HALF_DAY`, `ABSENT`, and `ON_LEAVE` are the supported values alongside `PRESENT`. Use past dates within the correction window for manager review. Have the actual authorized reporting manager decide one request APPROVE and another REJECT with a reason. To leave one pending, create a request and do not decide it. Do not fabricate check-in/out timestamps or approvals. A correction that applies creates the attendance history through the service and audit trail.

Keep one active synthetic employee without an attendance row on the chosen reporting date; verify the HR view reports “No record” separately from `ABSENT`. Do not create a fake absence row merely to represent missing data.

### Leave

The supported types are `CASUAL`, `SICK`, `PRIVILEGE`, and `UNPAID`. From separate verified synthetic employee sessions, submit requests through the employee Leave Request form. Use non-overlapping dates and descriptive synthetic reasons. Leave these examples:

| Scenario | Suggested date | Workflow outcome |
|---|---|---|
| Awaiting first decision | D+14 | Submit and leave at MANAGER |
| Pending HR stage | D+15 | Submit; actual manager approves; leave at HR |
| Approved/currently on leave | D | Submit before D; actual manager, HR, and Operations Head each approve their mandatory stage |
| Rejected | D+21 | Actual current-stage approver rejects with a reason |
| Cancelled | D+22 | Submit, then requester cancels while still pending |

Use distinct employees and leave types across these examples. “Currently on approved leave” is only achieved if the employee's actual approved request covers D; choose a future D only when it falls within an already approved date range. Do not enter approval rows manually. Leave decisions must be made by the authorized person at each mandatory stage, with no stage skipped and no person deciding more than one stage on one request. Do not use the Founder as a substitute approver.

### Holidays

From **HR workspace → Leave → Holiday Calendar**, inspect existing dates and add only missing entries through the holiday form. Use synthetic names/descriptions clearly marked `DEMO`, with three distinct dates: a reporting-period date (D−1), an upcoming date (D+7), and a second upcoming date (D+30). Choose supported form values and do not duplicate a date/name pair. The create action should retain its ordinary holiday audit record.

## Execution and confirmation

This is deliberately not an execution command: the repository has no approved cloud identity, verified synthetic employee logins, or confirmed HR and Operations Head approvers. Once those prerequisites are explicitly approved, an operator should:

1. Confirm the development project/database identity and non-production environment in the approved dashboard; capture the identity in the acceptance record.
2. Review the relevant attendance dates, corrections, leave requests and approval histories, and holiday dates in the UI. Record existing matching scenarios as reused.
3. Type `PREPARE HR-FINAL-02` in the approved change/acceptance record before starting. This runbook itself never prompts or writes to a database.
4. Perform the UI workflows above under each real authorized synthetic account. Do not share credentials or impersonate another employee.
5. Verify attendance statuses and the distinct no-record case; verify correction decision actors/comments; verify leave status, current stage and each genuine approval actor; verify holidays in the calendar/reporting views.

Acceptance evidence should record the development identity, scenario employee IDs, date keys, resulting record identifiers, status, and workflow actor IDs. Keep credentials and session tokens out of the evidence.

## Implementation constraint

An automated idempotent writer cannot safely be provided from the current authorized fixtures: `prisma/seed.ts` writes attendance and leave directly, omits genuine stage history, and is not idempotent for child records; fixture identities are not approved for HR workflows; and the project has no approved cloud target identity to guard. A script that impersonates actors or writes those rows directly would violate the requested workflow/audit and authorization constraints. This runbook preserves the no-cloud-write requirement while making the manual preparation repeatable and duplicate-aware.
