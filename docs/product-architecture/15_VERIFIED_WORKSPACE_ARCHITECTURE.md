# Verified role-based workspace architecture

## Purpose and boundary

This architecture extends the existing verified dashboard selection to the current `ADMIN` RBAC role and supplies a minimal read-only Admin overview. It preserves the existing Founder workspace and keeps other real roles unsupported until their individual workspace and data contracts are implemented.

Dashboard and sidebar selection are presentation. They do not grant or imply API permissions. APIs continue to resolve the caller from the verified Supabase session and enforce effective RBAC roles, scopes, target rules, and database constraints on every request.

### Included

- Reuse `AuthContext`, `/api/me`, `resolveVerifiedDashboard`, `DashboardAccessState`, and the common application shell.
- Map eligible, active, server-reported ADMIN role holders to one read-only Admin overview.
- Preserve a separate explicit demo preview path for the synthetic `ADMIN-001` persona.
- Add a minimal Admin sidebar with only its overview destination.
- Add route-level presentation checks and automated coverage for role, status, preview, and fallback cases.

### Excluded

- Changing the ADMIN role or permission catalogue, creating RBAC records, or adding migrations/grants/RLS policies.
- Operational directory, role-edit, account-link, identity-verification, access-history, security-event, employee-creation/offboarding, or platform-settings screens.
- Mapping HR, Employee, Trainer, Counselor, Sales, Director, Operations Head, Finance, Media, or other roles to prototype dashboards.
- Assigning any role to the QA pilot or creating a fake authenticated session.

## Verified identity flow

```mermaid
flowchart TD
  A[Supabase Auth session] --> B[Server validates with auth.getUser]
  B --> C[Employee lookup by authUserId]
  C --> D[Eligibility and effective RBAC context]
  D --> E[GET /api/me]
  E --> F[AuthContext: verified employee, roles, capabilities]
  F --> G{Eligible and not inactive?}
  G -- no --> H[Existing loading / signed-out / not-linked / ineligible / unavailable state]
  G -- yes --> I{Supported workspace priority}
  I -- isFounder --> J[Existing Founder Dashboard]
  I -- has effective ADMIN --> K[Read-only Administrator Overview]
  I -- otherwise --> L[Unsupported role state]
```

`/api/me` derives identity from a server-verified Supabase user and the linked `Employee.authUserId`. Its role list is assembled from active, effective database RBAC assignments; `eligible` and `status` are checked before mapping. Email, legacy `Employee.role`, designation, department label, browser storage, and demo persona identity are not inputs to real workspace selection.

## Deterministic workspace selection

| Priority | Server-derived condition | Home presentation |
|---:|---|---|
| 0 | Session loading, signed out, not linked, unavailable, ineligible, or employee status `INACTIVE` | Existing explicit access state; no workspace |
| 1 | Eligible `identity.isFounder === true` | Existing Founder Dashboard |
| 2 | Eligible identity includes effective role `ADMIN` | Administrator Overview |
| 3 | Any other roles or no role | Unsupported-role state |

Founder retains priority if both Founder and ADMIN are present. The resolver selects one presentation; it does not assemble a combined page or derive a permission set. API authorization continues to evaluate the actor's full current server-side role/scope context. The role-to-workspace object and explicit order can be extended as later role workspaces are approved and built.

Only the real backend role list and the server-derived Founder flag participate in real resolution. The old `currentEmployee.id === 'ADMIN-001'` check remains confined to an explicit eligible demo-preview path.

## Routes and presentation

| Route | Real eligible ADMIN | Other real identities | Explicit eligible demo preview |
|---|---|---|---|
| `/`, `/dashboard`, `/overview` | Same `AdminWorkspaceOverview` read-only presentation. Login's existing safe default `/dashboard` is unchanged. | Founder is unchanged; other roles retain existing explicit unsupported/access states. | Existing demo persona dispatcher; only the selected synthetic Admin opens the old Admin prototype. |
| `/admin` | `AdminWorkspaceRoute` checks `AuthContext` identity and effective role, then renders the same read-only overview. | Signed-in identities without ADMIN see the existing access-state UI; authentication middleware still sends anonymous visitors to login. | The legacy Admin UI is dynamically loaded only when the explicit Admin demo persona is selected. |
| Sidebar | One item: **Administrator → Overview → `/admin`**. The item is active on the Admin home aliases too. | Existing role presentation remains unchanged. | The legacy synthetic Admin sidebar remains a separate mock preview. |

