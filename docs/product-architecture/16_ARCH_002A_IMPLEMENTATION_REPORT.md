# ARCH-002A implementation report

## Status

**Code-complete for the specified presentation boundary.** Verified eligible ADMIN role identities now select a minimal read-only landing; unsupported roles remain unsupported; the Founder mapping and page component remain intact. The real Admin UI is not fully operational: no directory, RBAC management, audit, account-linking, or system-configuration screen was connected. Do not represent this work as completion of the Administrator product workspace.

## Previous and new behavior

| Area | Before | After |
|---|---|---|
| Home resolver | Only eligible Founder mapped; real ADMIN was unsupported. | Eligible, non-inactive ADMIN role maps to `ADMIN`. Founder remains first; other roles remain unsupported. |
| Login destination | Existing safe same-site `next`, otherwise `/dashboard`. | Unchanged. `/dashboard` now displays the mapped ADMIN overview for eligible ADMIN. |
| `/admin` | Authenticated route presented the `ADMIN-001`-gated prototype; route also sat behind the demo-persona shell gate. | Generic authentication middleware remains. A dedicated route gate shows operational overview only for an eligible identity whose `/api/me` roles include ADMIN; demo preview loads the old prototype dynamically; other roles get an access state. |
| Real ADMIN sidebar | Generic/unmapped-role navigation; no verified Admin section. | One **Administrator → Overview** destination, derived from the real role mapping. Legacy multi-section Admin nav remains demo-only. |
| Founder | Existing resolver and FounderDashboard branch. | Same resolver priority and `FounderDashboard` branch; no Founder component change in this ticket. |
| Other real roles | Explicit unsupported/access states. | Still unsupported, pending their own approved workspaces. |
| Mock separation | Admin permission editor used mock employees and localStorage behind synthetic persona. | Operational overview reads verified AuthContext identity only. Legacy UI is dynamically loaded only in explicit eligible Admin demo preview. |

`resolveVerifiedDashboard` checks session state, eligibility, and `Employee.status !== INACTIVE`; then it preserves the server-derived Founder flag priority and checks the effective ADMIN role list. An employee name, legacy role, designation, department, preview ID, localStorage value, or route query cannot select the real Admin workspace.

## Read-only UI and integrations remaining

The operational overview shows only the verified account's display name and an honest unavailability notice. It has no fabricated counts and no mutation path. The real Admin sidebar exposes only Overview. Existing employee list UI is not exposed from this workspace because its detail surface still combines sample content; role editing/history/settings screens likewise remain unconnected. Existing employee and RBAC APIs retain their own authorization and are not called from the new overview.

The old local permission editor remains available as mock demo presentation only. The current Admin permission catalogue (37 mappings) was not changed. Account Management remains Founder-gated; identity verification remains Founder-only; system-role procedures remain owner-controlled; no Finance or system-settings authority was added.

## Files changed by ARCH-002A

- Added `src/lib/admin-workspace-access.ts` and focused tests in `src/lib/admin-workspace-access.test.ts`.
- Added `src/components/admin/AdminWorkspaceOverview.tsx` and `src/components/admin/AdminWorkspaceRoute.tsx`.
- Updated `src/lib/dashboard-mapping.ts` and `src/lib/dashboard-mapping.test.ts` for eligible ADMIN mapping, inactive rejection, Founder priority, and presentation guards.
- Updated `src/app/page.tsx`, `src/app/admin/page.tsx`, and `src/context/useDashboardPresentation.ts` for home and direct-route selection.
- Updated `src/components/layout/Sidebar.tsx` with a one-item real Admin navigation branch. This file already contained uncommitted user changes when work began; those existing changes were retained.
- Updated `src/lib/demo-persona-routes.ts` so `/admin` is handled by its own identity-aware gate.
- Added an anonymous `/admin` protection case to the existing `tests/e2e/anonymous-smoke.spec.ts`.
- Added `docs/product-architecture/15_VERIFIED_WORKSPACE_ARCHITECTURE.md` and this report.

