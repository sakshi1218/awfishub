# Product and business logic audit

## Findings

| ID | Category | Observation and business impact | Recommendation | Evidence class |
|---|---|---|---|---|
| PROD-001 | Home | `/`, `/dashboard`, `/overview`, `/workspaces` and `/workspace` declared nav create uncertain landing semantics for employees and leaders. | SIMPLIFY: define one role-based landing route and explicit workspace drill-downs. | Confirmed source inspection |
| PROD-002 | Organization | Employee directory, overall employees, organization and hierarchy overlap in audience/data. Teams/Designations links have no direct pages. | MERGE/VERIFY BUSINESS REQUIREMENT: assign each a unique job and source of truth; remove dead links only after owner approval. | Confirmed source inspection; business decision required |
| PROD-003 | HR | HR dashboard contains sample attendance, leave, recruitment, employee document, appraisal, offboarding and notices, while authoritative employee/attendance/leave/doc surfaces exist elsewhere. | RESTRICT: clearly label nonpersistent demo; do not use for real HR records. Define owner before building real write paths. | Confirmed source inspection |
| PROD-004 | Finance | Finance workflow component explicitly says “UI prototype”; Accounts menu suggests operational budgets, purchases, expenses, GST and bills. | VERIFY BUSINESS REQUIREMENT: inventory real persistence before exposing as finance operations; preserve TDS boundary. | Confirmed source inspection |
| PROD-005 | CRM ownership | College partnership pipeline and counselor student-enquiry CRM are separate business domains but similar lead/follow-up language risks duplicate records and ambiguous ownership. | SPLIT with shared contact primitives only if business owners approve separate pipelines and privacy scopes. | Inferred, requires business decision |
| PROD-006 | Meetings/tasks | Action item to task conversion is explicitly locked pending approval; users may expect the action to become tracked work. | KEEP gate; document unavailable action and owner/approval prerequisite in UX. | Confirmed source inspection |
| PROD-007 | Leave | Leave approval stages exist in schema/docs but API remains locked until HR and Operations Head prerequisites. | KEEP phase gate; do not present as an active approval workflow until prerequisites and policy are approved. | Confirmed source inspection |
| PROD-008 | Learning | Leadership overview, course catalog, learner workspace, trainer dashboard and student operations are mixed across education routes; many paths are catch-all or missing direct pages. | SPLIT conceptually into education business management, academic delivery, and personal learning; verify each workflow before nav exposure. | Confirmed source inspection and recommendation |
| PROD-009 | Work entities | Tasks, project activities, daily reports and meeting action items all describe work at different levels; their ownership and synchronization rules are not fully documented. | INTEGRATE through explicit relations and lifecycle rules; retain separate entities when they serve different accountability needs. | Inferred, business decision required |
| PROD-010 | Documents | Employee/HR documents and technical documentation coexist; HR says filenames/metadata only and no secure storage. | VERIFY BUSINESS REQUIREMENT: define classification, access, retention and secure storage before real sensitive files are collected. | Confirmed source inspection |
| PROD-011 | Reports | `/reports`, `/my-reports`, technical reports and departmental/sales report links create duplicate destinations and unclear data scopes. | SIMPLIFY: one report catalogue with role-filtered reports, personal submissions separate from analytics. | Recommendation |
| PROD-012 | Navigation | Many declared entries have no direct route; catch-all pages may mask missing routes. | HIDE or implement only after route owner confirms purpose; do not silently treat catch-all as complete. | Confirmed source inspection |
| PROD-013 | Dashboard metrics | Dashboard cards in prototype areas derive from fixtures or demo data; they can look authoritative. | RESTRICT: visibly label source/date or exclude from operational decision dashboards. | Confirmed source inspection |
| PROD-014 | Follow-ups | Sales, TeleCaller and Counselor each declare follow-up work; these may represent distinct customer/student contact processes. | MERGE underlying activity primitives only if pipelines and access policy stay distinct. | Inferred, business decision required |
| PROD-015 | Accounts security | TDS uses a distinct authentication/session boundary inside Accounts. | KEEP separate security boundary; expose TDS only to explicit TDS access. | Confirmed source/docs |
| PROD-016 | Employee identity verification | Founder-only, non-self verification now has a dedicated authenticated API/UI and atomic audit event. Employee creation, account provisioning and link redemption remain separate stages. | KEEP identity verification separate from account linking and role assignment; test with a pilot employee before using operationally. | Confirmed implementation; live persistence not yet exercised |

## Implementation update: identity verification

Founder-only, non-self identity verification is now implemented as an auditable operation and surfaced in the employee profile UI. It requires an active non-demo employee and a reason; employee verification and audit logging are atomic. Account creation, account linking and role assignment remain independent stages. The QA script cannot yet execute because no direct owner connection meeting the required project/TLS checks was available; no fixture has been written. See `24_FOUNDER_IDENTITY_VERIFICATION_REPORT.md`.

## Decisions needed from business owners

1. Canonical landing route and role-specific dashboard objectives.
2. Ownership of employee profile, attendance, leave, HR documents, and approvals.
3. Whether counselor CRM is admissions/student acquisition and how it shares contacts with college sales.
4. Which learning roles are company employees versus external students and which data must be retained.
5. Finance module scope, accounting owner, approval policy, and whether current prototype is intentionally visible.
6. Whether task handover/action conversion is a required business capability and who may initiate it.
7. Which reports are official, their date range, source tables, and export audiences.
8. Department, team, designation and department-head semantics.

## Product validation caveat

“Remove” recommendations are intentionally avoided where incomplete functionality may be required. Most findings call for consolidation, restriction of prototype data, or business-owner confirmation before any removal or relocation.
