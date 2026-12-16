# AWfisHub Sales Workspace Implementation Plan

**State:** Architecture proposal for review. No runtime code or schema has been changed for Sales.  
**Scope:** SAL-001–SAL-010 in three implementation batches.  
**Prerequisites:** Preserve current uncommitted Counselor work; do not rebase, revert, stage, or combine it with Sales. No hosted writes, hosted migrations, credential changes, commits, or pushes are included.

## 1. Architecture decisions proposed for review

1. Keep `SalesLead` as the canonical commercial lead and opportunity record from intake through won/lost. Do not add a duplicate `SalesOpportunity` table. Make qualification and stage transitions explicit and auditable.
2. Introduce a canonical `SalesAccount` for multi-pillar commercial companies. Link each existing `College` to at most one account with a unique nullable foreign key. Backfill one account for each existing College and preserve all College IDs and relations. Existing free-text leads should be linked through a reviewed match queue; ambiguous names must not be auto-merged.
3. Introduce canonical account contacts associated with `SalesAccount`, with a unique optional link to the legacy `CollegeContact`. Maintain legacy college/contact references during compatibility period. SalesLead should reference an account and optional contact when known while preserving current name/phone/email snapshots for source history and unmatched intake.
4. Store the organizational pillar on the commercial account/opportunity using `EDUCATION`, `INNOVATION`, or `AI_IT_SOLUTIONS`. Permit multi-pillar accounts where appropriate, but make each opportunity's primary pillar required. A relational account-pillar join is preferable if accounts routinely sell across pillars; otherwise an array/JSON value is not suitable for relational filtering and authorization.
5. Use fixed-precision monetary values (`Decimal`, mapped to PostgreSQL `numeric`) and explicit ISO currency. Keep estimated, quoted, closed, invoiced, and collected amounts semantically separate. Never use float arithmetic for commercial money.
6. Add proposal/quotation version records and line items. A sent version is an immutable commercial snapshot; revised terms create a new version. A single accepted quote can be linked to a won opportunity.
7. Add normalized opportunity stage history, activity/meeting history extensions, and a versioned handover package. Keep shared audit infrastructure for actor/action evidence; domain history is needed for product-level timeline and current-state reconstruction.
8. Add commercial target records with unique `(employeeId, periodStart, periodEnd, metric)` or a period model that prevents duplicate target assignments. Preserve `SalesTarget` visit/FDP/agreement data until reporting comparison and an explicit deprecation decision.
9. Prefer explicit FKs and indexes over polymorphic unvalidated target IDs. Keep import/outbox event IDs unique for future Telecaller/Operations/Finance contracts.

## 2. Proposed database changes

These are design changes only. Validate relation names and migration state against the reviewed working tree before implementation. All DDL must be portable PostgreSQL accepted by local PostgreSQL and Supabase. Use normal UUID defaults/Prisma `uuid()` patterns, add constraints and indexes safely, avoid hardcoded local testing roles/IDs, and use data-driven role/permission codes only where a reviewed RBAC migration needs them.