No dependency, package manifest, AuthContext, API authorization, database, migration, role/grant, Founder dashboard component, or environment file was changed. Existing uncommitted changes—including pre-existing changes in the shared layout/sidebar and Founder files—were preserved.

## Automated tests

| Command | Outcome |
|---|---|
| `node --import tsx --test src/lib/dashboard-mapping.test.ts src/lib/admin-workspace-access.test.ts src/lib/demo-environment.test.ts src/lib/auth-core.test.ts src/lib/session-identity-client.test.ts` | **58 passed, 0 failed.** Covers verified mapping, Founder priority, inactive/ineligible/unlinked states, Admin direct-route decision, synthetic preview separation, demo-environment policy, and the existing session/API identity guards. |
| `.\node_modules\.bin\tsc.cmd --noEmit` | **Passed**, exit code 0. |
| `npm run test:e2e -- --reporter=list --workers=1 tests/e2e/anonymous-smoke.spec.ts` | **4 passed.** Login form, anonymous `/api/me`, protected Employees redirect, and anonymous `/admin` redirect with `/admin` return path. |

The test additions were run through a RED/GREEN cycle. Before resolver implementation, the ADMIN mapping expectation failed because ADMIN was unsupported; before route wiring, four source-guard assertions failed for the absent Admin route integration. After implementation, the focused five-file suite passed. A default sandbox run initially failed to spawn Node/Playwright worker processes (`EPERM`); the explicitly requested checks were rerun with approved process execution. No full repository test suite was requested or claimed.

## Browser verification and database boundary

Anonymous Playwright coverage passed. **Authenticated Admin browser verification is BLOCKED** because no authorized Admin Playwright storage state or session was available. No fake session was introduced and no authenticated landing, sidebar, directory, or RBAC browser behavior is claimed as verified.

ARCH-001's read-only database check found one active Admin assignment in the development project attached to a demo-marked identity. That is not a production/non-demo Admin test account. No database checks or writes were performed in ARCH-002A. The QA pilot was not changed and still has no effective EMPLOYEE assignment according to the prior read-only verification.

## Existing pilot: authorized next QA task

The pilot has a `DEMO-` employee identifier and must remain development-only. Do not assign ADMIN. In a separately approved QA operation, an eligible authenticated grantor may assign the ordinary EMPLOYEE role only after confirming the target and role through the current server catalogue:

1. In the authorized development environment, use an identity whose `/api/me` is eligible and has `rbac.roles.assign` at ORG, and whose effective permissions cover every permission/scope in the current EMPLOYEE role.
2. Resolve the pilot's internal employee UUID through the authorized employee directory; confirm active status, identity verification, and that the target is eligible under the development demo policy. Confirm no effective EMPLOYEE assignment already exists.
3. Submit the ordinary role assignment through `POST /api/rbac/employees/{employeeUuid}/roles` with `roleCode: "EMPLOYEE"` and a specific, non-empty QA reason. The server must authorize the grantor and target; do not write `EmployeeRole` directly.
4. Verify the resulting role through the RBAC employee-access read endpoint and audit record. Stop if current role coverage, target eligibility, or environment checks fail; resolve that through the authorized product/QA procedure, not a bypass.

This report records the safe procedure only. It does not perform that assignment or include a target UUID or credentials.

## Remaining decisions and limits

- Review whether the broad 37-entry ADMIN catalogue is still appropriate before connecting operational administration screens.
- Define policy for account-link ownership, directory field scope, employment lifecycle ownership, broader security-event monitoring, audit retention/export, and platform configuration.
- Define/implement each future HR, Employee, Trainer, Counselor, Sales, and departmental workspace before adding its real role mapping.
- Authenticated browser evidence and a non-demo eligible Admin session remain outstanding. The development demo Admin identity is for development only.
