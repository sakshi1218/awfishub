# Module and route inventory

## Inventory counts

- App Router page files: **58** (includes catch-all pages and auth/error surfaces).
- API `route.ts` files: **96** (file count, not the number of active HTTP methods; includes deliberately locked handlers).
- Prisma models: **52**.
- Playwright/Cypress/Jest/Vitest dependency/config: **none found**.
- Node-style `.test.ts` source files: multiple offline and opt-in PostgreSQL suites; exact test totals are in `08_E2E_TEST_RESULTS.md` after execution.

## Route-to-component traceability

| Route/page | Primary component/data dependency | Related API/domain | Status from source |
|---|---|---|---|
| `/` | role dispatcher in `src/app/page.tsx`; dashboard components | `/api/me`, identity and dashboard services | Real role resolution with presentation fixtures in some dashboards |
| `/login`, `/auth/confirm`, `/auth/set-password`, `/link` | auth pages and token URL helpers | `/api/auth/*`, `/api/auth/link` | Auth flows present; runtime not tested |
| `/dashboard`, `/overview`, `/workspaces` | dashboard/department page components | identity, tasks, employee and department data | Multiple destinations; `/overview` is not a simple duplicate without runtime review |
| `/account-management`, `/admin`, `/settings` | AccountManagement, AdminDashboard, settings page | account link and RBAC APIs | Operational security surfaces; possible settings/admin overlap |
| `/employees`, `/overall-employees` | employee directory/profile components | employee APIs and employee mutations | Mixed persisted and mock information |
| `/departments`, `/organization`, `/hierarchy` | department/org chart components | department/hierarchy APIs | Overlapping views; hierarchy API present |
| `/tasks`, `/my-tasks` | shared `TasksView` | `/api/tasks`, task comments | Same UI module, distinct route intent |
| `/daily-reports`, `/my-reports`, `/reports` | daily report page; shared `ReportsView` | daily report and reports APIs | Submission and reporting views; ownership should be clarified |
| `/meetings` | meetings page; imports mock meeting fixtures | meeting and action item APIs | Persisted API exists; UI data source needs integration proof |
| `/attendance`, `/leave` | page components / AppContext | attendance/correction and leave APIs | Attendance route active; leave route phase-gated per docs |
| `/sales`, `/sales/*` | shared `SalesView` | active and locked sales APIs | Mixed; check each exact method for locked response |
| `/colleges`, `/open-market`, `/campaigns`, `/fdp-sessions` | legacy AppContext pages or SalesView | college/lead/FDP APIs | Mixed persisted/fixture; overlapping CRM concepts |
| `/education`, `/education/overview`, `/learning/[...slug]`, `/my-learning` | LearningManagement, VerticalDetailView, employee panel | catalogue/demo sources | Partly mock-backed; catch-all behavior needs browser validation |
| `/hr` | `HRDashboard` | AppContext; no matching HR domain API family identified | Explicit sample/demo flows |
| `/media`, `/podcast` | media sections, ad/insights panels, podcast page | media/podcast APIs | Backend exists; page integration not proven |
| `/assets` | assets page and shared app state | `/api/assets*`, asset ops | Backend domain exists; UI persistence needs confirmation |
| `/my-projects`, `/technical/projects`, declared `/projects` | employee and technical project panels | `/api/projects*` | APIs exist; `/projects` page absent |
| `/technical/dashboard`, `/technical/documentation`, `/technical/reports` | technical content components | reports/projects and document UI | Shared content panels can duplicate child routes |
| `/tech`, `/innovation` | TechWorkspace / VerticalDetailView | preview/domain context | Distinct labels; innovation uses founder mock pillar data |
| `/telecaller` | telecaller page | AppContext | Legacy data flow; nested declared destinations absent |
| `/documents`, `/events`, `/placement-drives`, `/notifications`, `/my-profile` | respective app pages | context and related services | Individual implementation; runtime not tested |

## Active API route inventory by feature

The 96 route files are grouped below. A route file can export multiple methods. See handler exports at the source file for the exact method set. `_locked/original-route.ts` is not an active route handler.

| API family | Route files / key paths | Backing domain/schema |
|---|---|---|
| Auth and identity | `/api/auth/{login,logout,me,confirm,password,link}`, `/api/me` | Supabase session; Employee auth link |
| Employee linking/admin | `/api/admin/employees/**` | AccountLinkToken, AuditLog, Employee |
| Employee/department/hierarchy | `/api/employees/**`, `/api/departments/**`, `/api/hierarchy` | Employee, Department, ReportingHistory, RBAC |
| Tasks and reports | `/api/tasks/**`, `/api/daily-reports/**`, `/api/reports` | Task, TaskComment, DailyReport |
| Meetings and notifications | `/api/meetings/**`, `/api/notifications` | Meeting, participants, action items, Notification |
| Attendance and leave | `/api/attendance/**`, `/api/leave/**` | Attendance, AttendanceCorrectionRequest, LeaveRequest/Approval |
| RBAC | `/api/rbac/**` | Role, Permission, grants, audit log |
| Sales | `/api/sales/**` | College, CollegeVisit, SalesLead/Followup, agreement, FDP, targets |
| TDS | `/api/accounts/tds/**` | TDS credentials/session/access/filing/history/assignment |
| Assets | `/api/assets/**` | AssetCategory, Asset, AssetAssignment, AssetMaintenance |
| Projects | `/api/projects/**` | Project, ProjectMember, ProjectActivity, ProjectReview |
| Media/podcast | `/api/media/**`, `/api/podcasts/**` | MediaItem, Podcast |

## Permissions and external integrations

Permission source is database-backed RBAC plus `src/lib/authz*`, role/permission migrations and `docs/database/RBAC.md`. Exact per-route mapping belongs in endpoint tests; no guessed business matrix is asserted here. External integration evidenced: Supabase Auth/PostgreSQL. Export libraries operate in application/browser context. No payment, email delivery, storage SDK, AI API or webhook client dependency was found.

## Declared navigation paths without exact page files

Examples include `/workspace`, `/teams`, `/designations`, `/projects`, `/task-handover`, nested media/trainer/counselor/telecaller/sales/intern/operations routes, many `/learning/*` paths, `/expos`, `/experts`, `/finance`, and `/expenses`. Some may be served by `[...slug]` or learning catch-all pages; that does not prove intended functionality. Classify each by direct browser result before calling it broken.
