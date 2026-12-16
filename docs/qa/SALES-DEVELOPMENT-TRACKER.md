# AWfisHub Sales Development Tracker

**Status:** SAL-001–SAL-010 implemented and accepted. Hosted migrations, local PostgreSQL integration, synthetic Sales employee onboarding, authentication, role assignment, dashboard access, and manual functional acceptance are complete.
**Scope:** SAL-001 through SAL-010.  
**Current checkpoint:** Operator-confirmed local state on `awfishub_trainer_batch3_validation_v2`: 47 successful migration checksums, zero unresolved migrations. Batch 1: 2 PostgreSQL integration assertions passed. Batch 2: 3 unit/authorization tests and 1 PostgreSQL integration test passed. Batch 3: 3 unit/authorization tests and 1 PostgreSQL integration test passed. No reported failures or skips; fixture cleanup passed, and Batch 2/3 safe resume passed. Hosted development project `dvhunjdjfvowkbtmmvsf`: 47 successful migrations, zero unresolved; migrations 45–47 successful. Operator confirms all three Sales employee onboarding procedures, authentication, role assignment, dashboard access and manual functional acceptance are complete. No new validation was run for closure.
**Checkpoint context:** Founder, Admin, Employee, HR, Trainer, Counselor and hosted migrations 1–44 are existing work. Counselor acceptance is deferred, two Counselor/HR QA defects remain recorded, and Telecaller is deferred. Sales work must preserve those changes.

## Existing reusable functionality

| Area | Current implementation | Reuse and limitation |
|---|---|---|
| Sales lead / opportunity base | Prisma `SalesLead` stores organization/client and contact snapshots, service interest, source, assignee, estimated value, stage, loss reason, next follow-up and notes. `SalesFollowup` stores append-only contact history. | Keep `SalesLead` as the single lead-to-opportunity record through the commercial pipeline. Do not create a parallel `SalesOpportunity` table. Extend it with account, pillar, currency and commercial value semantics. |
| Institution and company data | `College`, `CollegeContact`, `CollegeVisit`, and `CollegeAgreement` hold education institution details, contacts, visit history and signed agreement metadata. | Preserve existing college records and relationships. Add a canonical commercial account identity and link each college one-to-one so the same institution is not recreated as a second company. Existing general company records do not exist. |
| Lead APIs | `/api/sales/leads`, `/api/sales/leads/[id]`, `/api/sales/leads/[id]/followups` delegate to `src/lib/ops/sales.ts`. Direct creation is supported. List and detail reads are scoped; employee leads are assigned to self; organization-scoped managers can allocate among active Sales permission holders. Mutations are audited. | Reuse transaction, validation, notification, audit, and RBAC patterns. Current API covers basic lead CRUD and follow-up creation; it does not yet implement quotes, account management, targets, or a formal opportunity close/handover. |
| Account and visits APIs | `/api/sales/colleges`, `/api/sales/colleges/[id]`, contacts, and `/api/sales/visits` use Sales permission checks. College/contact changes require organization-scoped `sales.manage`; visits are attributed to the caller. | Reuse current College records for education accounts and visit history. Add broader account APIs without allowing scoped Sales staff to edit shared account identity records. |
| RBAC | Migration `20261205160100_rbac_catalog` defines `SALES_DIRECTOR`, `SALES_EMPLOYEE`, `sales.view`, and `sales.manage`. Director is `ORG`; employee is `OWN`; Founder receives organization-wide permissions. Auth context recognizes Sales roles. | Extend the catalog with resource/action-specific permissions only where needed. APIs remain the authority; sidebar visibility is presentation only. Do not grant Sales access to Counselor student inquiries or admissions. |
| Audit / employee identity | Sales services use the shared `ActorContext`, `gate`, transaction helpers, `audit`, `notify`, employee identity, and scope evaluation in `src/lib/ops`. | Continue using this infrastructure; actor identity and assignment must be server-derived/validated, never trusted from request bodies. |
| Legacy UI | `/sales`, `/sales/leads`, `/sales/visits`, `/sales/agreements`, `/sales/fdp`, `/sales/performance`, `/sales/team` render `SalesView` and related CRM components. | The UI currently initializes from `src/data/mock/salesCRM.ts` and `MOCK_EMPLOYEES`; it is not a functioning database-backed workspace. Reuse visual components selectively after removing mock-data coupling and applying identity/scope-aware queries. |
| Existing sales models | `SalesTarget` tracks visits, FDPs, agreements, and revenue using floating-point amounts, with no employee/department-period uniqueness. | Preserve as legacy performance inputs during transition. Add commercial quota records rather than silently redefining existing visit/FDP metrics; migrate financial values deliberately to fixed precision. |

