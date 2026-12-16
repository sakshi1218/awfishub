# Counselor Batch 1 Implementation

## Scope and status

This change implements CNS-001 Counselor workspace foundation, CNS-002 prospective-student inquiry management, and CNS-003 inquiry pipeline behavior. Operator-confirmed local validation is complete against the dedicated validation database. The local migration history contains 43 successful migrations, including the Batch 1 inquiry migration and the forward corrective helper-ACL migration. Hosted deployment and browser acceptance have not been performed. No credentials, roles, cloud data, or previously applied migration sources were changed.

The existing `SalesLead` represents organization sales and the existing academic `Student` represents an enrolled learner. Prospective applicants use the separate `StudentInquiry` model.

## Workspace and routes

- `/counselor/workspace` — authorized overview and scoped metrics.
- `/counselor/workspace/inquiries` — inquiry create, list, search, status filter, pagination, and possible-duplicate confirmation.
- `/counselor/workspace/inquiries/[id]` — authorized detail/edit, Founder assignment when authorized, lifecycle transition, archive, and audit history.
- `/counselor/workspace/pipeline` — counts and searchable inquiry cards.
- Employee tasks, attendance, leave, work reports, notifications, and profile pages are reused rather than reimplementing their backend behavior.
- Counseling sessions, follow-ups, admissions, and Founder oversight are being implemented in Batch 2; course catalogue and reports remain later scope.

The Counselor shell is independent of the prototype application shell. A server layout uses the verified actor and rejects identities without an eligible Counselor role or Founder oversight. Each API separately uses server authorization; the UI shell is not an authorization boundary. The existing Founder department overview routes were not changed.

## APIs

| Route | Behavior |
|---|---|
| `GET/POST /api/counselor/inquiries` | Scoped list/search/filter/pagination; create; duplicate candidate warning and explicit acknowledgement |
| `GET/PATCH /api/counselor/inquiries/[id]` | Detail with history; updates to permitted inquiry fields |
| `POST /api/counselor/inquiries/[id]/transition` | Explicit lifecycle transition with required reasons |
| `POST /api/counselor/inquiries/[id]/archive` | Reasoned soft archive |
| `POST /api/counselor/inquiries/[id]/assignment` | Founder-only assignment to an active, verified Counselor |
| `GET /api/counselor/assignable-counselors` | Founder-only eligible assignee directory |
| `GET /api/counselor/pipeline` | Permission-scoped counts and a bounded searchable list |

## Database and authorization design

Migration `20261223100000_counselor_batch1_inquiries` follows the 41-migration baseline. It creates `StudentInquiry`, `CounselorInquiryAssignmentHistory`, `CounselorInquiryStatusHistory`, and `CounselorInquiryActivity`, with foreign keys, unique inquiry references, validation constraints, and query indexes. Triggers enforce actor context, normalized contact fields, explicit lifecycle changes, reasoned close/decline/reopen/archive, no direct Batch 1 transition to `ADMITTED`, and append-only history. RLS is enabled; public, Supabase Data API, and service-role access is revoked. The existing `awfishub_app` runtime receives only the table privileges and policies needed by the server API.

| Permission | Counselor | Founder |
|---|---:|---:|
| `counselor.inquiries.view` | OWN | ORG |
| `counselor.inquiries.create` | OWN | ORG |
| `counselor.inquiries.edit` | OWN | ORG |
| `counselor.inquiries.assign` | — | ORG |
| `counselor.inquiries.transition` | OWN | ORG |
| `counselor.inquiries.archive` | OWN | ORG |

The migration adds only role/permission catalogue rows. It does not provision Counselor employees or assign the role. Counselor gets limited employee self-service scopes for the pages reused in the shell. Founder remains the highest dashboard presentation priority. Admin, HR, Employee, and Trainer catalogues are not modified.

The proposed state graph is explicit: `NEW_INQUIRY → CONTACTED → COUNSELING_SCHEDULED → COUNSELED → INTERESTED → ADMISSION_PENDING`; allowed additional transitions to `NOT_INTERESTED` and `CLOSED` are limited by the domain matrix. `CLOSED` and `NOT_INTERESTED` can return to `NEW_INQUIRY` only for Founder with a reason. `ADMITTED` is terminal and cannot be set through Batch 1.

## Validation and limitations

