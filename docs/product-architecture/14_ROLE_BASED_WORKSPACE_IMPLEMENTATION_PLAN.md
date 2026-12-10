# Role-based workspaces — implementation plan

## Goal and constraints

Establish genuine role-based workspaces using the verified employee identity and existing server authorization, while preserving the Founder dashboard and keeping product responsibilities separate. This is a recommendation only; no code, database, role, grant, account, or permission was changed for this analysis.

**Security invariants:** Supabase-verified session is the identity source; `Employee.authUserId` links the identity; employee must be active, non-demo, and Founder-verified for RBAC eligibility; capabilities come from effective database roles/grants; every mutation is server-authorized; client personas remain sample-data previews only. Preserve Founder-only identity verification and account-link safeguards, protected Founder role, owner-only ADMIN/MEDIA assignment and revocation, Finance delegation restrictions, database triggers/RLS, append-only role history, and audit writes.

## Responsibility boundary

| Role | Recommended workspace responsibility | Explicit boundary |
|---|---|---|
| Founder | Executive strategy, company-wide oversight, reserved identity verification, policy and named approval of owner-run protected-role decisions. | Preserve current Founder experience. No browser-only expansion of owner-controlled operations. |
| Administrator | Platform access operations within approved capability: authorized employee/department reads, ordinary role/grant management the Admin's role covers, operational access review and permitted employee lifecycle tasks. | Not system-role owner; cannot grant/revoke ADMIN or MEDIA; no Finance or account-linking authority under current catalogue; no Founder identity verification. |
| HR | Hiring/onboarding coordination, employment documents, appraisal, offboarding requests, leave and attendance operations according to approved HR permissions. | HR workflows must not create Auth identities or bypass account linking, identity verification, role assignment, or the immutable employment/audit controls. |
| Employee | Self-service profile, own attendance/leave, assigned tasks/projects/documents/meetings and own notifications according to capability. | Self-service views do not grant access to others' records. |
| Trainer | Learning delivery, course/batch/faculty workflows and learner progress with defined education scopes. | Separate learner/business data from employee identity and HR administration. |
| Counselor | CRM and counseling records with explicit student/lead ownership and privacy scope. | No general employee/RBAC administration. |

ADMIN is a high-impact operational role: current database mappings include organization-level employee, hierarchy, task, project, department, document, media, LMS, event, meeting, report and RBAC capabilities. The product owner and security owner should confirm this scope before making a real Admin landing operational.

## Smallest safe sequence

### 0. Approve policy and experience boundaries

Record product/security approval for the Admin's job, exact module/action scope, permissible role delegations, employee deactivation process, account-link ownership, event/audit visibility, escalation route, and emergency recovery. Confirm that the existing organization-wide ADMIN permission bundle is still intended. Do not infer missing permissions from the UI prototype.

**Acceptance:** signed decision record names capabilities, exclusions, accountable owners, required reasons/approvals, retention and audit expectations. Explicitly confirms the owner procedure remains mandatory for ADMIN/MEDIA role changes.

### 1. Add a genuine ADMIN dashboard resolution

Extend the verified role-to-workspace resolution for an eligible real ADMIN only after step 0. Use `GET /api/me`'s server-derived active roles and eligibility; do not use `Employee.role`, `ADMIN-001`, localStorage, query parameters, email, or a Founder exception. Provide explicit loading, signed-out, not-linked, ineligible, unavailable and unsupported states. Keep signed-in demo persona preview a separate mode. Implement a role-specific landing and navigation metadata sourced from the same resolver.

**Acceptance:** an eligible real ADMIN resolves to the Admin workspace; an EMPLOYEE with no ADMIN role, inactive/unverified/demo identity, unlinked account, or unsupported role cannot. Founder landing and sidebar regression coverage remains unchanged. `/admin` itself enforces verified role presentation; API authorization continues to run independently.

### 2. Replace the mock directory with read-only operational data

Retain the visual shell and components where useful. Build the initial Administrator directory from `/api/employees`, `/api/departments`, and employee detail/read policies. Keep row-level allowed fields and department scopes enforced by the API. Remove fixture merging from the operational Admin view; show empty, denied and unavailable states separately. Do not join data by email or display synthetic rows as production records.