### Explicitly out of scope for this work

- Counselor inquiry/admission records and academic student records remain separate from commercial Sales.
- Telecaller screens, role development, and operational delivery remain deferred.
- Hosted Sales migrations 45–47 are now deployed in development project `dvhunjdjfvowkbtmmvsf`; this activation preparation did not provision employee profiles, change credentials, commit, or push.

## Missing functionality / known limitations

1. No independent, authenticated Sales workspace layout, workspace-specific navigation, or complete database-backed screens. The global sidebar does not expose a dedicated Sales section.
2. Legacy Sales views use mock collections for dashboard, visits, follow-ups, clients, agreements, FDP, analytics, and team information. The UI is not yet the client for the existing secure lead APIs.
3. `SalesLead` supports only education-oriented service values and a simple eight-stage pipeline. It lacks the Education / Innovation / AI & IT Solutions pillar, account/contact foreign keys, qualification metadata, stage history, and a well-defined opportunity conversion policy.
4. There is no canonical multi-pillar company/account record. `College` is education-specific; client names and contacts are duplicated as free text on each lead. There is no dedupe/linking workflow.
5. No formal proposal or quotation versions, line items, approval states, validity/expiry rules, or immutable sent snapshot.
6. No deal closure record separating quoted amount, closed amount, invoiced revenue, and collected payment. There is no payment/invoice ledger in Sales and Finance integration is deferred.
7. No Operations handover package, acceptance state, change history, or idempotent downstream contract.
8. Existing follow-up history supports calls, email, in-person and online meetings but lacks meeting scheduling/invitees/attendance/action items associated with an account/opportunity, and lacks rescheduling/cancellation history.
9. Existing targets focus on visits/FDP/agreement counts and use `Float`; they lack commercial bookings/closed-value quota and uniqueness constraints.
10. `sales.view` and `sales.manage` alone cannot express detailed manage/assign/quote/close/handover/analytics boundaries. Existing Founder scope can provide oversight once every API is correctly permission-gated.
11. Existing pipeline semantics allow `CONVERTED` and `LOST`, but do not enforce a complete transition graph, closed-value capture, reopen policy, or handover prerequisite. Closed leads reject new follow-ups.
12. Do not infer that a migration is needed for existing components: only add schema changes after the plan review and schema reconciliation. Any new migrations must be additive/portable across local PostgreSQL and hosted Supabase, use no fixed local role IDs or local testing identities, and have reviewed backfill/rollback guidance.

## Proposed workspace sidebar and routes

Base route: `/sales`. Layout checks signed-in eligible identity and Sales workspace access. API authorization is independently enforced on every request.

| Sidebar item | Proposed route | Coverage |
|---|---|---|
| Overview | `/sales` | My work for Sales staff; organization-wide aggregate and filters for Founder/Sales Director. |
| Leads | `/sales/leads` | Direct lead creation, allocation inbox (authorized manager only), search, filters and assignment. |
| Pipeline | `/sales/pipeline` | Opportunity board/list, stage transition and opportunity detail. |
| Clients & Companies | `/sales/accounts` | Canonical account directory, contacts, education institution profile and account activity. |
| Follow-ups & Meetings | `/sales/activities` | Due/overdue actions and account/opportunity interaction history, scheduled meetings and action items. |
| Proposals & Quotations | `/sales/proposals` | Draft/version/review/send and quotation snapshots. |
| Deal Closure & Handover | `/sales/handover` | Closed deal details, handover package and Operations acknowledgement status. |
| Targets | `/sales/targets` | Monthly fixed-precision closed-value quotas by employee, pillar, and currency. |
| Analytics | `/sales/analytics` | Scoped estimates, sent quotations and closed values by currency; Founder and Sales Director oversight. |
| Acceptance Review | `/sales/acceptance` | Organization-wide legacy-data and readiness review for Founder and Sales Director. |

