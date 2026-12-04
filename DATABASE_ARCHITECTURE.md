# AWfisHub Database Architecture Plan

**Status:** Planning only; no database or application changes have been made.

**Inspection basis:** Current repository on `sales-and-overall-department`, inspected 2026-12-04.

**Target:** Next.js 14 / TypeScript / Prisma 6.19.3 with Supabase PostgreSQL, deployed on Render.

## 1. Executive summary

AWfisHub is a single-company operations and learning platform. The current Prisma schema has 28 models and declares SQLite; 32 Next.js API route files were verified. The schema covers employee/department records, work operations, meetings, sales CRM, attendance/leave, notifications, audit-log structure, and TDS. It does not yet model projects, general RBAC, most LMS entities, general finance, media, events, assets, or document metadata. Several UI areas remain mock-backed or browser-local.

The recommended target is one PostgreSQL database with feature-oriented modules in a shared schema, UUID primary keys, explicit foreign keys, `date` for calendar dates, `timestamptz` for instants, and fixed-precision `numeric` for money. Supabase Auth is the identity provider; AWfisHub stores no general user passwords. Prisma is the server-side persistence client, not an authorization system.

This is a proposal, not a claim that the company Supabase project has this schema. Its actual schema, Auth settings, RLS policies, storage buckets, data, and migration history remain unverified until access is provided.

## 2. Component responsibilities

| Component | Responsibility |
|---|---|
| Next.js App Router | UI, API routes, server actions (if later introduced), request parsing, Supabase session verification, validation, authorization, and response shaping. |
| Supabase Auth | User identity, password lifecycle, sessions, invitations/identity provider configuration. Do not copy passwords or Supabase service-role credentials into application tables or browser code. |
| Prisma 6.19.3 | Typed server-side access to the application schema, relational transactions, and migrations after an approved PostgreSQL baseline is established. |
| Supabase PostgreSQL | One central company database for organization, operations, sales, TDS, LMS, finance, and supporting modules. |
| Supabase Storage | Private file objects. PostgreSQL stores metadata and object keys, not confidential file bytes or permanent public URLs. Use short-lived signed URLs after authorization. |
| Render | Hosts Next.js and server-side Prisma connections. Secrets are server-only. Configure connection pooling and migration execution only after company/Render settings are reviewed. |

## 3. Logical modules

1. **Organization and identity:** Employee, Department, Designation, reporting history, invitations, department membership.
2. **RBAC and access:** Role, Permission, role-permission mappings, employee-role assignments, employee-specific grants, department-scoped access grants.
3. **Work operations:** Projects, membership, tasks, comments, attachments, attendance, leave, daily reports, meetings, notifications.
4. **Sales and college management:** Colleges and contacts, leads, follow-ups, visits, FDP sessions, agreements, sales targets.
5. **TDS:** Existing filing and history concepts retained; custom TDS login/session is reconciled with Supabase Auth rather than assumed to remain.
6. **LMS:** Programmes, specializations, courses, batches, faculty assignments, students, enrollments, sessions, attendance, assessments, results, progress.
7. **Finance:** Approved accounting, expenses, vendors, bills, payments, and tax records. Detailed accounting policy still needs company approval.
8. **Media and podcasts:** Campaigns, content/social metrics, podcast episodes and production steps.
9. **Events and assets:** Events/participation and asset custody history.
10. **Documents and audit:** Document metadata/versions, private object keys, durable audit events.

Keep the modules logically separated in code and naming. Do not create a company/tenant table solely for hypothetical multi-tenancy; the requested scope is one company.

## 4. Identity, RBAC, and department security

- Each authenticated employee is mapped by a nullable, unique `Employee.auth_user_id UUID` to the Supabase Auth user UUID. Null supports invitations not yet accepted or employees without application access. Never put password, access-token, or refresh-token fields on Employee.
- Keep **Founder** and **Admin** as distinct roles. Employees can receive multiple roles through `EmployeeRole`; roles grant module/action permissions through `RolePermission`. HR invitation capability is a permission, not an implicit admin role.
- Store department membership separately with effective dates to allow history and, if approved, multiple departments. A primary department may be retained for convenience but must not be used as the sole authorization boundary.
- Use explicit permissions for finance. Founder access and specifically granted Finance-user access are evaluated server-side; being in Finance alone does not grant every finance action.
- Trainers get batch access from explicit faculty-to-batch assignments. Employees see their own records and assigned work. Cross-department access is a specific scope/grant, not a broad frontend filter.
- Define an authorization helper/service used by every protected API: verify Supabase identity server-side, resolve active Employee, load role/permission and resource scope, then authorize the requested action and fields. Derive actor IDs from verified identity, never request-body actor IDs.
- RLS can provide defense-in-depth for direct Supabase client access. Prisma does **not** automatically inherit a browser user's Supabase RLS/JWT context. Prisma API routes must explicitly authorize and scope every query. Never expose a service-role key to the client. If RLS is also expected for Prisma connections, agree on a safe per-request database identity/context strategy and test connection-pool reset behavior.
- Profile self-service is an allowlist of editable fields; server authorization must prevent a user from changing their roles, department, access grants, identity mapping, employment status, or other protected fields.