**Acceptance:** rows and counts match authorized server responses; search/filter only narrows returned authorized rows; no mock records or failed-fetch fallback is labeled operational; unauthorized fields and targets remain inaccessible at the API.

### 3. Build RBAC UI on existing server contracts

Replace `usePermissionStore` in the operational workspace with `/api/rbac/roles`, `/api/rbac/employees/[id]`, role assignment/revocation routes, department-grant routes, and `/api/rbac/audit`. Reuse existing reason validation, server actor derivation, `assertCanGrant`, audit, notification and trigger behavior. The UI should render each role's active/protected/system-assigned status and permission scopes from the catalogue, show current/revoked assignments separately, and report server refusal reasons without optimistic fake success.

The UI must not offer ADMIN or MEDIA grant/revoke, Founder role edits, Finance delegation, self-grants, out-of-scope department grants, or grants the actor does not fully cover. Ordinary role assignment can still be refused by server policy even when the button is visible. Do not treat feature/action labels from `src/lib/permissions.ts` as server capability codes.

**Acceptance:** all changes persist only through authorized APIs; refresh returns the persisted state; every attempted refused operation leaves state unchanged and is auditable where policy requires; UI restrictions match server restrictions without replacing them.

### 4. Separate account access, employee lifecycle and audit work

- Keep account linking in the existing Founder-only `/account-management` flow until policy explicitly changes. Do not equate HR onboarding or Admin role administration with Supabase Auth user creation/linking.
- Add only approved activation/deactivation UI using employee lifecycle routes. Show the precondition that active roles/grants must be revoked first; ADMIN/MEDIA role removal requires the owner procedure. Preserve Founder-target protection.
- Connect RBAC audit read first. A broader security-event monitor needs an approved event taxonomy, query scopes, retention, sensitive-field handling, alert ownership, and accessible server APIs. The current RBAC audit route is not a general security-event feed.
- Keep `/settings` appearance preferences separate from platform configuration. System configuration is missing as an authorized data-backed feature and needs a product/security decision before a settings API is defined.

**Acceptance:** a single action never silently unlinks an Auth identity, revokes roles, deactivates employment, or removes sessions as side effects; all multi-step lifecycle decisions show the correct owner and audit history.

### 5. Generalize role workspaces for HR, Employee, Trainer and Counselor

Reuse verified identity, role resolution, navigation metadata, shared layout, session states, authorized API client patterns, pagination/filter controls, audit conventions and test helpers. Give each role a deliberately small initial home backed by its own domain services. Keep current Founder page and visual/behavioral mapping independent. Define route-to-capability coverage centrally as an aid to review, while retaining endpoint-level authorization as the security boundary.

HR onboarding is a separate follow-on workflow: recruitment/intake, approved employee record creation, verification evidence/review, account invitation/link, role assignment, department/reporting placement, policy acceptance, and onboarding task completion should be explicit states with distinct actors. No employee-creation endpoint is currently available; do not approximate it through a client form or seed data. Trainer and Counselor workspaces should reuse this infrastructure without inheriting HR or Admin authority.

**Acceptance:** each real role gets only its approved landing and route controls; direct URLs and forged requests are tested at the API; no role obtains another role's dashboard through a persona switch.

## Components and services to retain or replace

| Existing item | Plan |
|---|---|
| Founder dashboard and verified Founder mapping | Retain unchanged; add regression checks before any routing work. |
| Admin component layout, cards, filters, dialog patterns and page shell | Retain selectively as presentation. Replace all fixture/store behavior before calling controls operational. |
| `useDashboardPresentation`, `resolveVerifiedDashboard`, AuthContext and `/api/me` | Reuse as verified role source; add explicit ADMIN resolution only after policy approval. |
| `/api/rbac` catalogue, employee access, assignment, department grants and audit handlers; `rbac-admin` and `authz-core` | Reuse contracts, transactions and policy. Do not duplicate permission decisions in the UI. |
| Employee/departments handlers and lifecycle service | Reuse authorized reads and scoped profile/lifecycle operations. Keep field scope and role constraints. |
| Account Management and account-link endpoints | Preserve the existing Founder gate and account-link controls. Admin is not authorized by the current role catalogue. |
| `src/lib/permissions.ts` and `awfis-hub-permissions-v2` | Keep only for explicitly labeled mock preview if still useful; remove from operational authorization and audit representation. |
| `/settings` matrix and Admin “System Settings” destination | Keep presentation preferences where appropriate; replace no platform state until a defined authorized settings service exists. |

