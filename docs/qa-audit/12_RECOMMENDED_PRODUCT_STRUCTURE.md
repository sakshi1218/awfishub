# Recommended product structure

This structure is a recommendation for business-owner review. It does not imply that every listed workflow is implemented.

```text
AWfisHub
├─ Home
│  └─ Role-specific decision dashboard with source/date and drill-down
├─ My Work
│  ├─ Tasks
│  ├─ Projects
│  ├─ Meetings and action items
│  └─ Daily update
├─ People & Organization
│  ├─ Employee directory/profile
│  ├─ Departments and teams (only if owned and modeled)
│  └─ Organization chart / hierarchy editor (separate view/action)
├─ Time & Approvals
│  ├─ Attendance
│  ├─ Leave
│  └─ Assigned approvals
├─ Business Workspaces [permission filtered]
│  ├─ Sales & Partnerships (college/customer CRM, visits, agreements, FDP/STP)
│  ├─ Education Operations (programmes, courses, batches, faculty, learners)
│  ├─ Media & Communications (content and podcasts)
│  ├─ Technical Delivery (projects, bugs/releases/docs if supported)
│  ├─ HR (authoritative lifecycle only)
│  ├─ Finance & Accounts (approved finance workflows)
│  └─ Operations (defined operational processes)
├─ Learning
│  ├─ Catalogue / assigned learning
│  └─ My Learning
├─ Reports
├─ Notifications
├─ My Profile / Documents
└─ Administration [separate security gate]
   ├─ Employee account linking
   ├─ Roles and permissions
   ├─ Audit history
   └─ System settings

Separate secure entry: TDS workspace/session, retaining its existing boundary.
```

## Dashboard content hierarchy

- Employee: today’s required actions, overdue/blocked tasks, attendance state, pending approvals/requests, next meeting, assigned learning; no organization-wide financial or personnel details.
- Manager: team workload/overdue items, reports awaiting review, leave/attendance items within scope, upcoming meetings, project risks; drill-down is scope-filtered.
- Founder/executive: small set of organization outcomes and exceptions, each with source and as-of time, followed by department drill-down and audited admin entry.
- Specialist: one primary queue, due/blocked items, operational targets, and relevant reports; avoid unrelated cross-department cards.

## Adoption conditions

Confirm role owners, permission matrix, data sources, KPI definitions, and route coverage before implementation. Keep intentional leave/action conversion locks and the TDS security boundary intact unless formally approved.