Legacy routes remain available behind the protected Sales workspace. Batch 3 adds live targets, analytics and acceptance review routes. API failures are shown as errors rather than as empty results.

## Proposed permission matrix and scopes

Scopes are evaluated by the shared RBAC engine and enforced server-side. `OWN` means a Sales employee can access currently assigned records; `ORG` means the Founder or Sales Director can access organization-wide Sales records. A lead with no assignee is visible only to `ORG` holders until allocated. Reassignment must remove former assignee access immediately.

| Capability | Sales Employee | Sales Director | Founder | Other roles |
|---|---|---|---|---|
| View/create direct lead | `sales.view` + `sales.manage` at `OWN`; created lead defaults to self | `ORG` | `ORG` | Denied unless explicitly granted |
| View/update/advance assigned lead | `OWN`, assigned to actor | `ORG` | `ORG` | Denied |
| Allocate/reassign lead | Self only | `ORG`, to active eligible Sales holder | `ORG` | Denied |
| View and record own activities | `OWN` | `ORG` | `ORG` | Denied |
| Shared account/college read | Sales-visible accounts only; opportunity linkage obeys record visibility | `ORG` | `ORG` | Denied |
| Create/edit canonical account and contacts | Proposal: no shared-master edits by default; can submit a duplicate/link request | `ORG` | `ORG` | Denied |
| Create/edit proposal; request approval; send quote | Assigned opportunity `OWN` | `ORG` | `ORG` | Denied |
| Approve exception / close deal / reopen | Not by default; close proposal may require Director review policy | `ORG` | `ORG` | Denied |
| View/manage targets | Own target and own attainment | Organization/team target management | Organization-wide oversight and target view | Denied |
| Analytics | Own-record aggregates | Sales-wide | Organization-wide | Denied |
| Prepare handover | Assigned closed opportunity `OWN` | `ORG` | `ORG` | Operations gains only handover-specific read/acknowledge access when that workspace is built; Finance gets no Sales access by implication |

Recommended future permission codes: `sales.view`, `sales.manage`, `sales.assign`, `sales.accounts.manage`, `sales.quotes.manage`, `sales.quotes.approve`, `sales.deals.close`, `sales.targets.manage`, `sales.analytics.view`, `sales.handover.manage`. Avoid granting organization-wide Sales access to generic Admin unless explicitly approved; Founder gets organization-wide oversight from existing Founder grant policy. Split codes can be introduced in a reviewed portable migration and mapped so existing Sales Director/Employee behavior remains deliberate.

## Sales pipeline lifecycle

1. **New lead** — created directly by Sales or, in future, imported through the Telecaller contract. Capture source, pillar, account/contact if known, need, owner and consent/communication context where applicable.
2. **Contacted** — first verified attempt logged as an immutable activity. Set the next action and date where one is needed.
3. **Qualified** — confirm fit, business need, decision process, expected close window, service/pillar and an indicative amount. Existing `INTERESTED` can be mapped to this display label while data is reconciled.
4. **Meeting scheduled** — meeting has a start time and participants; completion/outcome is logged separately. Cancellation/reschedule retains history.
5. **Proposal / quotation** — create a versioned proposal and quotation snapshot, with line items, currency, taxes/discounts as explicit fields, validity, and approval state. A sent quote's values are immutable; revisions create a new version.
6. **Negotiation** — track requested changes and next action. Quote total is not reported as booked/closed value.
7. **Closed won** — require authorized close action and explicit `closedDealValue`, `currency`, `closedAt`, and link to the accepted quote/version. Create one handover package. This amount is distinct from invoiced and collected figures.
8. **Closed lost** — require a reason code and note; retain prior activity and quote history. Reopen requires a reason and authorized manager action, preserving stage history.

