# Mock, demo, locked, and incomplete feature audit

| Feature/consumer | Evidence | Classification | Recommendation |
|---|---|---|---|
| `AppContext` legacy operational collections | Imports mock employees/tasks/operations/CRM/education/finance fixtures; demo preview is presentation-only and separate from AuthContext. | Mock-backed presentation state, mixed with API-backed features | Trace each mutator to determine persistence; visibly label preview and never treat persona as identity. |
| Founder dashboard / education overview / innovation | `FOUNDER_PILLARS`, sample agreement PDF text | Safe demonstration only | Keep sample markers on every exported artifact; do not represent as legal/financial record. |
| Counselor dashboard/CRM | `counselor-demo-data`, fixed demo date, masked contacts, “no records saved”, simulated AI report | Safe demonstration only | Hide or maintain explicit demo-only route; do not collect real student data. |
| LMS/LearningManagement | `lms-demo-data`, demo batch/student/assessment data, temporary actions, changes not saved | Safe demonstration only / backend not implemented for several flows | Keep labelled; decide core entity model before backend integration. |
| TrainerDashboard | LMS demo batches, learners, sessions and work items | Safe demonstration only | Do not use workload metrics operationally until linked to authoritative schedules/tasks. |
| HRDashboard | Sample attendance/leave, fictional candidate/offboarding, document metadata only, demo appraisal/notices | Safe demonstration only | Keep away from real HR record handling; secure storage and authoritative APIs required. |
| FinanceWorkflowSections | “UI prototype”; local state for budgets/purchases/allowances; AppContext collections for bills/claims/GST | Frontend only / mixed | Restrict financial controls until persistence, audit and reconciliation are defined. |
| Sales CRM legacy modules | `src/data/mock/salesCRM.ts`, `InterestedClients` initialized from mock; sales active and locked handlers coexist | Mixed; individual views need trace | Classify each tab and control as mock vs API. Avoid duplicate college/contact records. |
| Meetings page | Imports `MOCK_EMPLOYEE_MEETINGS` while meeting APIs exist | Mock-backed page data unless runtime proves integration | Replace with authoritative API or label preview; verify mutations survive refresh. |
| Employee page supplementary panels | imports mock leave/assets/daily reports | Mixed display | Separate real employee profile from unrelated illustrative activity. |
| Employee learning panel | imports mock course progress and labels demo | Safe demonstration only | Avoid portraying progress as employee training compliance. |
| Task handover | navigation description says frontend preview; no direct page found | Placeholder | Hide from operational menu until supported workflow is approved. |
| Leave | route lockdown tests/docs and approval prerequisites | Intentionally phase-gated | Do not unlock; represent unavailable status clearly. |
| Meeting action-to-task | route-lockdown test says still locked pending approval | Intentionally phase-gated | Keep disabled/explicitly unavailable, no false success. |
| Sales API routes | route handlers and historical `_locked` originals; some active methods return locked response | Locked/partially implemented | Verify each method; distinguish readonly views from writes in UI. |
| Navigation-only destinations | registry includes many routes without exact page files | Placeholder/unknown; catch-all may handle | Hide until route owner confirms behavior. |

## Production exposure caveat

Static source confirms demo data is bundled in components and some flows are reachable through pages/components; it does not prove deployment visibility or build-time exclusion. Verify role gating and production routes before release. “Demo” labels reduce confusion but do not provide data isolation by themselves.
