# SQLite to Supabase PostgreSQL Migration Sequence

**Planning only.** No database connection, SQL, migration, seed, or data write was performed. The current local schema and repository are not assumed to be the company's source of truth.

## 1. Preconditions and decision gates

1. Obtain company approval and read-only Supabase access. Identify project/environment, PostgreSQL version, schema, extensions, grants, existing rows, Auth settings, Storage buckets, RLS policies, and migration history.
2. Determine whether company PostgreSQL already contains AWfisHub tables/data. If so, reconcile that schema and its owners before designing any new baseline. Do not overwrite or align blindly.
3. Determine whether `prisma/dev.db` has approved data to preserve. The local schema says SQLite; one checked-in migration explicitly states it has not been applied, although local TDS tables exist and migration provenance is unresolved.
4. Approve identity mapping, role/department rules, retention/deletion, money/time/date policy, LMS/finance scope, private storage, and RLS/direct-client access boundaries.
5. Assign an accountable data owner, migration operator, maintenance window, recovery authority, and success criteria. No production migration should proceed without a tested backup restore.

## 2. Inventory and preservation (read-only first)

- Freeze schema-changing work and record the exact Git commit, Prisma version, package lock, SQLite file identity/size, schema, migration files, and seed behavior. Do not print or copy secrets.
- Take an owner-approved, immutable backup of each approved source database using a safe backup procedure; verify its integrity and restoration on an isolated environment. Never use the destructive demo seed against source or target.
- Enumerate row counts and data-quality issues only through authorized, privacy-safe scripts after source approval; avoid exporting personal or sensitive rows to reports. Classify data, especially employee identity, student data, PAN/TAN, finance, attachments, and audit history.
- Decide which datasets are authoritative and in scope, what mock/localStorage data should be discarded or separately reconciled, and how conflict resolution is approved. Never treat mock constants as production records.

## 3. Target design and migration artifact preparation

- Review [POSTGRESQL_SCHEMA_PROPOSAL.md](./POSTGRESQL_SCHEMA_PROPOSAL.md) and [ENTITY_RELATIONSHIP_DIAGRAM.md](./ENTITY_RELATIONSHIP_DIAGRAM.md) with company owners; adjust based on actual Supabase schema/policies and approved requirements.
- Establish a PostgreSQL baseline using reviewed Prisma migrations only after the actual target has been inspected. The current SQLite SQL migration is not PostgreSQL-compatible input; do not apply it to Supabase.
- Separate schema migration from data transformation and from application deployment. Rehearse all scripts on disposable PostgreSQL using sanitized representative fixtures.
- Assign stable UUIDs and retain a source-key-to-target-key mapping. If converting text IDs to UUID, validate every FK, external identifier, URL, and application reference before switching.

## 4. Dependency-ordered schema/data migration

Recommended order, with an explicit checkpoint and row-count/key reconciliation after each group:

1. **Reference/organization:** Departments, Designations, Employees (excluding password), reporting hierarchy/history. Resolve duplicate/case-normalized email and employee numbers before uniqueness constraints.
2. **Identity and authorization:** Supabase Auth user mapping (`auth_user_id`), roles, permissions, role assignments, department memberships/grants, and invitations. Create identity mappings only from approved verified accounts; do not import passwords or TDS credential hashes as Supabase credentials.
3. **Work references:** Projects/membership (if approved), Tasks/assignees/comments/attachments, Meetings/participants/action items, DailyReports, Attendance, Leave, Notifications. Preserve task IDs and report uniqueness; resolve legacy JSON and date strings.
4. **Sales references:** Colleges/contacts, leads/follow-ups, visits, FDP sessions, agreements, targets. Migrate sales records before TDS records that reference colleges; use exact decimals and validate target-scope duplicates.
5. **TDS:** TDS filings, correction chains, status history, assignment history, and approved access equivalents. Preserve sensitive values under restricted import path; validate revision/period unique keys and history actors. Decide explicitly whether `TdsCredential`/`TdsSession` are retired; invalidate legacy sessions and do not transfer plaintext secrets/tokens.
6. **LMS:** Approved programmes, specializations, courses, batches, faculty assignments, students, enrollments, sessions, attendance, assessments/results, progress. Define student identifier and privacy mapping before loading.
7. **Finance:** Approved chart of accounts, vendors, transactions/lines, claims, bills, payments, tax records. Confirm balancing rules and currency precision with company finance owner before conversion.
8. **Media/events/assets/documents:** Approved content, campaigns, episodes, events, asset custody, document metadata and version records. Upload file bytes to private Storage through a controlled process; validate object hashes/counts and keep buckets private.
9. **Audit and notifications:** Preserve history/audit chronology, actor references or approved snapshots, and notification ownership. Do not synthesize missing audit events.

The order may change if the real company schema has dependencies not present in the local repository.

## 5. Data conversion requirements