Transitions are validated on the server; all stage, assignment, quote, close, loss, reopen, approval, and handover state changes write audit records atomically with their domain mutation. Existing `CONVERTED` should be handled as a compatibility value during migration, not treated as a separate new opportunity.

## Future system integration contracts

### Telecaller (deferred)

- Inbound payload: stable `sourceSystem`, `sourceRecordId`, captured timestamp, lead source/campaign, pillar/service interest, organization name and optional domain, contact name/phone/email, qualification answers, consent/provenance fields, and optional requested region/team.
- Sales owns deduplication, account matching, assignment, and acceptance/rejection. Telecaller cannot set Sales owner, stage, quote/closed value, approvals, or overwrite an existing account/contact.
- Idempotency key: unique `(sourceSystem, sourceRecordId)` on an external-reference/integration record. Store payload hash and import status; retries return the same Sales lead result.
- Link the imported event to existing SalesLead; do not create a parallel Telecaller lead record inside Sales. Duplicate candidates enter a review queue rather than silently merging people or companies.

### Operations (future workspace)

- On close-won, Sales creates a versioned handover package containing account/contact refs, accepted quote ref and snapshot, scope/deliverables, exclusions, milestones, delivery contacts, dependencies, commitments and source opportunity ID.
- Operations contract: `handoverId`, `sourceOpportunityId`, stable `packageVersion`, package checksum, submitted/accepted/needs-changes status, actor/timestamps, and reason/comment history. Submission is idempotent; Operations acknowledgement is a separate permissioned state transition.
- Operations receives only the data required to deliver the deal. It does not mutate Sales quote or closed values; agreed scope changes flow back as a Sales amendment/change request.

### Finance (future workspace)

- Sales sends accepted order/quote reference, account and billing contact references, currency, tax/discount breakdown, contract terms, payment schedule and delivery/PO metadata through an outbox/event contract.
- Finance owns invoice IDs/status, invoice amounts/dates, credit notes and payment transactions. Sales stores references and read-only aggregates only when authorized; never derives collected cash from quoted or closed amount.
- Keep distinct measures: `quotedAmount` from a versioned quotation; `closedDealValue` from authorized close; `invoicedRevenue` from Finance invoices (net of credit notes under Finance policy); `collectedPayments` from Finance payment allocations. Each measure has currency and event/effective time; cross-currency totals require an explicit reporting conversion policy.
- Use outbox delivery with event ID/idempotency key and reconciliation status so retries cannot create duplicate downstream orders or invoices.

## SAL tracker

| ID | Module | Status | Exit evidence |
|---|---|---|---|
| SAL-001 | Workspace foundation and RBAC | Implemented | `/sales` server gate, independent navigation, Founder oversight entry, Sales login routing, and shared employee personal module access. Existing `sales.view` / `sales.manage` roles/scopes reused. Delivered screens use API data. |
| SAL-002 | Lead management and allocation | Implemented | Direct lead intake; searchable/filterable/paginated API list; scoped retrieve/edit; duplicate candidates; self-assignment for employee; organization allocation/reassignment for Director/Founder; audit and notifications. Read-after-write retrieval is explicit in UI. |
| SAL-003 | Sales pipeline and opportunities | Implemented for Batch 1 | Existing stage meanings retained; guarded transition graph; immutable stage history, including unattributed legacy baseline; qualification fields; won/converted transition is reserved for Batch 2 quotation flow. |
| SAL-004 | Client and company management | Implemented | Canonical SalesAccount/Pillar/Contact, College and CollegeContact bridges, Education backfill, pillar membership, scoped account access, duplicate review status and no automatic account merges. |
| SAL-005 | Follow-ups and meeting history | Implemented; operator-validated in Batch 2 | Database-backed call/email/meeting history, due queues, reschedule/cancel/complete events, assignment scope. Batch 2 integration passed and cleanup was confirmed. |
| SAL-006 | Proposals and quotations | Implemented; operator-validated in Batch 2 | Versioned Decimal quotation, immutability, pricing authorization and lifecycle integration passed. |
| SAL-007 | Deal closure and operations handover | Implemented; operator-validated in Batch 2 | Accepted-quote prerequisite, authorized close/reopen, separate closed value and idempotent handover integration passed. |
| SAL-008 | Sales targets and performance | Locally validated | Monthly employee/pillar/currency closed-value quotas with Decimal attainment; legacy visit/FDP targets remain unchanged. No quarterly or annual target periods are implemented. |
| SAL-009 | Analytics and Founder oversight | Locally validated | Authenticated DB reports, employee assignment scope, Director/Founder organization oversight and separate currency measures. |
| SAL-010 | Functional acceptance | Locally validated across Batches 1–3 | Batch 1: 2 PG passed. Batch 2: 3 unit/authorization + 1 PG passed. Batch 3: 3 unit/authorization + 1 PG passed. All batches reported zero failures/skips and exact fixture cleanup; Batch 3 safe resume passed. |