- `counselor-inquiry-domain.test.ts` covers the status list/matrix, reason rules, Founder-only reopen, OWN/ORG access, and normalization — passed.
- `counselor-inquiries-api.test.ts` covers assigned-scope query construction, cross-Counselor detail denial, Founder-only assignment, anonymous rejection, duplicate confirmation, and refusal of direct `ADMITTED` — passed.
- `counselor-workspace.test.ts` covers isolated route matching, verified server gate, and implemented versus future navigation — passed.
- `dashboard-mapping.test.ts` covers Counselor mapping and existing role priorities — passed.
- `counselor-inquiry-migration.test.ts` covers migration/catalogue/RLS/audit invariants without contacting a database — passed.
- Operator-confirmed PostgreSQL integration: two restricted-runtime runs passed with zero failures and zero skipped tests. Both runs verified fixture retirement and cleanup.
- `npx prisma validate`, `npx tsc --noEmit`, focused ESLint, `npm run build`, and `git diff --check` — passed.
- `counselor-inquiries.pg.test.ts` is an opt-in, rollback-only local database suite. It verifies the exact local target, 43 successful migrations, the applied actor-helper correction, and uses automatically provisioned active verified synthetic fixtures through the guarded runner. The operator confirmed two passing runs covering real restricted-runtime actor-context access, cross-Counselor denial, Founder organization visibility and assignment, duplicate candidates, lifecycle writes/rejections, transactional audit records, and fixture cleanup.

Actual local PostgreSQL application, restricted-runtime behavior, and integration are verified for Batch 1 as described above. Hosted deployment and authenticated browser acceptance remain unverified and deferred. Prisma Client generation and static/build checks were completed for Batch 1; Batch 2 will add its own migration and validation evidence in the Batch 2 implementation document.

The completed local PostgreSQL execution used the guarded runner with automatic synthetic fixture provisioning and cleanup. The integration suite itself ran as `awfishub_t_app`; fixtures were retired by the owner utility after each run. Do not manually set database URLs or fixture UUIDs, and do not rerun Batch 1 validation as part of Batch 2 work.

## Changed files in this batch

```text
prisma/schema.prisma
prisma/migrations/20261223100000_counselor_batch1_inquiries/migration.sql
src/app/api/counselor/assignable-counselors/route.ts
src/app/api/counselor/inquiries/route.ts
src/app/api/counselor/inquiries/[id]/route.ts
src/app/api/counselor/inquiries/[id]/transition/route.ts
src/app/api/counselor/inquiries/[id]/assignment/route.ts
src/app/api/counselor/inquiries/[id]/archive/route.ts
src/app/api/counselor/pipeline/route.ts
src/app/counselor/workspace/layout.tsx
src/app/counselor/workspace/page.tsx
src/app/counselor/workspace/inquiries/page.tsx
src/app/counselor/workspace/inquiries/[id]/page.tsx
src/app/counselor/workspace/pipeline/page.tsx
src/app/counselor/workspace/tasks/page.tsx
src/app/counselor/workspace/attendance/page.tsx
src/app/counselor/workspace/leave/page.tsx
src/app/counselor/workspace/work-reports/page.tsx
src/app/counselor/workspace/notifications/page.tsx
src/app/counselor/workspace/my-profile/page.tsx
src/app/login/page.tsx
src/app/page.tsx
src/components/auth-shell/RouteShell.tsx
src/components/counselor/CounselorInquiryWorkspace.tsx
src/components/counselor/CounselorWorkspaceLayout.tsx
src/components/counselor/CounselorWorkspaceRedirect.tsx
src/lib/counselor-inquiries.ts
src/lib/counselor-inquiries-api.test.ts
src/lib/counselor-inquiries.pg.test.ts
src/lib/counselor-inquiry-domain.ts
src/lib/counselor-inquiry-domain.test.ts
src/lib/counselor-inquiry-migration.test.ts
src/lib/counselor-workspace.ts
src/lib/counselor-workspace.test.ts
src/lib/dashboard-mapping.ts
src/lib/dashboard-mapping.test.ts
docs/qa/COUNSELOR-DEVELOPMENT-TRACKER.md
docs/qa/COUNSELOR-BATCH-1-IMPLEMENTATION.md
```

No Batch 2 work has started. Proposed checkpoint message after validation and approval: `feat(counselor): add inquiry workspace and pipeline foundation`.
