# Database access diagnostics and Prisma P2010 root cause

## Verified target

Read-only checks verified `.env.supabase-dev.local` resolves to the expected ACTIVE_HEALTHY development project `dvhunjdjfvowkbtmmvsf` (ap-southeast-1; PostgreSQL 17.12) and the `DeploymentEnvironment` marker agrees. Prisma uses `awfishub_runtime`. Secrets were not printed. No writes were executed.

## P2010 diagnosis

The initial multi-model Prisma count ran inside one transaction. Its first query against `RoleAdministrationLog` failed with Prisma P2010 wrapping PostgreSQL 42501 (`permission denied`). PostgreSQL then marked the transaction aborted; later queries in that same transaction surfaced errors even for tables the runtime role can read. Those later messages were cascading failures, not evidence that each table was inaccessible.

Independent autocommit checks established:

- SELECT is denied on `RoleAdministrationLog` and `_prisma_migrations` to `awfishub_runtime`.
- The catalog confirms these tables have no runtime RLS policies; their owner-only status is consistent with immutable audit and migration metadata.
- Independent reads succeeded for RolePermission (224 rows) and SalesFollowup, SalesLead, SalesTarget, Task, TaskAttachment, TaskComment, TdsAccess, TdsAssignmentHistory, TdsCredential, TdsFiling, TdsSession and TdsStatusHistory (all zero rows at inspection).
- All public application tables have RLS enabled. No grants or policies were altered.

This access result is intentional least privilege, not a reason to grant runtime access. Use an approved owner/read-only diagnostic channel when migration metadata or immutable owner-only audit rows must be inspected.

## Migration records

Prisma `_prisma_migrations` has 28 rows: 26 applied/finished, 2 rolled back, and 0 unfinished. The Supabase platform migration-list tool returned no platform migrations; it reports a separate migration system and does not contradict Prisma's table.

## Operational guidance

When diagnosing multiple model queries, run each independently or use a read-only transaction with savepoints and rollback-on-error. Report a table as inaccessible only after an isolated check. Do not solve this diagnostic issue by widening application-role privileges.