## Required automated test coverage

Tests are requirements for later implementation; none were run as part of this read-only analysis.

1. **Dashboard resolver unit tests:** ADMIN mapping only for verified real identity; inactive, unverified, demo, not-linked, unavailable and unsupported states fail closed; demo Admin selection never changes real identity/capabilities.
2. **Login and route Playwright:** real authorized ADMIN signs in to approved default landing; Admin navigation and refresh/deep links; access-denied cases for non-ADMIN, invalid/ineligible sessions; Founder route/sidebar remains unchanged; anonymous behavior remains unchanged.
3. **RBAC service/API tests:** read permissions and scope; permitted ordinary role and department grants; self-grant, under-scoped grant, Founder-target, Finance, ADMIN/MEDIA, invalid/inactive/demo/unverified target, duplicate and expired grant refusals; revoke-only history; notifications/audits and concurrent conflicting edits.
4. **Employee lifecycle integration:** deactivation refusal with live assignments/grants; proper precondition and audit; Founder protection; ADMIN target cannot be deactivated until owner-controlled system-role revocation has occurred.
5. **Data provenance tests:** production Admin view never merges mock employees, localStorage grants or mock audit history; server errors never display as empty-success state.
6. **Accessibility and responsive tests:** keyboard order, labeled filters and tables, status announcements, dialog focus/escape/restore, 320/375/390/768 widths and desktop; no horizontal page overflow and action targets usable on mobile.
7. **Security regression:** APIs derive actor only from Supabase-verified session and effective DB RBAC; forged role/employee IDs, localStorage edits, route query params, and demo preview cannot authorize a request. Run against isolated test DB fixtures, never production records.
8. **HR onboarding later:** workflow transition/approval tests for creation, identity evidence, invitation/linking, role assignment and reporting placement; no bypass of the owner-controlled roles or database constraints.

## Risks and product-owner decisions

- **High privilege concentration:** the current ADMIN database role carries many ORG permissions, including `rbac.*`, `employees.manage`, `hierarchy.manage`, `assets.manage`, `media.publish` and task/project/department management. Approve whether this is intentionally one role or should be divided into narrower operator roles before exposing screens.
- **Role issuance is owner controlled:** the current active ADMIN account exists, but this repo cannot grant/revoke ADMIN via application APIs. Only the owner-run system-role procedure with a Founder approval reference can do so. This is an intentional deployment/security boundary, not a UI defect to bypass.
- **Account-link ownership:** Admin lacks `accounts.link.manage`; existing UI is Founder-only. Decide whether account provisioning remains Founder-owned or whether a separate audited invite/link capability is approved. Keep Auth user linking distinct from role assignment.
- **Audit scope:** `rbac.view` allows a defined RBAC audit route, not an unrestricted security event log. Decide event categories, access, exports, retention, alerting and access to owner-only `RoleAdministrationLog`.
- **Employee offboarding:** clarify who requests and approves status changes and who coordinates role revocation, Auth unlink/revocation, device recovery and evidence. Preserve the current database requirement that role/grant removal precedes inactive status.
- **System settings:** specify configurable values, ownership, history, rollback and which changes require Founder approval. Theme state is not a configuration backend.
- **HR onboarding:** authorize the employee creation model and workflow separately; ensure it does not imply assignment of owner-controlled roles or automatic identity verification.
- **Admin account fallback:** document recovery and break-glass ownership without embedding an identity exception or default persona in the application.

## Source and evidence limits

Source references and the read-only database results are in [ARCH-001 Admin workspace verification](./13_ADMIN_WORKSPACE_VERIFICATION.md). The implementation plan is based on the current checked-out source and connected development project only. No authenticated browser session was available; real Admin screen rendering, navigation and denial behavior are not browser-confirmed. No changes or tests were performed.
