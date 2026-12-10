# Information architecture audit

## Verified mismatch

Three navigation sources diverge: `src/lib/navigation.ts`, role-variant builders in `src/components/layout/Sidebar.tsx`, and the concrete `src/app/**/page.tsx` routes. Registry data includes paths with no direct pages; the sidebar points Home to `/`, while staff and founder experiences can use `/dashboard` or specialized screens. The catch-all route means a missing direct page may not produce a conventional 404.

## Current role-based navigation (source-derived)

This is a normalized summary of sidebar variants, not a claim that all destinations are reachable for every user. Visibility is presentation; APIs remain authorization boundary.

```text
All supported presentations
├─ Common: Home, My Tasks, My Attendance, My Leave, Education Overview,
│          Task Management (conditional), Employees, Organization Chart,
│          Department Dashboard, LMS Dashboard, FDP/STP (conditional),
│          Workshops, Placement Drives (conditional), Events & Expos,
│          Assets, Notifications, Settings & Roles
├─ Admin console: Admin Dashboard → / ; Employee Access → /admin ;
│                 System Settings → /settings
├─ Founder/business pillars: Education → /education/overview ;
│                           Education Management → /education ;
│                           Innovation → /innovation ; AI IT Solutions → /tech
├─ Department workspace: Media, Sales, Technical Team, Accounts, HR
└─ Staff workspace: Overview, My Profile, Attendance, Leave, Tasks, Projects,
                    Meetings, Documents, Learning, Reports, Notifications
```

## Proposed role-oriented structure (recommendation only)

```text
Employee
├─ Home (role-personalized)
├─ My Work: Tasks · Projects · Meetings · Daily Update
├─ Time: Attendance · Leave
├─ Growth: My Learning
├─ My Profile & Documents
└─ Notifications

Manager / Team Lead
├─ Home (team queue, risks, due work)
├─ Team: Tasks · Daily Reports · Meetings · People Directory
├─ Approvals: only policies assigned to this role
└─ Organization: Department / reporting view

Founder / Executive
├─ Executive Overview (organization KPIs with source/date and drill-down)
├─ People & Organization
├─ Work Portfolio: Projects · Tasks · Meetings
├─ Department Workspaces (only owned/authorized domains)
├─ Reports
└─ Administration (separate security-gated entry)

Functional specialist
├─ Home (specialty queue)
├─ Primary workflow (Sales CRM, Education Delivery, Media, Technical, HR, Accounts)
├─ Reports relevant to that workflow
└─ Reference data and notifications

Security administrator (only approved role)
├─ Employee account linking
├─ Roles and permission assignments
├─ Audit/history
└─ System configuration
```

## Placement and label recommendations

| Current item | Issue | Recommendation | Permission/dependency impact |
|---|---|---|---|
| Accounts/TDS | General finance prototype and separate TDS auth share one route. | Keep TDS boundary; make distinct Accounts and TDS sections with clear session entry. | Preserve TDS access checks and separate cookies/session. |
| Settings & Roles | Personal preferences and sensitive access controls combined by label. | SPLIT preferences from administration; roles under security administration. | Restrict role controls per RBAC grants. |
| Education Overview / Education / LMS | Leadership overview, management and learner operations overlap. | RENAME/SPLIT by business owner: Education Strategy, Programme Operations, My Learning. | Distinct specialist and learner permissions. |
| HR employee/attendance/leave/document panels | Duplicate operational records, some demo-only. | HIDE demo writes from production navigation; link to authoritative modules. | No new write path until approval. |
| Organization Chart / Hierarchy / Departments | Similar structural views. | Keep directory, chart and editor only if each has distinct task; otherwise merge views. | Preserve department and hierarchy permissions. |
| Projects / My Projects / Technical Projects | Same Project domain likely with different scopes. | INTEGRATE as portfolio plus “My Projects” filter. | Retain project owner/reviewer/member rules. |
| Reports destinations | Multiple report roots. | Central catalogue with role-filtered datasets; My Reports remains personal submission history. | Enforce report scope at API. |
| Campaigns / Workshops / Media Campaigns | Same label is used for different likely processes. | RENAME by object: Education Workshops, Sales Campaigns, Media Campaigns. | Separate APIs and data domains. |
| Counselor and Sales follow-ups | Similar action label across different populations. | Keep separate queues; optionally share contact activity infrastructure. | Enforce separate record visibility. |

## Route actions required (proposed, not applied)

- Decide exact behavior for registry links with no page; remove from visible navigation or implement only after owner approval.
- Define redirects among `/`, `/dashboard`, `/overview`, and `/workspaces` after selecting the canonical landing model.
- For `/learning/[...slug]` and `[...slug]`, add explicit route resolution and not-found behavior for unsupported paths.
- Decide whether declared `/projects` should be added or links should target `/my-projects` / `/technical/projects`.
- Do not redirect finance or TDS paths across auth boundaries without security review.

## Business decisions requiring approval

See the decisions in `02_PRODUCT_BUSINESS_LOGIC_AUDIT.md`. No proposed tree should be implemented until role owners validate responsibilities, access, and report/data scope.
