# Founder workspace inventory

The verified Founder home is one component behind `/`, `/dashboard` and `/overview`. An eligible employee linked to an active RBAC `FOUNDER` role is mapped through `/api/me` and `AuthProvider`. Protected pages use `AuthProvider → AppProvider → AppLayout`. The application context projects the Founder into the legacy `CHAIRPERSON` UI identity and also initializes fixture data. A screen consuming that context can combine real identity with local or mock metrics. [Route shell](../../src/components/auth-shell/RouteShell.tsx) · [Dispatcher](../../src/app/page.tsx) · [Mapping](../../src/lib/dashboard-mapping.ts) · [Context](../../src/context/AppContext.tsx)

| Surface | Current structure | Evidence |
|---|---|---|
| Executive home | Welcome and three pillar buttons, normal app sidebar and department dock. The immersive layout is for explicit demo Chairperson preview. | [Home](../../src/modules/founder-dashboard/FounderDashboard.tsx) · [Layout](../../src/components/layout/AppLayout.tsx) |
| Business oversight | Education opens a URL; Innovation and AI & IT open inline drilldowns. The shared detail component presents fixture KPIs, director, team, project milestones, tasks and activity. | [Navigation](./02_COMPLETE_NAVIGATION_TREE.md) · [Widget inventory](./03_DASHBOARD_WIDGET_INVENTORY.md) |
| People and governance | Persisted employee directory and identity integration. Account links, RBAC, department/hierarchy management and audit have distinct gates. The sidebar label Settings & Roles opens a simulation matrix. | [Employees](../../src/app/employees/page.tsx) · [Settings](../../src/app/settings/page.tsx) · [Permissions](./05_FOUNDER_PERMISSIONS_ANALYSIS.md) |
| Department and operation screens | Home dock links Sales, Media, Technical, Accounts, Podcast and HR. Other workflows appear through local links and direct routes. Source maturity varies by screen and action. | [Module matrix](./04_MODULE_FEATURE_MATRIX.md) · [Business workflows](./06_EXISTING_BUSINESS_WORKFLOWS.md) |
| Demo preview | The presentation provider can select alternative menus only for an eligible signed-in session with explicit preview state. The backend still authorizes the real session. | [Presentation](../../src/context/useDashboardPresentation.ts) · [Role dashboards](./07_EXISTING_ROLE_DASHBOARDS.md) |

## Evidence boundary

Middleware page access, client render, and API authorization are separate. The shell exempts the verified Founder from the ordinary-user demo-persona route block. Scope and special gates still apply in the APIs. Matching model names do not establish that a given screen persists data. [Middleware](../../src/lib/supabase/middleware.ts) · [Persona route list](../../src/lib/demo-persona-routes.ts) · [Authorization](../../src/lib/authz-core.ts)

The prior IA audit correctly describes registry/sidebar/route divergence, but combines different presentations. Its normalized tree is historical supporting context. [Prior IA report](../qa-audit/03_INFORMATION_ARCHITECTURE_AUDIT.md)

**Founder desktop and mobile browser verification is BLOCKED.** Playwright has anonymous smoke coverage and no Founder storage-state setup or supplied authorized session. This run contains source evidence only for Founder modules. No current database reads or screenshots substantiate these findings. The existing pilot was outside the scope of evidence collection. [Playwright config](../../playwright.config.ts) · [Anonymous spec](../../tests/e2e/anonymous-smoke.spec.ts) · [QA history](../qa-audit/08_E2E_TEST_RESULTS.md)

[Executive summary and report index](./00_EXECUTIVE_SUMMARY.md)
