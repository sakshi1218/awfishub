# ARCH-001 — Administrator workspace verification

## Executive result

The repository contains a substantial **Administrator Permission Management prototype** at `/admin`, and a separate database-backed RBAC API. The prototype is not integrated with that API. Its employee rows, permission controls, templates, summary counts and history come from `AppContext` fixtures and browser `localStorage`. The database has an active `ADMIN` role and one active assignment held by a demo-marked identity in the development environment; no eligible non-demo operational ADMIN account was confirmed. The real ADMIN role has no dashboard mapping. After ordinary login the default destination is `/dashboard`, which resolves unmapped real roles to an access-state page. A real ADMIN opening `/admin` is also rejected by the component's synthetic `ADMIN-001` identity check.

| Question | Result | Evidence type |
|---|---|---|
| Is the Administrator dashboard complete? | Prototype UI is present; operational integration is incomplete. | Source-confirmed |
| Does real ADMIN login resolve to an Admin workspace? | No. ADMIN is absent from verified dashboard mappings and real-mode presentation. | Source-confirmed |
| Does the database have ADMIN available? | Yes; active and marked `systemAssignOnly`. | Database-confirmed |
| Is there an eligible real, non-demo ADMIN assignment? | No such account was confirmed. The database has one active ADMIN assignment whose employee row is active, linked and verified, but it has a demo identity marker and is valid only in the development environment. | Database-confirmed |
| Is synthetic Admin Demo an eligible operational account? | No matching `ADMIN-001` employee record exists in the connected database. The prototype identity is constructed in client demo state. | Source and database-confirmed |
| Pilot status | One active, linked, verified record with `isDemo=false`, but its `DEMO-` employee code marks it as development-only; zero effective active `EMPLOYEE` RBAC assignments. | Database-confirmed |
| Authenticated browser verification | **BLOCKED**: no legitimate Administrator Playwright storage state was present. | Runtime not verified |

This report is a source audit of the checked-out application plus aggregate, read-only queries against the connected development Supabase project. The database query did not return employee names, emails, Auth IDs, or employee UUIDs. No account, role, grant, or record was changed. Browser behavior, deployed UI, and API responses for the real Admin account remain unverified.

## Administrator UI inventory

### Entry and sidebar

`/admin` renders `AdminDashboard`. The route is protected by the common authenticated-page middleware, but the route itself does not resolve the ADMIN role. `AdminDashboard` checks `currentEmployee.id === 'ADMIN-001'` in the client. If that check fails, it renders “Administrator access required.” The regular login does not produce this synthetic employee.

The Administrator sidebar variant is selected only in eligible **demo preview** when the selected persona ID is `ADMIN-001`:

```text
Admin Console
├── Admin Dashboard → /
├── Employee Access → /admin
└── System Settings → /settings
Company Pillars
├── Education → /education/overview
├── Education Management → /education
├── Innovation → /innovation
└── AI IT Solutions → /tech
Workspaces
├── Media → /media
├── Sales → /sales
├── Technical Team → /technical/dashboard
├── Accounts → /accounts
└── HR → /hr
```

This sidebar is a presentation list, not an authorization policy. Its destinations can show other role gates, previews, or generic modules. A real ADMIN is not given this sidebar because real-mode presentation sets `adminConsole: false` for every real identity.

### `/admin` sections and controls

