# AWfisHub HR final acceptance

Prepared: 2026-12-13. This report records repository checks performed in this workspace. Cloud deployment state and authenticated browser behavior are not inferred from local source.

## Completed module inventory

- HR dashboard and action center: `src/app/hr/workspace/` and `src/components/hr/HRDashboard.tsx`.
- Employee directory, creation, profile and department changes: HR employee pages and `src/lib/employee-{directory,creation,detail,management}.ts`.
- Onboarding: HR onboarding pages and APIs.
- Attendance, correction review and monthly reports: HR attendance workspace and `src/lib/ops/attendance.ts`.
- Leave requests, staged approvals, balances, holidays and reports: HR leave workspace and `src/lib/ops/leave.ts`, `src/lib/hr-holidays.ts`.
- Employee lifecycle, workforce reporting and exports: HR reports and employee workflow modules.
- Employee document metadata and HR review: `src/lib/hr-documents.ts`; private storage adapter: `src/lib/supabase/document-storage.server.ts`.
- Administrator policy remains the approved six-permission catalogue; delegation is restricted by the existing EMPLOYEE fingerprint policy in migration 36.

## Functional acceptance checklist

Run in the approved development environment with real authorized synthetic accounts. Do not use impersonation or treat a frontend persona selector as authentication.

- [ ] HR dashboard loads, links to each workspace module, and handles loading, empty, unavailable and error responses.
- [ ] Directory search/filter and employee creation use authorized HR identity; employee IDs are unique and existing employees/roles remain intact.
- [ ] Employee profile shows correct department/reporting data; a department transfer is persisted with its audit record.
- [ ] Onboarding tracker reflects actual invitation/status; external email delivery is deferred.
- [ ] Attendance check-in/out persists; duplicate actions are refused; HR daily/monthly views distinguish ABSENT from no record.
- [ ] Employee correction submission and manager/HR review enforce scope, stage, comments, audit history and notifications.
- [ ] Leave request, manager → HR → Operations Head approvals, rejection, cancellation and reporting reflect persisted stages and actors.
- [ ] Leave balances show the existing rule-based calculation and limitations; no entitlement policy is inferred.
- [ ] Holiday create/update/delete is authorized, persisted, displayed and audited.
- [ ] Lifecycle actions and department transfers preserve valid reporting structure and produce audit history.
- [ ] Workforce reports and CSV exports match their filtered rows and date ranges.
- [ ] Navigation works between HR modules and loading, empty, unavailable and error states are visible and recoverable.
- [ ] HR document upload, preview/download, verification/rejection and failure cleanup work with synthetic documents after private Storage is configured.
- [ ] Employee self-service document viewing remains disabled.

## Actual validation results

| Check | Result | Evidence / limitation |
|---|---|---|
| TypeScript | **Passed** | `npx tsc --noEmit` exit 0. |
| Focused HR/RBAC tests | **Blocked by runner environment** | `node --import tsx --test ...` failed before loading test modules: the managed process denied Node's child-process spawn (`EPERM`). Serial mode had the same restriction. Individual tests have not been claimed as passed. |
| Prisma schema validation | **Blocked** | `npx prisma validate` attempted to fetch the Windows schema engine and network access was refused (`ECONNREFUSED 127.0.0.1:9`). |
| PostgreSQL RBAC integration | **Skipped / unavailable** | No verified local migration-test URLs were used; cloud database access was not attempted. |
| Authenticated browser acceptance | **Pending** | No authenticated browser session was available for this run. |
| Clean production build | **Skipped** | Active Node processes were present and `.next` is shared. No isolated Next build output configuration is established, so running `next build` could disturb the active development server. The previously reported clean build is historical, not rerun evidence. |

## Remaining demo-data work

The HR-FINAL-02 demo-data preparation is documented at [HR-FINAL-02-demo-data-runbook.md](HR-FINAL-02-demo-data-runbook.md). It has **not** been executed. Complete it only after confirming the development project identity and verified synthetic employee, manager, HR and Operations Head identities. Keep approvals genuine and follow the runbook's duplicate checks.

## Employee document Storage configuration

The application expects the bucket `employee-documents`, private access, a 10 MiB application limit, and MIME types `application/pdf`, `image/jpeg`, `image/png`, and `text/plain`. The application creates 60-second signed URLs. The privileged key is read only by the server adapter and must never use a `NEXT_PUBLIC_` name.

Manual Supabase dashboard procedure for the approved **development** project:

1. In Supabase Dashboard, select the confirmed development project and open **Storage → Buckets**.
2. Create a bucket named `employee-documents` and set it to **Private**. Do not add public read access or permissive client policies. Do not change database RLS or grants for this setup.
3. In the project API/key settings, obtain an appropriately privileged server key using the organization's approved secret-handling process. Do not paste it into chat, source control, client configuration or logs.
4. Set server runtime environment variables `NEXT_PUBLIC_SUPABASE_URL` (project URL; public identifier) and `SUPABASE_STORAGE_SECRET_KEY` (privileged secret; server only). Configure them in the hosting environment's encrypted server-side settings and local development secret store as needed. Restart the server after configuration.
5. Confirm the secret is absent from every `NEXT_PUBLIC_*` variable and browser bundle. Upload only synthetic PDF/JPEG/PNG/plain-text test files no larger than 10 MiB.
6. Verify HR-authorized upload, short-lived signed preview/download, denial for out-of-scope identities, review/rejection reason requirements, audit records, and cleanup after storage/database failures. Keep employee self-service viewing disabled.

This procedure is preparation only. No bucket, key, cloud setting or employee record was modified during this run.

## Outstanding blockers and limitations

- Final runtime acceptance awaits authenticated development accounts and an approved environment identity.
- Storage acceptance awaits authorized dashboard configuration and a server-side key.
- The current run could not execute the Node test runner or download Prisma's platform engine in this sandbox.
- HR-FINAL-02 demo records remain uncreated by design.
- Leave balances and holiday interactions follow only the rules implemented in the repository; no additional entitlement or payroll policy is assumed.

## Deferred production features

- Real email onboarding delivery.
- Employee self-service viewing of HR documents.
- Production rollout of any development-only synthetic acceptance data.

## Database migration status

The request states migrations 1–36 are deployed to the development Supabase project. This run did not connect to that project, so the statement is recorded as supplied status and is **not independently verified here**. Local migrations through 36 are present in the working tree; no migration was added or changed for this acceptance task.

## Final Git review checklist

- [ ] Review the complete staged and unstaged diff, including pre-existing user changes.
- [ ] Confirm no generated files, temporary artifacts, secrets, tokens or real employee data are staged.
- [ ] Confirm only intended files are staged; retain unrelated uncommitted work.
- [ ] Re-run checks in an environment with Node child-process permission, Prisma engines available and an isolated build directory.
- [ ] Obtain manual HR and document Storage acceptance evidence before release.

Suggested commands (not executed):

```powershell
git status --short
git diff --check
git diff --stat
git add docs/qa/HR-FINAL-ACCEPTANCE.md docs/qa/HR-FINAL-02-demo-data-runbook.md
git diff --cached --check
git commit -m "docs: prepare final HR acceptance"
```
