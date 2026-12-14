# Complete Founder navigation tree

The actual rendering code defines **12 primary links in seven groups** for the standard real Founder. Brand and presentation controls are excluded. The group order and labels below follow the source. Group headings appear when expanded. There is no nested flyout in this sidebar. [Sidebar](../../src/components/layout/Sidebar.tsx) · [AppLayout](../../src/components/layout/AppLayout.tsx)

~~~text
Standard real Founder sidebar
├─ Brand AWFIS HUB → / [A mark, excluded from count]
├─ Home
│  └─ Home → / [House]
├─ Work Management
│  └─ Education Overview → /education/overview [GraduationCap]
├─ People & Organization
│  ├─ Employees → /employees [Users]
│  ├─ Organization Chart → /organization [GitFork]
│  └─ Department Dashboard → /departments [Building2]
├─ Learning & Development
│  ├─ LMS Dashboard → /learning/dashboard [BookOpen]
│  └─ Workshops → /campaigns [Megaphone]
├─ Programs & Opportunities
│  └─ Events & Expos → /events [CalendarDays]
├─ Resources
│  └─ Assets → /assets [HardDrive, My Assets badge]
└─ System
   ├─ Notifications → /notifications [Bell, unread badge if positive]
   └─ Settings & Roles → /settings [Settings]
~~~

Restored Programs & Opportunities order: FDP & STP -> /fdp-sessions, Placement Drives -> /placement-drives, then Events & Expos -> /events.

The real mapping returns `founderDashboard=true` and `founderExperience=false`. The FDP & STP link now uses the verified founderDashboard mapping so the existing /fdp-sessions route is visible to the real Founder. Task Management and Placement Drives retain their founderExperience visibility. My Tasks, My Attendance and My Leave are defined but excluded by the default section lists. The app context still projects `CHAIRPERSON` for the real Founder, so `/tasks` can pass its page presentation check and `/assets` takes the Company Asset Inventory branch even with the sidebar’s My Assets badge. Home marks all three dashboard aliases active. [Presentation](../../src/context/useDashboardPresentation.ts) · [Context](../../src/context/AppContext.tsx) · [Tasks](../../src/app/tasks/page.tsx) · [Assets](../../src/app/assets/page.tsx)

| Sidebar items | Destination and access evidence |
|---|---|
| Home | Concrete dispatcher and two aliases. Eligible active `FOUNDER` selects this dashboard. |
| Education Overview | Concrete protected route, fixture vertical detail. Ordinary accounts have an additional persona boundary. |
| FDP & STP | Existing Founder-facing `/fdp-sessions` page reuses `SalesView`, including FDP/STP tabs, search and expandable program details. |
| Employees | Concrete page and persisted directory. `employees.view` plus scope for list, separate policies for detail and verification. |
| Organization Chart / Department Dashboard | Concrete context-based operational views. Persisted hierarchy and department management have separate routes, handlers and policies. |
| LMS Dashboard | Concrete branch of learning catch-all, fixture-driven. |
| Workshops / Events & Expos | Concrete client screens. Page access and persistence are separately assessed. |
| Assets | Concrete client inventory. API handlers and permissions exist separately from context inventory actions. |
| Notifications | Concrete local/context list. |
| Settings & Roles | Concrete simulation matrix, distinct from actual server role management. |

No individual sidebar link uses a live permission lookup or renders disabled. Page rendering and action authorization can differ, including intentionally locked methods. See the [module matrix](./04_MODULE_FEATURE_MATRIX.md) and [permissions analysis](./05_FOUNDER_PERMISSIONS_ANALYSIS.md).

~~~text
Real Founder home header on /, /dashboard and /overview
├─ AWFIS HUB → / [brand, repeated destination]
├─ Toggle Menu [Menu, mobile]
├─ MindLyft verticals dock
│  ├─ Media → /media [Megaphone]
│  ├─ Sales → /sales [TrendingUp]
│  ├─ Technical Team → /technical/dashboard [Code2]
│  ├─ Accounts → /accounts [Wallet]
│  ├─ Podcast → /podcast [Mic2]
│  └─ HR – Human Resources → /hr [Users]
├─ Theme [Moon/Sun], Midnight Gold [Crown, dark only]
├─ Notifications [Bell] → target links or /notifications
└─ Signed-in account → Sign out
Home body
├─ Education [GraduationCap] → /education/overview [duplicate]
├─ Innovation [Lightbulb] → in-place detail [separate /innovation exists]
└─ AI & IT Solutions [Cpu] → in-place detail [distinct from /tech]
Real /podcast sidebar
└─ Workspace → Home [House] → /overview [brand still links /]
~~~

The dock uses context `currentRole`, so real home aliases include it even with `founderExperience=false`. The standard header hides it below `2xl` and translates it away on downward scroll beyond the threshold. Real Education Overview lacks the conditional education dock. The real Accounts page takes Chairperson content, with Overview drilldowns for Approvals, overdue Bills and Claims. The normal shell lacks the dedicated Accounts tab navigation. Its approvals query deep link is another entry. The Podcast route activates an unconditional sidebar override. [Navbar](../../src/components/layout/Navbar.tsx) · [Accounts](../../src/app/accounts/page.tsx) · [Sidebar](../../src/components/layout/Sidebar.tsx)