| Section / control | Display and actions | Data and status |
|---|---|---|
| Header | “Welcome Admin”; describes module, employee permissions, verticals, and access logs. | Static copy. |
| Overview | Four clickable metrics: Total Employees, Active Employees, Employees with Access, Pending Access Requests. Metrics switch to the local directory and set its local status filter. | Counts are derived from mock employees and local permission settings; not live workforce or server access counts. |
| Overview groups | Business Pillars; Other Business Modules; Organization Management; Administration. Module cards navigate to paths in `MODULE_ROUTES`. | First three groups render only on Overview. Destinations do not mean the module data is production-backed. |
| Administration cards | Employee Access Management, Module Permissions, Feature Permissions, Role Templates, Access History, System Settings. | Module/feature cards duplicate section navigation; System Settings goes to the separate `/settings` simulation. |
| Employee Access Management | Search name or ID; filter department and access status. Table columns: Employee ID, Employee Name, Designation, Department, Assigned Director, Vertical, Status, Action. “Manage Access” opens the local editor. | Rows use `AppContext.employees` (mock collection); access status derives from browser storage. Not the `/api/employees` directory. |
| Editor identity bar | “All Employees”, employee selector, selected employee name, designation/department, local status and unsaved-change indicator. | Selector and employee details are from mock context. |
| Editor setup | Role Template select; Copy from Employee select and Copy button; Company Verticals toggle buttons. | Draft-only settings; template names and verticals are client constants. |
| Editor module panels | Module-group list and module access switches. Selected module shows summary and module switch, feature switches, View only / Select all shortcuts, and seven action pills: view, create, edit, delete, approve, export, manage. | Client-side permission vocabulary does not map to the server permission catalogue or endpoint scopes. |
| Editor quick actions | Enable All, Disable All, Revoke Access; Save Permissions and Reset. Revoke opens “Revoke All Access?” confirmation and requires a second action. | “Revoke” updates a local draft. Save writes browser storage and local history, not `EmployeeRole`, grants, or sessions. |
| Simulate Employee Login | Saves a dirty draft, selects the chosen mock employee, and returns to `/`. | Explicit persona preview, not account creation, role assignment, or authenticated employee sign-in. |
| Role Templates | Cards show template module count, verticals and actions; Apply to selected employee changes editor draft. | Templates are source constants. Applying them is not a server RBAC transaction. |
| Access History | Search by employee/name, actor, module; columns Employee, Changed By, Module / Feature, Previous, New, Date & Time. | Entries are generated from local draft diffs with the current presentation name and browser timestamp. Not the append-only server audit log. |
| Errors/loading | Permission store has `ready` and `error`; malformed local storage falls back to seeded data and exposes an error state to the component. | Does not represent server availability or API authorization failures. |

The dashboard declares 17 mock modules (`Education`, `Innovation`, `AI IT Solutions`, `Media`, `Sales`, `Technical Team`, `Accounts`, `HR`, `Overall Employees`, `Employee Directory`, `Organization Structure`, `Department Management`, `Director and Team Management`, `Employee Roles`, `My Tasks`, `Projects`, `Reports`) and seven UI actions. These labels and feature names are not a proxy for the current server capabilities.

### Classification

| Feature | Classification | Finding |
|---|---|---|
| Admin layout, tabs, cards, editor and confirmation | Mock / client-side simulation | UI and actions work against local state only. |
| Employee directory in Admin | Mock / client-side simulation | Uses seeded `MOCK_EMPLOYEES`, not the persisted employee endpoints. The separate `/employees` page has server reads and a distinct Founder identity-verification action. |
| Permission edit, templates, copy, bulk enable/disable, revoke | Mock / client-side simulation | `usePermissionStore` serializes to `localStorage` key `awfis-hub-permissions-v2`. It never calls `/api/rbac`. |
| Access history | Mock / client-side simulation | Local diff log can be edited or cleared with browser storage; it is not a trusted audit record. |
| Employee accounts and invitations | Backend available, Admin UI disconnected / policy restricted | Account linking has dedicated endpoints and UI at `/account-management`, but that UI is Founder-only and the ADMIN catalogue has no `accounts.link.manage`. Do not expose it to Admin by changing the page gate without product and security approval. |
| Employee and department reads | Backend available, Admin UI disconnected | `/api/employees`, employee detail and `/api/departments` have session/RBAC-scoped server handlers. `/admin` uses mock rows. |
| RBAC catalogue and employee assignments | Backend available, Admin UI disconnected | `/api/rbac/roles`, `/api/rbac/employees/[id]`, role assignment/revocation, department grants, and audit routes use server-derived actor context and policy checks. The Admin editor does not call them. |
| `ADMIN`/`MEDIA` assignment changes | Locked by security policy | The application refuses these role changes for every actor, Founder included. The database permits only owner-run `awfishub_system_role_change` with Founder approval details and audit ledger. |
| Identity verification | Locked to Founder | The verification endpoint enforces eligible Founder actor. Admin UI has no connected verification control. |
| Finance / Finance role | Locked by policy | ADMIN lacks finance permissions and cannot grant Finance. Founder or eligible ELEVATED_DIRECTOR approval is required by grant policy. |
| System settings | Mock / partial | `/settings` includes client role-permission simulation and appearance controls, not a platform configuration API. |
| Security event monitoring | Missing as an Admin workspace | RBAC audit is available through a scoped API; no connected Admin audit UI or general security-event dashboard was found. |
| Account activation/deactivation | Backend partially available, UI disconnected | Employee lifecycle routes enforce server policy and audit. Deactivation is blocked while active roles/grants remain; an ADMIN target requires the owner process to remove its system-assigned role first. No corresponding operational controls exist in `AdminDashboard`. |