## Batch 1 implementation record

- Implementation detail and changed-file index: [SALES-BATCH-1-IMPLEMENTATION.md](SALES-BATCH-1-IMPLEMENTATION.md).
- New migration source: `20261225100000_sales_batch1` (migration 45 in repository ordering). No previous migration source/checksum was edited.
- Hosted source baseline remains 44 successful migrations with the two approved historical rollback records. The separate local `awfishub_dev` database is not the isolated Sales validation database and is not the hosted checkpoint.
- Local-only rollback validation: `powershell.exe -NoProfile -File scripts/qa/validate-sales-batch1-local.ps1 -Mode DryRun`. It verified loopback identity, `awfishub_app` grants/RLS, then rolled back the transaction.
- Operator-confirmed Batch 1 evidence supersedes the earlier pending note above: Migration 45 is applied to the existing isolated database, with 2 passed / 0 failed / 0 skipped and verified runtime read-after-write, assignment isolation, stage history, Founder oversight and cleanup. Hosted baseline remains 44.
- Batch 2 operator-confirmed result: 46 successful local migrations, zero unresolved; 3 unit/authorization tests and 1 PostgreSQL integration passed; no failures/skips; exact fixture cleanup and safe resume passed.
- Batch 3 operator-confirmed result: Migration 47 applied; 47 successful local checksums, zero unresolved; 3 unit/authorization tests and 1 PostgreSQL integration passed; zero failures/skips; Decimal attainment, assignment isolation, Director/Founder oversight, exact fixture cleanup and safe resume passed.
- Migration 45 backfill uses an exact per-College temporary ID map (no name/domain association) and revokes application grants on stage history before granting SELECT/INSERT.
- Batch 3 implementation and hosted deployment details: [SALES-BATCH-3-IMPLEMENTATION.md](SALES-BATCH-3-IMPLEMENTATION.md).
- Batch 3 local validation already passed; do not repeat its integration tests. Focused hosted-runner checks: `powershell.exe -NoProfile -File scripts/qa/test-deploy-sales-migrations-45-47.ps1`.
- Pre-deployment hosted preflight confirmed the original 44-migration baseline, zero unresolved rows, both approved historical rollback checksums, runtime role contract, and Sales baseline snapshot queries. The guarded deployment runner reused Counselor/Trainer infrastructure; deployment is now complete as confirmed by the operator and the read-only history query. Monthly targets are implemented; quarterly and annual coverage is not.

## Sales authentication and dashboard activation