The generic demo-persona route block no longer intercepts `/admin`; this route has its own role-aware presentation gate. The rest of `DEMO_PERSONA_ROUTES` is unchanged. The common shell remains in place. The operational Admin branch does not expose the old Admin Console, Company Pillars, Accounts, HR, Media, Sales, or Technical Team prototype links.

## Operational Admin overview

The initial screen displays a heading, the verified employee name, and a short read-only explanation that operational Admin tools are not connected to this overview yet. It displays no employee counts, records, role assignments, permission controls, access history, or success feedback. It does not read `AppContext.employees`, `usePermissionStore`, the local permission key, or fixture collections. The mock `AdminDashboard` is a dynamically loaded component reachable only through explicit demo preview.

The sidebar intentionally exposes only **Overview**. Although directory, RBAC catalogue/access, and RBAC audit APIs exist, the current employee directory includes sample detail panels and the Admin permission editor is local-only. They are not presented as operational Admin destinations in this ticket. Account Management stays Founder-only; identity verification stays Founder-only; Settings remains a client-side simulation; and there is no general security-event UI.

## Security invariants

- The route checks `identity.eligible`, `identity.employee.status`, and an effective `ADMIN` role for the operational UI branch. It does not trust a route parameter, persona ID, legacy role string, name, email, or browser storage.
- A preview requires the existing signed-in and eligible demo-preview state. `ADMIN-001` never enters real-role resolution and does not affect the session or API actor.
- The Admin overview makes no mutations and calls no operational data API. The page gate and sidebar are not substitutes for endpoint authorization.
- Existing owner-controlled `FOUNDER` and `ADMIN`/`MEDIA` assignment rules remain unchanged. No role assignments or permission catalogue changes are made.
- Finance restrictions, Founder-only identity verification and account linking, demo-environment policy, audit mechanisms, database constraints, and RLS remain unchanged.
- The pre-existing QA pilot remains untouched. The existing QA report documents that the `DEMO-` identity is development-only and has no effective EMPLOYEE role.

The 37 current ADMIN permission mappings remain broad and unchanged. Product/security review of whether that catalogue should be split, narrowed, or retained is still open; this UI does not expose permission editing.

## Future role workspaces

Add a role to the resolver only after its operational workspace and data/permission boundary are defined. Keep the same pipeline: verified `/api/me` identity → explicit selection priority → role-specific presentation → APIs enforcing permissions independently. Implement HR onboarding separately with explicit intake, verification, invitation/linking, role assignment, and lifecycle approvals. Do not use demo persona dashboards as real-role substitutes.

## Source map

- Identity and dashboard resolution: [AuthContext](../../src/context/AuthContext.tsx), [session identity client](../../src/lib/session-identity-client.ts), [current identity endpoint](../../src/app/api/me/route.ts), [dashboard mapping](../../src/lib/dashboard-mapping.ts), [dispatcher](../../src/app/page.tsx)
- Admin route split and view: [Admin route](../../src/app/admin/page.tsx), [route gate](../../src/components/admin/AdminWorkspaceRoute.tsx), [read-only overview](../../src/components/admin/AdminWorkspaceOverview.tsx), [legacy demo Admin](../../src/components/admin/AdminDashboard.tsx)
- Shell presentation: [presentation flags](../../src/context/useDashboardPresentation.ts), [application layout](../../src/components/layout/AppLayout.tsx), [sidebar](../../src/components/layout/Sidebar.tsx), [demo persona routes](../../src/lib/demo-persona-routes.ts)
- Security policy: [session resolver](../../src/lib/auth.ts), [auth eligibility](../../src/lib/auth-core.ts), [RBAC authorization](../../src/lib/authz-core.ts), [RBAC database policy](../database/RBAC.md)