## Authentication and real ADMIN routing

1. Login posts credentials to `/api/auth/login`; the default post-login destination is `/dashboard` (or an explicitly safe same-site `next` path).
2. The server validates the Supabase Auth session with `auth.getUser()` and resolves `Employee` only by `Employee.authUserId`. Email, localStorage persona and client-supplied employee/role IDs are not the identity source.
3. Inactive or unlinked records are denied. RBAC context loads active roles and grants from the database; role assignments must be active and in their validity window. The actor must be non-demo and identity-verified to be eligible for permissions.
4. `/api/me` returns the verified employee projection, `eligible`, active role codes, bundles, organization-level capabilities and department grants. The legacy `Employee.role` field is not an authority and is not returned as a role claim.
5. `resolveVerifiedDashboard` currently maps only eligible FOUNDER to a real dashboard. ADMIN is explicitly unmapped. `/dashboard` renders “No dashboard is available for your role yet” for a signed-in eligible ADMIN.
6. `/admin` passes the generic authenticated-page middleware, then `AdminDashboard` checks the synthetic client ID `ADMIN-001`. A real ADMIN has a database UUID identity and AppContext does not project it as `ADMIN-001`; the component renders its access-required card.
7. The Administrator sidebar is also demo-only (`demoPreview` plus synthetic ID). An authenticated user can select the Admin demo persona only as a mock-data preview; this does not alter `/api/me` or confer ADMIN permissions.

This creates a clear distinction: the database has a real authorized ADMIN assignment; the visible Admin dashboard is a synthetic preview with local sample data. No hard-coded real-user identity exception or role bypass should bridge them.

## Database verification (read-only)

Connected development Supabase project: `dvhunjdjfvowkbtmmvsf` (project name shown by the authorized connector: Department Dashboard). Read-only SELECT queries returned aggregates, environment-marker status and the ADMIN permission/scope catalogue only. No identity values were selected.

- ADMIN role: present, active, `systemAssignOnly = true`.
- Active ADMIN assignments: 1. The assigned employee row is active, linked to Auth, verified and has `Employee.isDemo=false`; a separate aggregate check found that its employee code or email has a source-defined demo marker. `DeploymentEnvironment` confirms `development`. Therefore this is a development-only demo identity holding the real database ADMIN role, not evidence of an eligible non-demo operational ADMIN account. No identity was retrieved in the query result or report.
- Employee record matching synthetic `ADMIN-001`: 0. Eligible records matching it: 0.
- Pilot `DEMO-QA-PILOT2026QA-EMP01`: exactly one record; active, Auth-linked, identity-verified, `isDemo=false`; the `DEMO-` code means the source treats it as a development-only identity. Zero effective active RBAC `EMPLOYEE` assignments. It has not been granted an effective EMPLOYEE RBAC role; do not interpret the `isDemo` column alone as a production eligibility decision.

ADMIN role permission mappings observed in this database (37):