- Hosted deployment evidence: `public."_prisma_migrations"` reports 47 successful migrations, zero unresolved rows, and successful records for `20261225100000_sales_batch1`, `20261226100000_sales_batch2_commercial`, and `20261227100000_sales_batch3_targets_analytics`. Read-only query executed against development project `dvhunjdjfvowkbtmmvsf` on 2026-12-16.
- Added fixed, allowlisted provisioning profiles to the existing `qa:provision-employee` CLI: `sales1`, `sales2`, and `salesdirector`. Each resolves department code `SALES` and requires the department to be active. The CLI creates only ACTIVE, non-demo Employee rows with legacy base role `EMPLOYEE` and null verification/Auth-link fields; it does not create EmployeeRole grants or Auth identities. Profiles cannot be overridden and run IDs are stable.
- Provisioned synthetic employee profiles (operator-confirmed): Sales Demo 1 (`salesdemo@awfishub.test`, `DEMO-QA-SALESDEMO1-EMP01`), Sales Demo 2 (`salesdemo2@awfishub.test`, `DEMO-QA-SALESDEMO2-EMP01`), and Sales Director Demo (`salesdirector@awfishub.test`, `DEMO-QA-SALESDIRECTOR-EMP01`). Department `SALES` was resolved by code; Founder identity verification and account linking used the authorized onboarding flow.
- Focused unit/authorization run before closure: 62 passed, zero failed or skipped. The provisioning correction validation also passed 7 tests, zero failed/skipped, plus ESLint. These are automated unit/static checks; manual profile authentication and dashboard acceptance below are operator-confirmed, not automated browser evidence.
- `/sales` is the workspace entry. Sales roles map to Sales; Founder priority remains intact and the Founder sidebar exposes Sales Oversight at `/sales`. The dedicated Sales layout requires an eligible identity and `sales.view`. The Sales navigation includes shared employee personal modules. Employees have OWN access; Director and Founder have ORG access enforced by the APIs.
- Department/prerequisite recheck (read-only hosted SQL, project `dvhunjdjfvowkbtmmvsf`): `SALES` resolves to active department ID `0003bbd6-55ef-42ee-bd0b-ca47961f5883`, display name `Sales`, description `HR-FINAL integration-test department`. This existing department is appropriate for these synthetic Sales onboarding records; no department was added or renamed. All three proposed Employee IDs, fixture emails/names, and matching designation pairs were absent from `Employee`; all three emails were absent from `auth.users`. `Employee.employeeId` and `Employee.email` each have unique constraints. `designation` is an unconstrained text field (no designation-specific check/foreign-key constraint); profiles use `Sales Employee` and `Sales Director`. The provisioner now checks email conflicts case-insensitively and reports resolved department ID/code/name in dry-run output. Identity verification and account linking remain separate audited Founder/operator steps.
- Focused correction validation: provisioning option tests 7 passed, zero failed/skipped; ESLint passed for the provisioner, options module, and options test. No hosted provisioning or Sales integration tests were run.

### Provisioning and onboarding result

The operator confirms that all three profiles were provisioned, verified by the Founder, linked to their synthetic Auth accounts through the audited account-link flow, and assigned roles through authorized onboarding. Sales Demo 1 and 2 have `EMPLOYEE` + `SALES_EMPLOYEE`; Sales Director Demo has `EMPLOYEE` + `SALES_DIRECTOR`. Authentication, dashboard access, role scopes, Founder oversight, login routing, sidebar navigation, shared personal employee functionality, and functional Sales acceptance were manually accepted for each account. This is operator-confirmed manual acceptance, not automated browser evidence.

## Final acceptance

- Final status: accepted based on operator-confirmed manual functional acceptance of all three Sales accounts and previously recorded local automated and PostgreSQL validation.
- Detailed closure record: [SALES-FINAL-ACCEPTANCE.md](SALES-FINAL-ACCEPTANCE.md).
- Quarterly and annual target periods remain deferred; monthly targets are implemented.

## Deferred defects / checkpoint carry-forward

- Counselor CNS-010 manual acceptance remains deferred.
- HR onboarding API and Counselor runtime retrieval defects remain recorded for consolidated QA.
- Telecaller remains deferred.
- Sales SAL-010 and manual activation acceptance are complete as recorded above. Counselor CNS-010, the HR onboarding API defect, and Counselor runtime retrieval defect remain deferred for consolidated QA.

