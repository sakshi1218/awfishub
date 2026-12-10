# Implementation roadmap

This is a proposed sequence only. No application or test infrastructure was modified by the audit.

| Order | Workstream | Dependencies / approvals | Acceptance criteria | Regression coverage |
|---|---|---|---|---|
| 0 | Resolve authority and safety | Product owners approve role matrix, workflow owners, test environment and synthetic accounts | Written owners, scope, role permissions, disposable DB verification, reset process | Safety guard tests and environment checks |
| 1 | Reconcile architecture documentation | Engineering confirms current deployed stack/migration state | One current source of truth; stale SQLite report marked historical | Docs link/path check |
| 2 | Route/navigation map | Product approves canonical home, route names, role destinations | Every visible nav item has route owner, auth policy and working/explicit gated behavior | Role-route matrix |
| 3 | Prototype isolation | Product decides whether demo modules remain visible | No demo mutation appears as authoritative; warnings and permissions consistent | Demo isolation and refresh tests |
| 4 | Business workflow contracts | HR, Sales, Education, Finance, Operations owners approve lifecycle/state transitions | State diagram, field definitions, actor/approver and audit/notification contract per workflow | API contract and domain tests |
| 5 | Browser test infrastructure | QA approves test-only dependency/config and CI target | Playwright suite, stable locators, fixture strategy, sanitized artifacts | Smoke across Chromium; browser matrix |
| 6 | P0 auth/RBAC | Approved personas, target runtime roles and DB | Login, linking, scope and denial assertions at browser/API/DB layers | Auth and RBAC suites |
| 7 | Core work/time flows | Task/report/meeting/attendance policies; leave gate remains closed until approved | Persisted, refresh-safe workflows; locked routes clearly communicated | Workflow suites, concurrency tests |
| 8 | Domain modules | Sales/LMS/Finance/HR product approvals | Each exposed module has source of truth and cross-module links | Per-domain API/UI tests |
| 9 | UX/a11y/performance | Browser environment and content fixtures | Responsive/keyboard/accessibility checks and measured performance evidence | Axe + manual smoke + browser perf evidence |
| 10 | Release gate | All owners sign off, known issues accepted | No unresolved P0; tested environment mirrors release controls | Full CI run and readiness report |

No affected application files are prescribed until product decisions are approved. Keep any eventual test-only config/dependencies in a separate reviewed change from product fixes.