| Scope | Permission codes |
|---|---|
| ORG | `assets.manage`, `attendance.view`, `dailyreports.view`, `departments.manage`, `documents.manage`, `employees.invite`, `employees.manage`, `employees.view`, `events.manage`, `hierarchy.manage`, `hierarchy.view`, `leave.view`, `lms.manage`, `media.publish`, `media.view`, `meetings.manage`, `meetings.view`, `projects.manage`, `projects.view`, `rbac.grants.manage`, `rbac.roles.assign`, `rbac.view`, `reports.operational.view`, `tasks.create`, `tasks.manage`, `tasks.view` |
| OWN | `assets.view_own`, `attendance.checkin`, `attendance.correction.request`, `dailyreports.submit`, `departments.view`, `documents.upload_own`, `leave.cancel_own`, `leave.request`, `notifications.view_own`, `projects.propose`, `tasks.update_assigned` |

The role has no `finance.*` or `accounts.link.manage` mapping. Effective capability remains subject to handler-specific target, relationship, state, and owner-controlled rules. Role availability is not equivalent to a UI or account permission to assign it.

## API authorization and security boundaries

- RBAC reads require a verified session and `rbac.view` at ORG. Changes use `rbac.roles.assign` or `rbac.grants.manage`, then `assertCanGrant`, target eligibility and scope checks, transactional audit, notifications, and database triggers.
- Self role/grant changes are refused. ADMIN and MEDIA are refused by application grant/revoke paths for all callers, including Founder. `FOUNDER` is protected and owner-controlled. A grantor must hold every permission of a delegated role at the relevant scope. Finance-role/finance-permission delegation is limited to Founder or ELEVATED_DIRECTOR.
- The owner-run system-role procedure records a Founder approval reference/reason and appends `RoleAdministrationLog`; it requires an actual database owner session. Do not replace this process with a normal Admin screen or change `systemAssignOnly`.
- `accounts.link.manage` is separate from RBAC role management. Account linking is Founder-gated and includes safeguards for Founder targets and the last linked Founder.
- Employee lifecycle status changes are separate from Auth unlinking and RBAC revocation. Database guards prevent an employee becoming inactive while any role/grant remains. Owner-managed ADMIN role revocation must precede deactivation.
- The current Admin UI's local permission toggles and “Revoke Access” are dangerous in presentation: their names imply real authorization changes although they do not alter the server. Keep these clearly identified as preview-only until replaced.

## Browser verification

**Status: BLOCKED — no authorized real Administrator session was available.** The checked-out Playwright config has a single Chromium project and the included end-to-end spec covers only anonymous login, anonymous `/api/me`, and protected-page redirection. No Admin authentication storage state or role-based Admin Playwright project exists. The connected database's one eligible account does not supply permission to impersonate it, and no credentials or identity were used.

Not browser-confirmed: login landing for real ADMIN; sidebar; `/admin` denial under a real ADMIN; employee directory; account management; RBAC interactions; access-denied states; desktop/mobile rendering. No authenticated screenshots were captured. Do not treat existing anonymous screenshots/reports as Admin evidence.

## Source references

- [Admin component](../../src/components/admin/AdminDashboard.tsx), [synthetic Admin permission store](../../src/lib/permissions.ts), [Admin route](../../src/app/admin/page.tsx)
- [Dashboard resolver](../../src/lib/dashboard-mapping.ts), [dashboard dispatcher](../../src/app/page.tsx), [presentation flags](../../src/context/useDashboardPresentation.ts), [AuthContext](../../src/context/AuthContext.tsx), [session resolver](../../src/lib/auth.ts), [/api/me contract](../../src/lib/current-identity.ts)
- [Admin sidebar](../../src/components/layout/Sidebar.tsx), [RBAC services](../../src/lib/ops/rbac-admin.ts), [RBAC API routes](../../src/app/api/rbac/roles/route.ts), [grant policy](../../src/lib/authz-core.ts), [employee lifecycle](../../src/lib/employee-mutations.ts), [account linking](../../src/lib/account-link-handlers.ts)
- [Prisma role schema](../../prisma/schema.prisma), [owner-controlled system-role migration](../../prisma/migrations/20261212100000_role_system_assign_only/migration.sql), [database RBAC policy](../database/RBAC.md), [pilot verification history](../qa-audit/25_PILOT_ACCOUNT_VERIFICATION.md)
