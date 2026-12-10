# Security, RBAC, and database audit

## Positive source evidence

- Supabase SSR session middleware gates non-auth pages; API routes are individually responsible for authz.
- Identity resolution maps verified Auth user ID to Employee; client display roles are not the authorization boundary.
- Auth/linking domain has tests for generic errors, replay/expiry, uniqueness races, no-secret audit and founder safeguards.
- RBAC and database migrations implement constraints, triggers, append-only history, role/delegation protections, demo environment guards and least-privilege design.
- Founder-only employee identity verification now runs through verified-session authorization, non-self checks, an atomic Employee/AuditLog transaction, and a dedicated Founder-only status read. No schema or grant changes were needed.
- TDS authentication uses separate credentials/session/access models with lockout fields and separate routes.
- `src/lib/pg-test-harness.ts` validates explicit test targets; PG suites are opt-in.

## Risks and limits

1. Every API route must independently authenticate/authorize; page middleware explicitly excludes API authorization.
2. The current read-only audit verified the active development project and runtime identity `awfishub_runtime`; all public application tables have RLS enabled. Runtime SELECT is intentionally denied on `RoleAdministrationLog` and `_prisma_migrations`. This confirms only the observed development state and does not supersede production verification. See `21_DATABASE_ACCESS_DIAGNOSTICS.md`.
3. Database grants/RLS are role-level access controls; documented row scoping remains API/RBAC responsibility, not per-employee database RLS.
4. General app environment files alone are not proof of a safe test database. This run additionally verified the deployment marker/project reference and performed read-only inventory. No DB integration tests were executed and no writes were made.
5. Audit docs contain historical statements that conflict with current source, including SQLite/no Supabase assertions in `LOCAL_DATABASE_INSPECTION.md`.
6. Review login/link-token/password rate limiting, CSRF/origin coverage on every cookie-authenticated mutation, URL scheme validation, export formulas and safe rich-text rendering.
7. No live browser-based authenticated unauthorized-access or cross-role test ran. Handler tests cover anonymous and non-Founder denials. Synthetic fixture provisioning remains blocked by the required owner direct URL with `sslmode=require`; existing Auth users were not repurposed (`20_TEST_ACCOUNT_PROVISIONING.md`).

## Static test coverage evidence

Source tests cover auth handlers/core/path, account linking and races, authorization core/data, employee/department/hierarchy mutations, route lockdown, TDS authorization, media URL, asset custody, projects/media operations and PostgreSQL constraints/privileges. Existence of tests does not imply they passed in this audit.

## Required safe verification

Use approved, isolated credentials for owner, app and operator roles in the named disposable database expected by `pg-test-harness`; verify project/database identity before test execution. Test denial using the application runtime role and actual HTTP boundary. Never use owner credentials as a substitute for testing application authz.
