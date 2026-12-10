# Founder dashboard widget inventory

The same landing body serves `/`, `/dashboard` and `/overview`. Eyebrow **AWFIS HUB · EXECUTIVE WORKSPACE**, heading **Welcome back, {name}**, subtitle **Explore the teams and ideas shaping what comes next.** The shared header has a separate route title and signed-in account. [Landing](../../src/modules/founder-dashboard/FounderDashboard.tsx) · [Header](../../src/components/layout/Navbar.tsx)

## Main landing body

**3 widgets:** each independently actionable pillar card counts once. Heading, decorations, shared shell controls, drilldowns and repeated rows are excluded. Aliases are counted once.

| Component | Purpose | Data/API/model | Calculation and action |
|---|---|---|---|
| Welcome header | Orient signed-in Founder. | Real name from `/api/me → AuthContext → AppContext`. Linked Employee and RBAC context. Remaining copy static. | Name interpolation, display only. |
| Education | Open business vertical review. | Static title, icon and copy. Destination uses a mock data fixture. No home API/model. | Native button routes to `/education/overview`. |
| Innovation | Open innovation portfolio. | Static home card, mock drilldown. No API/model. | Dispatches `founder:open-vertical`. Same-page selection; Back clears local state. |
| AI & IT Solutions | Open technology portfolio. | Static home card, mock drilldown. No API/model. | Same event/selection behavior; distinct from `/tech` or technical team shortcut. |
| Spotlight, grid, connectors | Decorative brand treatment. | CSS and theme gradients. No data. | Theme-aware animation, no business action. |

**Absent on initial landing:** KPI statistics, charts, recent activity, pending approvals, financial/employee/department summaries, other performance indicators, date filters and search. The six department shortcuts and three pillar cards give navigation only. [Home code](../../src/modules/founder-dashboard/FounderDashboard.tsx) · [Me API](../../src/app/api/me/route.ts)

| Shared element | Source, calculation and action |
|---|---|
| Department dock | Six static links using legacy Chairperson context on home. Mouse proximity magnifies buttons. No endpoint. |
| Notifications and toast | Mock seeded plus in-memory context events. Filters global or matching owner ID, excludes Finance in Staff presentation, counts unread rows. Open dropdown, mark read or all read, follow target, dismiss toast. No persisted inbox call in this component. |
| Account | Real name and active roles through `/api/me`. Sign out calls the session logout helper. This menu does not grant roles. |
| Appearance | Theme toggle and dark-only Midnight Gold control. Local preference behavior. |

[Navbar](../../src/components/layout/Navbar.tsx) · [Context](../../src/context/AppContext.tsx) · [Session client](../../src/lib/session-identity-client.ts)

## Drilldown inventory, outside home count

Each of the three pillar variants has five KPI placements and five recurring operational sections. All use mock `FOUNDER_PILLARS` and `VerticalDetailView`. The shown KPI values are hardcoded. Card hints and detail counts derive from fixture arrays. Innovation’s 14 total, 9 active and 11 completed cannot be interpreted as a reconciled distribution. Count-up and progress bars are presentation. [Fixture](../../src/data/mock/founderPillars.ts) · [Drilldown](../../src/modules/founder-dashboard/VerticalDetailView.tsx)

| Pillar | Exact KPI text and handler |
|---|---|
| Education | Total Courses → courses; Active Batches → batches; Total Students → students; Faculty Members → faculty (all `/learning/*`); Ongoing Projects → filter and scroll to active projects. |
| Innovation | Total Projects → all; Active Projects → active; Total Employees → team; Research Initiatives → all projects; Completed Projects → completed. |
| AI & IT Solutions | Total Solutions → all; Active Projects → active; Technical Employees → team; Clients → `/sales/leads`; Completed Solutions → completed. |

| Section | Calculation and interaction |
|---|---|
| Director | Fixture profile and responsibilities. Opens detail modal. |
| Projects & Milestones | Active/completed counts by fixture status, visible count after selected filter, progress from stored fixture percentage. Project panel shows milestones and lead/deadline. AI/IT panel can generate a sample agreement PDF and show sample quote values. |
| Team Members | Count of fixture employees. Profile dialog matches active tasks by assignee name and status. |
| Tasks | Pending includes Pending or In Progress, overdue uses explicit fixture status. Display of status/priority/date. |
| Recent Activity | Fixture actor/action/target/timestamp rows. No audit endpoint. |
| Filters and charting | Project status filtering only. No search, global date range, approval actions or time series. |

The private `PodcastOverview` function is unused by the main home. Routed Podcast Studio, Accounts Overview, LMS Dashboard and Department Dashboard count as module surfaces rather than landing widgets. [Unused function](../../src/modules/founder-dashboard/FounderDashboard.tsx:121) · [Routed Podcast](../../src/app/podcast/page.tsx) · [Module matrix](./04_MODULE_FEATURE_MATRIX.md)

**Runtime verification BLOCKED.** Interactivity describes source handlers only.