| SQLite pattern | Conversion and validation |
|---|---|
| `String` UUID-style IDs | Validate UUID syntax. Preserve IDs if compatible; otherwise create a deterministic mapping and apply it to every FK and external reference. Do not change business identifiers silently. |
| `DateTime` | Distinguish calendar dates from instants. Convert date-only fields to PostgreSQL `date`; convert instants to `timestamptz` with documented source timezone. Resolve ambiguous/local timestamps before conversion. |
| String dates (`Attendance.date`, `DailyReport.reportDate`) | Parse strict `YYYY-MM-DD`; reject/report malformed values; validate uniqueness after normalization; retain rejected rows in a controlled exception report, not silently coerce. |
| `Float` money (`tdsAmount`, sales target/revenue, estimated value) | Convert via decimal-safe text representation and approved currency/scale; compare totals and per-row values. Do not route through binary floating-point rounding. |
| Float durations/hours/count-like values | Choose numeric/integer type according to meaning; validate permitted ranges and fractions. |
| JSON serialized in `String` | Parse and validate each row. Migrate relationships such as report tasks into join tables; otherwise use validated JSONB. Preserve malformed source payload for review in a secure quarantine, not discard it. |
| Plain strings for statuses/roles/types | Map known values using a reviewed mapping table; enumerate unknowns and obtain owner decisions before applying constraints. Preserve source values for audit where required. |
| Nullable unique fields and text comparisons | Check duplicates under PostgreSQL case/normalization rules and PostgreSQL nullable uniqueness semantics. Decide case-insensitive indexes/normalization before import. |
| File URLs / document strings | Identify object ownership and current host. Transfer bytes only with permission, virus/file-type checks, checksum verification, private Storage object keys, and version mapping. Do not assume remote URLs remain available. |
| Legacy identity | Match only through approved stable identifiers and verified Supabase Auth accounts. Never guess a person-to-user mapping from name/email alone when ambiguity exists. |

## 6. Authorization, RLS, and deployment validation

- Port all protected API routes to derive identity from a server-verified Supabase session and authorize each operation/field/resource. Scope queries before returning data. Do not accept client-provided actor IDs, role claims, department scope, or recipient IDs as authority.
- Test employee self-access, assigned tasks, trainer-assigned batches, HR invitation rights, Founder/Admin distinction, specifically authorized Finance access, and cross-department grants. Include negative tests for unauthorized row IDs and department filters.
- If direct browser Supabase data access is approved, implement and test RLS policies with least-privilege grants for every exposed table. Test unauthenticated, authenticated-but-unmapped, employee, HR, Finance, trainer, Founder, and Admin cases.
- For Prisma API routes, explicitly authorize in server code; Prisma connections do not automatically carry the request user's Supabase RLS identity. Never put Supabase service-role credentials in a browser bundle. Review DB role and connection-pool behavior.
- Keep Storage private. Authorize metadata access before issuing short-lived signed URLs; test cross-employee, cross-department, and expired-URL scenarios.
- Use separate Render environments/secrets for staging and production. Run migrations from a controlled deployment job using an approved database role, not from arbitrary application startup or user requests. Verify pooler/direct URL requirements with Supabase/Render configuration.

## 7. Testing and reconciliation

Before any cutover:

- Restore backups in isolation and rehearse forward migration and documented rollback/recovery.
- Run schema checks, FK and unique-constraint checks, null/range checks, decimal totals, timezone/date boundary checks, JSON parse results, and row-count reconciliation by table.
- Compare source and target by stable keys and approved aggregates; ensure no missing/duplicate business records. Review redacted exception counts with data owners.
- Run application integration tests against disposable PostgreSQL, not only SQLite. Include transaction rollback, concurrency, pagination, case-insensitive search, date filters, and Prisma connection pooling.
- Run authorization/RLS/Storage negative tests and audit-event coverage tests. Verify TDS filing, correction, assignment and history workflows end to end.
- Conduct user acceptance testing for all screens; explicitly replace/mock sources and browser-local attendance, leave, permissions, and sales data rather than assuming APIs power the UI.
- Define measurable cutover criteria, error thresholds, support contacts, monitoring, and post-migration reconciliation sign-off.

## 8. Production cutover and rollback

1. Agree maintenance window, freeze writes or establish a tested delta-capture strategy; communicate expected impact.
2. Verify backup freshness and restore evidence immediately before execution.
3. Deploy reviewed schema migrations first, then execute reviewed and restartable data-import steps with checkpointing/idempotency and secure logs.
4. Reconcile row counts, critical totals, FK/unique integrity, RLS/permissions, and application smoke tests before directing traffic.
5. Switch Render configuration using server-only secrets and approved connection settings. Do not log connection strings.
6. Monitor error rates, authorization denials, DB load, slow queries, queue/storage failures, and user reports. Keep a documented decision-maker for continue/rollback.
7. Rollback must be a rehearsed recovery plan: pause writes, restore prior app configuration, and restore/repair target from verified backup or approved reverse/delta procedure. A schema down-migration alone is not data rollback. Never destroy the source SQLite file until owners approve retention and target reconciliation.
8. Obtain business, security, and data-owner sign-off before closing the migration window. Preserve backups and migration evidence according to policy.

## 9. Explicitly prohibited during this planning stage

No Supabase connection, SQL execution, Prisma migration/generation, database writes, schema changes, seed execution, secrets inspection, or authentication change. The current deliverables document a safe sequence and wait for owner review/approval.