| Model/change | Proposed purpose and important fields |
|---|---|
| `SalesAccount` (new) | Canonical commercial company/client: `id`, display/legal name, account type, status, website/domain, address/location, owner/creator, dedupe/search fields, timestamps. Unique normalized domain when present; avoid unsafe global unique name rule. `pillar` membership via join or explicit relation. |
| `College.salesAccountId` (new nullable unique FK) | One-to-one bridge from the legacy education institution to its canonical company account. Backfill account per College without changing College IDs or deleting legacy data. Restrict/cascade behavior should preserve sales history. |
| `SalesAccountPillar` (new, recommended) | `(salesAccountId, pillar)` unique membership for Education, Innovation, AI & IT Solutions; enables cross-pillar accounts without repeated companies. |
| `SalesContact` (new) | Canonical account contact with optional unique `collegeContactId` bridge, name, role, department, email, phone, primary/active flags, timestamps. Keep existing CollegeContact during transition. |
| `SalesLead` (extend) | Add required primary pillar; optional `salesAccountId`, `salesContactId`; structured qualification, expected close date, currency, estimate amount `Decimal`; integration/source reference link; close fields (`closedAt`, `closedDealValue`, accepted quote FK only after relation design); preserve old fields/stages while compatibility mapping is active. Add relevant compound indexes by owner/stage/date/account. |
| `SalesLeadStageHistory` (new) | Opportunity ID, from/to stage, actor, reason, timestamp, optional quote/handover reference. Append-only; transactionally records every transition, including reopen. |
| `SalesActivity` (new or safe extension of `SalesFollowup`) | Decide during implementation whether `SalesFollowup` can be extended without breaking existing callers. Capture activity type, outcome, actor, happenedAt, scheduledAt/nextActionAt, notes, meeting reference; no hard deletes. Existing follow-ups must be backfilled/queried compatibly. |
| `SalesMeeting` and participant/action relations (new or shared Meeting extension) | External client meeting schedule, attendees, status, reschedule/cancellation chain and action items. Do not confuse internal employee meetings with client meetings; reuse shared meeting primitives only if external participants can be modeled safely. |
| `SalesProposal` (new) | Opportunity/account relation, status, owner, current version, timestamps and review/send metadata. |
| `SalesProposalVersion` + `SalesQuoteLineItem` (new) | Version number unique per proposal; currency; subtotal/discount/tax/total numeric; validity; terms; version status; immutable sent/accepted snapshot. Line descriptions, quantity, unit price and tax/discount structure. |
| `SalesDeal` (optional, only if close data proves it is not safely modeled on SalesLead) | Do not introduce by default. If multiple wins/contract expansions can attach to one opportunity, represent distinct orders here with closed value/currency/close date and accepted quote. Otherwise keep one close record on SalesLead. |
| `SalesHandover` + `SalesHandoverVersion` (new) | Opportunity/deal, version, status, structured delivery scope and refs, checksum, submitted/accepted/revision-requested actors/times/reasons. Unique idempotency key and downstream reference. |
| `SalesCommercialTarget` (new) | Employee or team owner, period, metric, target amount/count, currency when monetary, created/updated actor; unique target key and nonnegative constraints. Keep legacy `SalesTarget` untouched until approved migration. |
| `SalesExternalReference` / `IntegrationOutbox` (new) | Unique `(sourceSystem, externalRecordId)` and event/idempotency key, payload hash, processing state/error/time. Limit stored personal data and define retention. Enables Telecaller imports and Operations/Finance dispatch. |

Do not duplicate `College`, `CollegeContact`, or existing `SalesLead` rows as part of backfill. Do not merge contacts solely on matching phone/email without a reviewable deterministic rule; shared phone addresses and recycled emails can be legitimate. Enforce case/normalization indexes using portable expressions or maintained normalized columns, after checking database support and existing collisions.

### Migration and compatibility requirements

- Add nullable bridges/columns and indexes first; deploy compatible code; backfill in bounded, idempotent steps; validate counts and unresolved matches; then tighten only fields that have complete safe backfills.
- Keep existing `College`, `SalesLead`, and `SalesFollowup` data readable throughout. Define explicit display mappings for old `CONVERTED` stage and legacy lead source/service values.
- Create a schema/migration reconciliation step against local PostgreSQL and hosted migration history before proposing a migration number. This planning task assumes no migration number beyond the checkpoint.
- SQL must not assume a local role, local employee ID, or test organization. Use catalog code joins for permission grants, and never generate test users as a migration side effect.
- For SQL portability, use PostgreSQL core types/constraints supported by Supabase. Avoid extensions not already guaranteed by project setup; use `numeric`, UUID, timestamptz, FK/index/check constraints. If `gen_random_uuid()` is used in raw SQL, verify availability under supported PostgreSQL versions; Prisma UUID default may remain client-side.
- Each migration needs a forward plan, verification queries, safe retry behavior, and a documented rollback/forward-fix decision. No hosted execution is part of the batches without later explicit authorization.

## 3. Permission and scope design

Reuse the authenticated actor and shared `gate`/scope helpers in `src/lib/ops`; do not infer privilege from frontend role strings or local demo personas. Existing catalog is `sales.view` and `sales.manage`, with Sales Employee `OWN`, Sales Director `ORG`, Founder organization-wide. Preserve compatibility and add granular permissions only via reviewed catalog changes.

| Action | Sales Employee | Sales Director | Founder |
|---|---|---|---|
| Read opportunity, activities, proposal, handover | Own current assignment | Organization-wide | Organization-wide |
| Create a lead directly | Allowed; assignee defaults to actor | Allowed, assign to self or eligible Sales employee | Allowed, organization-wide allocation |
| Change assignee | Self-assignment only | Eligible active Sales holders within Sales module | Organization-wide |
| Create/edit shared account master | Submit match/create request; no unrestricted shared edit | Organization-wide | Organization-wide |
| Write activity / manage draft proposal | Own opportunity | Organization-wide | Organization-wide |
| Approve exceptional pricing / close/reopen | No by default; actor may request | Organization-wide with reason and audit | Organization-wide with reason and audit |
| Set targets | No | Sales team/org targets | Oversight and organization-wide target authority |
| Analytics | Own assigned records | Sales-wide | Founder-wide across Sales and pillar filters |
| Handover | Prepare for own closed opportunity | Manage/review all Sales handovers | Organization-wide oversight |

