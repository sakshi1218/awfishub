# Trainer Batch 2C deployment readiness

## Scope and current state

This batch adds one forward-only migration after the three academic migrations:
`20261221130000_academic_session_integrity`. It installs a database guard for session
date bounds and same-batch overlap. Each insert or schedule-relevant update locks its batch
row before checking existing sessions. Cancelled sessions are excluded, touching time
boundaries are allowed, and separate batches are independent. API checks provide useful
conflict messages; the database guard remains the concurrency boundary. Existing edits of
sessions remain Founder-only.

Read-only Supabase catalogue checks found permissive default table ACLs for `anon`,
`authenticated`, and `service_role` when objects are created by `postgres` or
`supabase_admin`. The new migration therefore explicitly revokes `service_role` access on
all nine academic tables in addition to the prior `PUBLIC`, `anon`, and `authenticated`
revokes. Runtime access stays through `awfishub_app` under RLS.

Trainer academic access remains the existing six `ASSIGNED_BATCHES` permissions. No
permission, role, migration history entry, employee role, or cloud record was changed by
this readiness work.

## Local migration and test status

The existing `awfishub_migration_check` database was preserved at 39 records; its three prior
academic records were manually registered during earlier work, so they are not treated as
Prisma deployment evidence. A separate fresh local database,
`localhost:5432/awfishub_trainer_final_validation`, was created under the existing
non-superuser migration owner `awfishub_dev`. No existing database or role was altered, and
no privileges were granted. The complete 40-migration history was applied there through
`prisma migrate deploy`; all source checksums match and there are no unresolved records.

The migration assertion script passed. The owner-side PostgreSQL suite passed with synthetic
Founder, two Trainers, two batches, and six students. It checked persisted RBAC scope,
cross-batch service denial, session creation, duplicate/overlap and date-bound failures,
adjacent and cross-batch scheduling, concurrent scheduling, assignment/role revocation,
attendance uniqueness and batch binding, correction scope, audit rollback, indexes,
constraints, RLS flags, and effective ACLs. These fixtures remain only in the new disposable
database. The test uses an owner-loaded ActorContext, not an authenticated HTTP session.

The local `awfishub_t_app` role is non-superuser, non-BYPASSRLS, and inherits `awfishub_app`.
However, no test-app connection URL/password is configured, and the local cluster has no
`anon`, `authenticated`, or `service_role` simulation. RLS enablement and role/table ACLs
were checked in PostgreSQL catalogs, but an actual runtime-login RLS query was not run.
Hosted Supabase RLS/ACL postchecks remain pending migration deployment.

The cloud project `dvhunjdjfvowkbtmmvsf` is healthy, marked development, and remains at
36 successful Prisma migrations. The three prior academic migrations and the new integrity
migration are pending. Its current ADMIN six-permission baseline and Employee delegation
fingerprint match the preflight snapshot. `awfishub_runtime` inherits `awfishub_app` with
`INHERIT` and without `SET ROLE`. Academic tables do not yet exist there, so their RLS and
grants cannot be checked post-migration. No cloud write or deployment was performed.

One existing Supabase project warning remains: leaked-password protection is disabled.
This is unrelated to academic migration readiness.

## Deployment procedure

Run `scripts/qa/deploy-trainer-academic.ps1` from the repository root without `-Deploy` for
source-only validation. Its `-Deploy` path is guarded to the development project above. It
requires a project-specific typed confirmation, prompts for separate migration and backup
credentials, verifies the exact 36-migration baseline and checksums, checks ADMIN and
Employee policy fingerprints and runtime role inheritance, makes and validates a complete
public-schema archive, and requires an explicit restore-point confirmation before invoking
Prisma. Post-checks verify all 40 migrations, Trainer's exact six permissions, unchanged
ADMIN and Employee policy, academic RLS/runtime access, and the session integrity trigger.
This procedure has not been run against Supabase.

## Trainer browser account

The requested cloud account was not created or changed. After deployment and explicit
authorization, create the employee through the existing Founder/HR employee flow with Name
`Trainer Demo`, email `trainerdemo@awfishub.test`, department `Training & Education`,
designation `Trainer`, active status, and non-demo status. A Founder verifies identity via
`POST /api/rbac/employees/{id}/verify-identity` with a reason. Use the approved Auth account
creation/linking flow, then the Founder link-token workflow (`POST
/api/admin/employees/{id}/link-token`) and redemption at `/api/auth/link` by the verified
Auth user. Enter the password only in the authorized masked Auth UI/password manager; never
put it in a shell command, URL, script, or log. Finally, assign both `EMPLOYEE` and
`TRAINER` through `POST /api/rbac/employees/{id}/roles`, each with a reason, and verify the
effective roles through normal login and `/api/me`. Do not modify the QA Pilot Employee.

After deployment, select or create a dedicated synthetic employee using the approved
identity-linking flow, then assign `TRAINER` through the authenticated Founder RBAC flow
with a recorded reason. Preserve its existing `EMPLOYEE` membership only if the account
also needs personal employee operations; do not bypass route guards or manufacture an
Auth session. Verify its linked identity and effective roles through the normal login and
`/api/me`, then verify `/trainer/workspace` in an authenticated browser.

## Remaining backend gaps

Course progress, assessment definitions/results, and training reports do not yet have
academic tables or APIs; those pages remain explicitly unavailable. A non-owner test-app
credential is still required for direct runtime RLS/integration queries. Cloud migration
execution and authenticated browser verification remain separate actions.
