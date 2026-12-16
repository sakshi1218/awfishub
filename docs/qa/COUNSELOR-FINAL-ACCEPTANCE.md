# Counselor Final Acceptance — CNS-010

## Decision

**Local validation complete; hosted preflight, separately authorized deployment and manual desktop acceptance remain outstanding.** The operator confirms the focused analytics PostgreSQL integration passed with one test, zero failures and zero skips, along with all 44 local migration checksums, schema, RLS, restricted-runtime checks and synthetic fixture cleanup. No hosted writes, role assignments, credential changes, commits or pushes were made in this checkpoint.

## Confirmed automated evidence

| Check | Result | Evidence |
| --- | --- | --- |
| CNS-009 focused analytics/authorization unit tests | 19/19 PASS, prior checkpoint | Confirmed in the user's CNS-010 request; not repeated here. |
| CNS-009 TypeScript, ESLint and diff checks | PASS, prior checkpoint | Confirmed in the user's CNS-010 request; not repeated here. |
| Focused local runner contract test | PASS | `scripts/qa/test-validate-counselor-batch1-local.ps1`; new analytics-only runner requirements included. |
| Windows PowerShell parse | PASS | Counselor local runner, its static test harness and hosted 42–44 deployment runner. |
| Hosted source-only migration validation | PASS | Three pinned migration checksums verified; no cloud connection opened. |
| Production build | PASS | One `npm run build`; TypeScript check and 140 static pages completed, Counselor analytics route emitted. |
| Counselor analytics PostgreSQL scenario | PASS | Operator-confirmed AnalyticsIntegrationOnly result: 1 test, 0 failures, 0 skips; all 44 local checksums, schema, RLS, restricted-runtime checks and fixture cleanup verified. |
| Hosted migration source checksums | PASS | Source-only run verified pinned SHA-256 checksums for migrations 42–44; no cloud connection opened. |
| Hosted target preflight/deploy | PASS | Supabase development project `dvhunjdjfvowkbtmmvsf`: 44 successful migrations, zero unresolved, and exactly two approved historical rollbacks. Final schema, grants, RLS, execution restrictions and workspace permission fingerprints verified. |
| Manual desktop acceptance | PENDING | Use the exact paths and scenarios below. |

The operator confirms the local runner verified all 44 migrations and the Counselor schema/security/runtime contract before the passing analytics scenario. This completes local Counselor validation.

## Focused local PostgreSQL command

Run this from an authorized local PowerShell console. It prompts for the existing `awfishub_dev` and `awfishub_t_app` credentials using secure input. It does not apply migrations and rolls back the synthetic analytics scenario.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\qa\validate-counselor-batch1-local.ps1 -AnalyticsIntegrationOnly
```

Require: exactly 44 successful source checksums and no unresolved migrations; verified Counselor Batch 2 schema and restricted-runtime contract; passing metric counts for own, other-Counselor and Founder scopes; filter and CSV assertions; successful fixture cleanup/transaction rollback.

## Hosted development deployment commands

The consolidated deployment runner is pinned to Supabase development project `dvhunjdjfvowkbtmmvsf`. The source-only run passed and matched all three pinned migration SHA-256 values. The hosted deployment contract expects exactly 41 successful hosted migrations and no Counselor tables before deployment; migrations 42, 43 and 44 are pending. The read-only preflight is prepared but has not been run. Deployment requires separate authorization, typed project confirmation and confirmation of a verified restore point.

```powershell
# Read-only check of the expected pre-deployment baseline; requests the migration credential
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\qa\deploy-counselor-migrations-42-44.ps1 -PreflightOnly

# Deploy migrations 42, 43 and 44 after separate authorization
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\qa\deploy-counselor-migrations-42-44.ps1 -Deploy