## 5. Data and lifecycle conventions

- Proposed primary keys use PostgreSQL `uuid`; public business identifiers (employee number, task number, leave number) remain separate unique strings. Conversion from current text UUIDs requires a validated key map.
- Use `date` for business-calendar values (attendance day, leave dates, report day, programme date); use `timestamptz` for event instants and audit timestamps. Company timezone and rules for date-only attendance require approval.
- Use `numeric(18,2)` or an approved precision for currency, with explicit ISO currency code. Never use floating point for money. Use suitable decimal precision for hours, rates, and percentages.
- Use native JSONB only for genuinely variable structured payloads; use normalized rows for queryable tasks, attendance, assessment, and history. Validate JSON shape at the API boundary.
- Prefer active/deactivated timestamps or status for employees, departments, programmes, and master data. Do not cascade-delete business or audit history. Use `ON DELETE RESTRICT` for referenced historical principals/parents, `SET NULL` only when retaining orphaned history is acceptable, and `CASCADE` for owned join/detail rows only after retention approval.
- Use `created_at timestamptz NOT NULL DEFAULT now()` and `updated_at timestamptz NOT NULL`; Prisma `@updatedAt` is client-managed and does not update rows written outside Prisma. Decide whether database triggers are needed.
- Add indexes from demonstrated query patterns; enforce uniqueness for normalized email, membership/assignment pairs, period-scoped targets, and per-student attendance. Review case-folding and nullable unique behavior against actual data.

## 6. Existing implementation findings

- Verified local configuration: Prisma 6.19.3 is declared; `prisma/schema.prisma` and migration lock use SQLite; local database file is `prisma/dev.db`. One migration file exists and explicitly says it has not been applied. Migration provenance is unresolved; do not apply that SQLite SQL to PostgreSQL.
- A Prisma singleton exists in `src/lib/prisma.ts`; there is no broader repository/service layer identified in this inspection. The TDS helper is `src/lib/tds-auth.ts`.
- The existing TDS routes implement a separate password-hash/session-cookie flow and TDS-specific permissions. Investigate its active users, bootstrap process, and session lifecycle before migration. Preserve filing, status history, and assignment history; do not silently discard TDS data or copy its standalone password system as the new company auth.
- Most non-TDS routes currently lack verified authentication/authorization. Employee write handlers return 401. Frontend role/permission state includes localStorage and mock state, which is not an authorization boundary.
- The seed begins by deleting many records and contains demo data. It is not safe for production use.
- See [EXISTING_MODEL_MAPPING.md](./EXISTING_MODEL_MAPPING.md), [POSTGRESQL_SCHEMA_PROPOSAL.md](./POSTGRESQL_SCHEMA_PROPOSAL.md), [ENTITY_RELATIONSHIP_DIAGRAM.md](./ENTITY_RELATIONSHIP_DIAGRAM.md), and [MIGRATION_SEQUENCE.md](./MIGRATION_SEQUENCE.md) for detail.

## 7. Decisions and assumptions requiring approval

1. Company Supabase project/environment, actual PostgreSQL schema, existing migrations/data, allowed access and migration owner.
2. Whether direct browser-to-Supabase data access is allowed, and which tables (if any) need RLS in addition to protected Prisma APIs.
3. Founder/Admin capabilities, HR invitation permissions, role catalog, module/action vocabulary, and cross-department grant workflow.
4. Whether one employee may have concurrent departments, how department changes are effective-dated, and who can see confidential HR records.
5. Finance scope and accounting model (chart of accounts, double-entry requirement, fiscal periods, currency, rounding, approval/payment workflow).
6. Student/minor/contact-data classification, retention, consent, deletion, and allowed visibility.
7. TDS custom-auth retirement/mapping, PAN/TAN handling, retention, and audit requirements.
8. Calendar timezone, attendance rounding, currencies/decimal scales, status dictionaries, and soft-deactivation/retention rules.
9. Storage bucket names, privacy, upload limits, allowed file types, retention, and whether existing files/URLs are portable.
10. Render environments, database connection mode/pooling, secret ownership, backup/restore objectives, and approved deployment windows.

## 8. Recommended next step

Review these plans and resolve the approval questions. Then, with company authorization, perform a read-only comparison against the real Supabase project and its migration history. Only after schema/data reconciliation, security review, backup design, and explicit approval should a PostgreSQL schema or migration be implemented.
