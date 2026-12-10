# Database inventory and fixture manifest

## Read-only environment evidence

Inspection date: 2026-12-09 (client timezone). The configured `.env.supabase-dev.local` project was verified through the development marker and project check: `dvhunjdjfvowkbtmmvsf` (“Department Dashboard”), ACTIVE_HEALTHY, ap-southeast-1, PostgreSQL 17.12. Marker environment is `development`; the app session uses database `postgres` and role `awfishub_runtime`. No secrets or personal identifiers were queried for this report.

There are 53 public tables including `_prisma_migrations`, corresponding to 52 application models. All public application tables have RLS enabled. Counts were collected through authorized read-only administrative SQL. The runtime role can read/count the application tables except the owner-managed immutable `RoleAdministrationLog` and `_prisma_migrations`; no grants were changed.

| Table | Count | Table | Count |
|---|---:|---|---:|
| AccountLinkToken | 0 | Asset | 0 |
| AssetAssignment | 0 | AssetCategory | 0 |
| AssetMaintenance | 0 | Attendance | 0 |
| AttendanceCorrectionRequest | 0 | AuditLog | 4 |
| BundlePermission | 48 | College | 0 |
| CollegeAgreement | 0 | CollegeContact | 0 |
| CollegeVisit | 0 | DailyReport | 0 |
| Department | 0 | DepartmentAccessGrant | 0 |
| DeploymentEnvironment | 1 | Employee | 4 |
| EmployeeBundleGrant | 0 | EmployeePermissionGrant | 0 |
| EmployeeRole | 4 | FDPSession | 0 |
| LeaveApproval | 0 | LeaveRequest | 0 |
| MediaItem | 0 | Meeting | 0 |
| MeetingActionItem | 0 | MeetingParticipant | 0 |
| Notification | 0 | Permission | 54 |
| PermissionBundle | 1 | Podcast | 0 |
| Project | 0 | ProjectActivity | 0 |
| ProjectMember | 0 | ProjectReview | 0 |
| ReportingHistory | 0 | Role | 11 |
| RoleAdministrationLog | 1 | RolePermission | 224 |
| SalesFollowup | 0 | SalesLead | 0 |
| SalesTarget | 0 | Task | 0 |
| TaskAttachment | 0 | TaskComment | 0 |
| TdsAccess | 0 | TdsAssignmentHistory | 0 |
| TdsCredential | 0 | TdsFiling | 0 |
| TdsSession | 0 | TdsStatusHistory | 0 |

Supabase Auth has four users (aggregate only). There are four Employee rows and four EmployeeRole rows. The three active, linked assignments aggregate to one ADMIN, one EMPLOYEE and one FOUNDER; one employee is inactive/unlinked with no role assignment. These existing identities were neither inspected nor treated as test identities. Role catalogue codes are ADMIN, DIRECTOR, EMPLOYEE, FINANCE, FOUNDER, HR, MANAGER, MEDIA, OPERATIONS_HEAD, SALES_DIRECTOR and SALES_EMPLOYEE. No new role assignment was made.

Prisma migration metadata contains 28 rows: 26 applied/finished and 2 rolled back, none unfinished. Supabase's platform `list_migrations` returned no entries and is not a substitute for Prisma migration history. A previous batched Prisma inventory produced cascading P2010s because its first denied query aborted the transaction. Independent queries confirmed intended denies only on `RoleAdministrationLog` and `_prisma_migrations`; see `21_DATABASE_ACCESS_DIAGNOSTICS.md`.

## Final fixture manifest

No rows, Auth users, account links, or other records were created, changed, or deleted. Counts above remain the observed final state. The app's local-only bootstrap/seed scripts reject hosted Supabase, while the web app has no supported employee-creation or Auth-user-provisioning path. Authenticated test accounts therefore remain blocked pending owner-approved provisioning; details are in `20_TEST_ACCOUNT_PROVISIONING.md`.

| Creation method | Records created | Manifest IDs |
|---|---:|---|
| Seed scripts | 0 | None |
| Website forms | 0 | None |
| Temporary audit fixtures | 0 | None |