# Read-only verification after deployment
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\qa\deploy-counselor-migrations-42-44.ps1 -VerifyOnly
```

The deployment mode requires the exact project-scoped migration identity, separate backup-only identity, TLS-required transport, a restricted local backup directory, validated custom-format archive, transactional combined dry run, pre/post checksum verification and post-deployment schema, RLS, helper ACL and permission checks. It makes no employee role assignment. Do not use this runner for another project.

Deployment is complete. Next, use the normal onboarding workflow for `counselordemo@awfishub.test` and `counselordemo2@awfishub.test`: HR creates each synthetic ACTIVE employee in Education; an existing verified Founder verifies each identity with a reason; an authorized account-link manager issues the one-time token; create each fictional Auth user in the target Supabase project; redeem the token through `/link`; assign EMPLOYEE and COUNSELOR through the audited RBAC workflow. Do not use database writes to set verification, Auth linkage or roles. The accounts are not yet created; manual desktop acceptance remains pending.

### Separate unresolved QA defect: HR employee onboarding API

- Reported in `/hr/workspace/employees/new` while signed in as `DEMO-HR-001`: department options show only Unassigned and `POST /api/employees` returns “Employee records are temporarily unavailable.”
- Root cause remains unconfirmed; the GET form-options path, POST Prisma error, HR effective scope, active Education department and EmployeeNumber sequence permissions require a separate authenticated investigation. Do not infer or expand HR scope without evidence and approval.
- This defect does not block the authorized development-only QA fixture script, which uses its existing owner/project guard and creates only unverified, unlinked Employee profiles. Do not use it to bypass Founder verification, Auth linking or audited role assignment.

## Manual desktop acceptance checklist

Use existing authorized, verified identities only. Do not create or assign roles as part of acceptance. Use a desktop browser at the team's normal local development URL and check persistence after refresh where relevant.

### Counselor — inquiry scope

- [ ] Sign in as existing Counselor A. Open **Counselor Workspace → Dashboard** (`/counselor/workspace`). Confirm dashboard metrics load from the database.
- [ ] On `/counselor/workspace`, set From/To, Course and Status filters. Confirm the metrics and recent activity update to those filters; refresh the page and confirm the filtered request still returns authorized data.
- [ ] Open **Counselor Workspace → My Inquiries** (`/counselor/workspace/inquiries`). Create a synthetic inquiry, search/filter it, open its detail, and verify the write after refresh.
- [ ] Open **Counselor Workspace → Counseling Sessions** (`/counselor/workspace/sessions`), **Follow-ups** (`/counselor/workspace/follow-ups`) and **Admissions** (`/counselor/workspace/admissions`). Confirm the assigned inquiry's operational records appear in their respective workspaces.
- [ ] Open **Counselor Workspace → Performance → Reports & Analytics** (`/counselor/workspace/reports`). Confirm inquiry, session, follow-up, admission and conversion metrics, recent activity and all four filters. Export CSV; confirm it opens with columns and rows matching the selected scope and filters.
- [ ] While signed in as Counselor A, verify an inquiry assigned to Counselor B is not visible in dashboard counts/activity, reports, or CSV. Verify an unassigned inquiry is also hidden from Counselor A.
- [ ] Sign in as existing Counselor B and confirm the B-assigned inquiry is visible to B and remains hidden to A.
- [ ] Confirm **Personal Workspace → Work Reports** (`/counselor/workspace/work-reports`) remains the separate daily Employee self-service report screen, not Counselor analytics.

### Founder — organization scope and authorization

- [ ] Sign in as an existing verified Founder. Open **Education → Counselor Oversight** (`/education/counselor-oversight`). Confirm organization-wide inquiry, session, follow-up, admission and Counselor assignment data.
- [ ] Open `/counselor/workspace` and `/counselor/workspace/reports`. Confirm Founder analytics includes assigned-to-A, assigned-to-B and unassigned records and that organization-wide metrics match the database fixtures.
- [ ] Apply date, course and status filters and export CSV. Confirm Founder results remain organization-wide and CSV contents match the filtered report.
- [ ] Confirm Counselor identities cannot open Founder oversight controls or access other Counselors' records by changing a URL or query parameter.
- [ ] Confirm no employee role assignment or existing role membership changed during testing.

### Closeout

- [ ] Retire only manual synthetic records created for this acceptance using approved application cleanup; verify no test record was merged with real records.
- [ ] Record the operator, date, environment and per-scenario PASS/FAIL. Do not attach passwords, cookies, contact details or tokens.
- [ ] Once local PostgreSQL, hosted deployment authorization and manual acceptance are separately complete, update this decision with the evidence and target migration history.