~~~text
Explicit demo Chairperson variants
├─ Immersive home on dashboard aliases → no sidebar, six header dock shortcuts
├─ Business-pillar workspace variant on matching paths
│  ├─ Home → /overview [House]
│  └─ MindLyft Employee → /overall-employees [Users]
├─ Standard group variant outside workspace and Accounts paths
│  ├─ Same standard 11 destinations, Assets badge Full
│  ├─ Work Management also includes Task Management → /tasks [CheckSquare]
│  └─ Programs & Opportunities ordered
│     ├─ FDP & STP → /fdp-sessions [GraduationCap]
│     ├─ Placement Drives → /placement-drives [BriefcaseBusiness]
│     └─ Events & Expos → /events [CalendarDays]
└─ Accounts contextual sidebar (also selected for eligible demo AWF-EMP-004)
   ├─ Back to workspace → /overview [ArrowLeft]
   ├─ Executive Overview [Building2]
   ├─ Department Budgets [Wallet]
   ├─ Purchases & Costing [ShoppingCart]
   ├─ Employee Allowances [UserRound]
   ├─ Rent Management [Landmark]
   ├─ Expense Claims [Receipt]
   ├─ Recurring Bills [BadgeDollarSign]
   ├─ Approvals [CheckCircle2]
   ├─ Reports [FileBarChart]
   ├─ GST Repository [FileCheck2]
   └─ TDS Filing [FileCheck2]
~~~

Finance buttons dispatch an in-page section-change event. Demo Admin and Staff sidebars are separate presentations documented in [Role dashboards](./07_EXISTING_ROLE_DASHBOARDS.md).

## Navigation within modules

These controls render in page content. They are excluded from the sidebar total. Accounts and the Founder pillar and dock entries are listed above. The module inventory maps the other local workflows and actions.

~~~text
LMS Dashboard tabs (link targets)
├─ Overview [Users] → /learning/dashboard
├─ Programme Catalogue [BookOpen] → /learning/programmes
├─ Courses [BookOpen] → /learning/courses
├─ Batches [CalendarDays] → /learning/batches
├─ Students [Users] → /learning/students
├─ Faculty [GraduationCap] → /learning/faculty
├─ Assessments & Progress [ClipboardCheck] → /learning/assessments
└─ Reports [BarChart3] → /learning/completion-reports
   Additional routes via LMS links include enrollment, attendance, progress,
   course detail [slug] and batch detail [id].
   Batch detail tabs: Overview, Students, Faculty, Attendance, Progress,
   Assessments, Placement.
Media workspace [local state, defaults to Social Media]
├─ Executive Overview [LayoutDashboard]
├─ Media Team [Users]
├─ Social Media [BarChart2]
├─ Reels [Film]
├─ Meta Ads [Megaphone]
├─ Strategies [Target]
└─ Schedule [CalendarDays]
Technical Team [local state, defaults to Tech Employees]
├─ Tech Employees [Users]
├─ Projects [BriefcaseBusiness] (also /technical/projects)
├─ Technical Documentation [BookOpen] (also /technical/documentation)
└─ Technical Reports [BarChart3] (also /technical/reports)
HR [feature cards; local state]
├─ Employee Management [Users]
├─ Recruitment [BriefcaseBusiness]
├─ Onboarding [ClipboardList]
├─ Attendance [CalendarCheck2]
├─ Leave Management [HeartHandshake]
├─ Employee Documents [FileText]
├─ Performance Management [GraduationCap]
├─ Resignation & Offboarding [UserRound]
├─ Announcements [Megaphone]
└─ HR Reports [LayoutDashboard]
Podcast [status tabs; local state]
├─ Ongoing
├─ Upcoming
└─ Completed
~~~

Media also contains a Podcast branch in source, but its rendered section buttons omit it. Sales uses an in-place SalesView and dedicated routes for Visits, FDP, Agreements, Leads, Performance and Team. The dedicated path initializes each view. See the module report for the individual sales branches and their server lock states. [LMS tabs](../../src/components/learning/LearningManagement.tsx#L88) · [Media controls](../../src/app/media/page.tsx#L51) · [Technical tabs](../../src/app/technical/dashboard/page.tsx#L13) · [HR feature definitions](../../src/components/hr/HRDashboard.tsx#L74) · [Podcast](../../src/app/podcast/page.tsx) · [SalesView](../../src/modules/crm/SalesView.tsx) · [Module matrix](./04_MODULE_FEATURE_MATRIX.md)

## Registry and route comparison

- The sidebar has its own arrays. The registry supplies header titles, descriptions and fallback breadcrumbs/links. The registry filters six nominal specialty groups out of its exported Department Workspaces section, leaving Interns and Operation Team. [Registry](../../src/lib/navigation.ts) · [ModulePage](../../src/components/ui/ModulePage.tsx)
- Registry entries `/workspace`, `/teams`, `/designations`, `/projects`, `/task-handover`, `/finance` and `/expenses` have no dedicated page. The global catch-all can show a placeholder rather than a 404, with explicit trainer and counselor branches. The Project API and technical project content are separate from the generic portfolio URL. Learning has a separate catch-all. [Global catch-all](../../src/app/[...slug]/page.tsx) · [Learning](../../src/app/learning/[...slug]/page.tsx)
- Governance and work paths such as `/account-management`, `/admin`, `/hierarchy`, `/tasks`, `/attendance`, `/leave`, `/meetings`, `/workspaces` and `/reports` exist outside the standard sidebar. The module matrix maps nested routes and gated functions. `/fdp-sessions` reuses SalesView. The header/sidebar brand both open Home, and Education has two entry points. [Module matrix](./04_MODULE_FEATURE_MATRIX.md) · [FDP entry](../../src/app/fdp-sessions/page.tsx)
- Authenticated desktop/mobile render comparison **BLOCKED**. These trees reflect source conditions. [Evidence boundary](./01_FOUNDER_WORKSPACE_INVENTORY.md)