Every list query applies scope in the database filter, every detail/mutation first resolves scoped access, and unauthorized out-of-scope detail responses avoid record existence disclosure. Ownership is the current assignment; reassignment immediately changes access. Shared account visibility must be limited to accounts referenced by a visible opportunity until a specific account-directory grant is designed. Founder should see organization-wide Sales data while remaining in a distinct Sales oversight surface; Counselor student admissions remain separate.

## 4. Three-batch delivery plan

### Batch 1 — SAL-001 to SAL-004: foundation, leads, clients, pipeline

1. Reconcile current Sales schema/routes/auth implementation and document exact compatibility map before schema edits.
2. Implement the Sales workspace layout and role/identity gate, dedicated sidebar and route skeleton, accessible empty/loading/error states, and direct links from the existing global application. Add Founder oversight entry.
3. Extend RBAC catalog as approved; keep permission decisions in shared server helpers. Preserve current Sales role grants and ensure no implicit Counselor access.
4. Add account/contact canonical model, College bridge, account matching/review and duplicate search; migrate data additively without replacing existing IDs.
5. Upgrade lead list/detail/create/edit/allocation to real API calls, including pillar selection, direct entry, search/filter/pagination, duplicate candidate warning, account/contact association and external reference idempotency foundation.
6. Define the stage transition graph, qualification fields, stage history, loss/reopen rules and target unit tests/domain validation. `SalesLead` stays the unified opportunity entity.
7. Replace the CRM/lead mock data path with API-backed components for the delivered routes; keep any not-yet-implemented legacy routes clearly unavailable to runtime mock data.

**Batch 1 completion evidence:** local schema and migration tests, API scope tests for OWN/ORG/Founder/denied access, duplicate and backfill reconciliation report, authenticated UI acceptance for direct lead creation, assignment, account linking and pipeline stage history. No hosted migration is implied.

### Batch 2 — SAL-005 to SAL-007: activities, quotes, close and handover

1. Add due/overdue activity queue, append-only interactions, client meeting scheduling, attendee/action-item history, reschedule/cancel records and activity timeline.
2. Add proposal/quotation drafts, line items, version sequencing, approval thresholds as explicit configuration, send/expiry state and immutable snapshots.
3. Add server-calculated totals using Decimal, explicit currency/tax/discount policy fields, and audit events. Do not imply tax/legal policy that has not been approved; make policy configurable or require explicit reviewed values.
4. Implement won/lost/reopen transitions, loss reasons, authorized closed value and accepted quote linkage. Distinguish estimated/quoted/closed values in every summary and label.
5. Create versioned Operations handover package, submission/acknowledgement/revision-request flow, idempotent outbox contract and minimum-data export. Operations workspace remains unimplemented.
6. Replace corresponding legacy follow-up/visit/agreement panels only when data-backed routes are available; retain education visit/agreement history and link to account/opportunity.

**Batch 2 completion evidence:** domain/API tests for immutable quote snapshots, authorization, stage/quote constraints, Decimal arithmetic, close/loss/reopen rules, handover retries and permissions; end-to-end UI walkthrough from activity to sent quote to close to handover-ready package.

### Batch 3 — SAL-008 to SAL-010: targets, analytics, Founder oversight, acceptance

1. Add commercial targets with unambiguous periods, owner scope, metric definitions, monetary currency, uniqueness and audit. Keep legacy visit/FDP/agreement target reporting available during reconciliation.
2. Build database-backed scoped analytics from stage/activity/quote/close sources. Separate pipeline estimate, quote totals, booked/closed value, invoiced revenue, and collected payments in labels, APIs, and exports.
3. Implement Founder organization-wide overview across Education, Innovation, AI & IT Solutions with filters by pillar, period, owner, source, stage and outcome. Add drill-through routes whose APIs still enforce Founder permission.
4. Add data reconciliation views for orphaned accounts/contacts, unresolved duplicate candidates, missing currency, legacy stages, and malformed historical amount semantics.
5. Complete SAL-010 functional acceptance and update this tracker with evidence, defects and explicit deferred items. Do not mark prior Counselor, HR, or Telecaller checkpoints complete as a side effect.

**Batch 3 completion evidence:** scoped metric correctness tests, Founder overview read authorization, legacy/new target reconciliation, all SAL criteria below checked with dated evidence, known defects linked to consolidated QA.

## 5. Future integration contracts

### Telecaller-qualified lead intake (future; Telecaller is deferred)

