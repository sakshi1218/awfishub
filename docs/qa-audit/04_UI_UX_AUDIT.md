# UI/UX audit

## Execution status

**Browser inspection: LIMITED.** Three anonymous Playwright smoke checks ran successfully (login form render, anonymous `/api/me` denial, and employee-page redirect); screenshot `test-results/login-anonymous.png` was captured. Authenticated route, responsive, visual-regression and accessibility coverage did not run because approved test identities are unavailable. Findings below remain source-confirmed usability risks, not claims of pixel-level defects.

The employee profile now has a Founder-only identity-verification status and reason/action control. Status is fetched from a separate Founder-authorized endpoint; ordinary employee detail responses still exclude verification metadata. The UI has not yet been inspected with a live Founder session.

## Source-confirmed usability risks

| ID | Current behavior | User impact | Recommendation | Source / acceptance criteria |
|---|---|---|---|---|
| UX-001 | Sidebar and registry present different labels/destinations, many declared nested paths have no direct page. | Users can reach dead, fallback or misleading destinations. | Align route registry, visible navigation and page ownership. Every visible link must resolve to a deliberate page or explicit unavailable state. | `navigation.ts`, `Sidebar.tsx`, `src/app/**`; test all links per role. |
| UX-002 | Finance component labels itself a UI prototype while Accounts navigation offers operational actions. | Users may assume entries persist as official financial records. | Provide persistent preview banner and disable operational-looking submit controls until backend approval, or make state/persistence explicit. | `FinanceWorkflowSections.tsx`; users can distinguish saved production records from prototype state. |
| UX-003 | HR and learning/counselor pages explicitly describe demo records and non-saved changes. | Users may enter real data or rely on illustrative KPIs. | Keep visible demo warning at each section and avoid mixing demo metrics with real operational dashboards. | HRDashboard, LearningManagement, CounselorCRM; warning remains visible through forms and detail panels. |
| UX-004 | App shell has multiple role variants and labels for “Home”, “Overview”, “Workspace”. | Users may not know where to return or whether destinations differ. | Use one consistent role-specific landing label and explain workspace scope. | Sidebar and page routes; same home destination across nav and breadcrumb. |
| UX-005 | HR dashboard combines a broad set of unrelated lifecycle panels. | Navigation and task context become overloaded; different owners may be mixed. | Organize around recruitment, employee lifecycle and time/leave only after ownership is confirmed. | HRDashboard; each group has named owner and distinct task entry. |

## Visual audit still required

Inspect representative and full route sets in Chromium after an approved safe runtime is available. Record screenshots only from sanitized fixtures. Cover 1920, 1440, 1280, 1024, 768, and 390 CSS-pixel widths, light/dark mode, keyboard focus, table overflow, modal placement, loading/empty/error/success states, and reduced motion. Capture console and failed network requests without secrets.

## Accessibility verification status

No automated axe configuration was found. Source includes some labeled/keyboard-oriented controls (for example SidePanel focus behavior and dialog labels), but this does not establish WCAG conformance. Run automated checks and manual keyboard/screen-reader review before reporting defects as runtime-confirmed.