- Transport can be internal API/event; contract is versioned and authenticated service-to-service, with request signature/service identity and bounded payload validation.
- Required source identity: `sourceSystem`, `sourceRecordId`, `capturedAt`, `contractVersion`; unique idempotency key `(sourceSystem, sourceRecordId)`.
- Lead data: company name/domain, contact name and contact channels, source/campaign, pillar/service interest, qualification answers, consent/provenance, and optional location/team hint.
- Sales alone sets Sales assignment, account merge, pipeline stage, commercial value, proposal, and close. Telecaller may not overwrite an existing Sales record or set a closed/quoted value.
- Return accepted `salesLeadId`, processing status, and duplicate-review reference. Retry returns same result; uncertain duplicates remain reviewable. Record source attribution and consent scope.

### Operations handover (future workspace)

- Outbound versioned package references `salesLeadId`/deal ID, account/contact IDs, accepted quote version, snapshot checksum, agreed scope, deliverables/exclusions, schedule, dependencies, customer commitments and Sales owner.
- Stable `handoverId`, `packageVersion`, `eventId`, and `idempotencyKey` allow retry without duplicate Operations work item. Operation statuses: `SUBMITTED`, `ACCEPTED`, `CHANGES_REQUESTED`, `CANCELLED` with actor, timestamp and reason.
- Operations acknowledges or requests changes through a separate authenticated API/role grant. Sales retains commercial ownership and records amendments; Operations does not edit the accepted quote or close amount.

### Finance invoices and payments (future workspace)

- Sales sends accepted quote/order references, account/billing contact, currency, line/tax/discount snapshot, payment terms/schedule and PO reference through an outbox event.
- Finance owns invoices, invoice amendments/credit notes and payment allocations. Event responses carry external invoice/payment references, amounts, currencies, effective timestamps and reconciliation state.
- Analytics definitions: quoted amount = sent quote snapshot; closed deal value = authorized close; invoiced revenue = Finance invoice postings net of credit notes under Finance's definition; collected payments = Finance allocations actually received. They are never substituted for one another.
- Use stable event IDs, idempotent consumers, retry/reconciliation state and least-data access. Sales analytics consume only explicitly granted Finance aggregates; no Finance workspace or invoice/payment write model is included here.

## 6. SAL-010 functional acceptance criteria

- **SAL-001:** Signed-in verified Sales identities reach only their authorized workspace; unauthorized roles are denied by the server. Sidebar links and direct URLs agree with capability visibility. Founder can reach organization-wide Sales oversight.
- **SAL-002:** Sales staff create leads directly without Telecaller. Required data validation, duplicate candidate warning, source/pillar capture, safe assignment, reassignment history, notification and audit work. Employees see and mutate assigned leads only; managers allocate to eligible active Sales holders.
- **SAL-003:** One existing SalesLead represents the lead/opportunity through the complete validated lifecycle. Valid moves work; invalid moves fail; loss/reopen have reasons; stage history survives current-stage changes; won amount/currency are explicit.
- **SAL-004:** Existing College records remain intact and connect to one canonical account without duplicate company creation. General companies and contacts work across Education, Innovation and AI & IT Solutions. Ambiguous matches require a human decision.
- **SAL-005:** Activities and client meetings persist to PostgreSQL, are attributed to the authenticated actor, and show due/overdue work and complete reschedule/cancel/outcome history. Out-of-scope users cannot read the underlying opportunity history.
- **SAL-006:** Proposal/quotation versions, line items, totals, review, sent snapshots and expiry are persisted. Sent versions cannot be silently edited; revisions produce a new version. Quote value is labeled separately from closed value.
- **SAL-007:** Close-won requires accepted quote reference and authorized close data; close-lost requires a reason; reopen follows policy. Handover is versioned, idempotent, auditable, and tracks acknowledgement/change requests. No Operations workspace is exposed as implemented.
- **SAL-008:** Targets are unique at the defined owner/period/metric level, use consistent metric definitions, and show own/team scope correctly. Legacy targets can be reconciled without rewriting history.
- **SAL-009:** Analytics are database-backed, scope-correct and pillar-filterable. Founder sees organization-wide Sales trends. Quoted, closed, invoiced and collected measures remain distinct, currency-aware and traceable to records.
- **SAL-010:** Complete local end-to-end acceptance for direct creation through close/handover and Founder analytics; authorization checks for employee, director, Founder and unrelated identities; migration portability checks on local PostgreSQL and hosted-compatible SQL review; record defects and evidence. Hosted execution requires separate authorization.

## 7. Review gates before implementation

Architecture review should confirm: canonical account bridge and merge policy; whether account pillar membership is many-to-many; target ownership and commercial metrics; proposal approval/discount policy; close/reopen authority; single-deal versus multiple-order-per-opportunity semantics; preferred extension of `SalesFollowup` versus new `SalesActivity`; and which granular permission codes are needed. After review, implement only the approved plan and preserve current uncommitted Counselor files.
