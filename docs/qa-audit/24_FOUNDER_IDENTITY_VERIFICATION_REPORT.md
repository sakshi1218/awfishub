# Founder identity verification and QA provisioning report

## Implementation summary

Implemented the existing Founder-only identity-verification policy without schema migration or policy/grant changes. Added a server handler and an employee detail control, backed by verified-session actor resolution, same-origin mutation checks, non-self Founder authorization, active/non-demo/unverified target checks, a row lock and conditional update in a serializable transaction. Verification and its `EMPLOYEE_IDENTITY_VERIFY` audit event are atomic. Repeated/concurrent attempts cannot create duplicate successful audit entries. The RBAC audit view includes the new event.

Ordinary employee detail responses continue to exclude verification metadata. A separate status GET exposes only status/eligibility/timestamp and only to an eligible Founder. The UI uses real Founder context for presentation; every request is independently authorized server-side.

Added a development-only provisioning CLI under `scripts/qa/`. It verifies project and development marker with `scripts/db/assert-project.ts`, requires the exact direct 5432 connection and Employee table ownership, rejects `NODE_ENV=production`, requires an explicit run ID and either dry-run or `--confirm-create`, and creates one fictional ACTIVE employee only in an unverified/unlinked state. It does not write role assignments, verification fields, `authUserId`, or Founder state. Repeated invocation is idempotent. A sanitized local manifest is written to ignored `.qa-fixtures/manifest.json`.

## Files created or changed

- Added `src/lib/ops/identity-verification.ts` and `src/app/api/rbac/employees/[id]/verify-identity/route.ts`.
- Added Founder-facing verification status/action in `src/app/employees/page.tsx`; the regular employee detail allowlist was kept intact.
- Updated `src/lib/ops/rbac-admin.ts` and `src/lib/ops/core.ts` so identity-verification events can be displayed in the RBAC audit trail.
- Added `src/lib/ops/identity-verification.test.ts`.
- Added `scripts/qa/provision-employee.ts`, the `qa:provision-employee` npm script, and ignored local `.qa-fixtures/` manifest output.
- Updated `docs/qa-audit/23_QA_PROVISIONING_IMPLEMENTATION.md`, `20_TEST_ACCOUNT_PROVISIONING.md`, and this report.

No migration, RLS policy, grants, roles, bootstrap guards, account-link behavior, or existing employee rows were changed.

## Authorization and audit behavior

- Actor identity comes only from `requireActor()` backed by the verified session and database RBAC state. No request actor ID or role is accepted.
- Only an eligible Founder can read verification status or verify an employee. The Founder cannot self-verify.
- The target must exist, be ACTIVE, non-demo and unverified. Invalid, inactive, demo, already-verified and concurrent-conflict cases fail without a second audit event.
- `identityVerifiedAt` and `identityVerifiedById` are the only employee columns changed. `AuditLog` receives actor ID, target ID, reason, timestamp and request IP in the same transaction. An audit insert failure rolls back the update.
- No role or account link is granted. The script creates a `DEMO-QA-*` / `@awfishub.test` synthetic identity only in a database confirmed as development; it leaves it unverified and unlinked for the normal Founder and account-link workflows.

## Tests and checks

The focused run covered identity-verification handler/status behavior, RBAC administration, authz-core and the employee detail allowlist:

- **148 tests passed, 0 failed** across 5 test files: identity-verification, RBAC platform, employee detail, authz-core and route-lockdown.
- New tests cover Founder success, anonymous denial, Employee/Manager/Admin denial, Founder self-verification denial, invalid IDs, inactive/demo targets, duplicate/concurrent requests, audit rollback, mass-assignment rejection, reason validation, cross-site rejection, and Founder-only status reads.
- `npx tsc --noEmit`: passed.
- `git diff --check`: passed apart from pre-existing line-ending warnings in other modified files.

Concurrency and rollback were exercised with transactional test doubles. A live HTTP request with an actual Founder session and a database-backed concurrency test were not possible without the owner connection and Founder session.

## Pilot, persistence, and account status

| Item | Result |
|---|---|
| Dry-run | Attempted; script refused before connection because the configured direct URL omitted `sslmode=require` |
| Development marker read during this dry run | Not reached; the URL/TLS assertion failed first |
| Employee fixture created / persisted | 0 |
| Auth account / account link / EMPLOYEE assignment | 0 |
| Founder verification event | 0 |
| Authenticated login and `/api/me` | Not run |
| Cleanup required | None |

No Supabase write was made in this phase. Existing data and identities were not inspected or modified. No password, token, service-role key, or connection URL appears in this report.

## Exact owner actions to resume

1. Put an owner-capable direct URL for project `dvhunjdjfvowkbtmmvsf` into `QA_OWNER_DATABASE_URL` via an approved secret store. It must use direct port 5432 and `sslmode=require`. Do not share it in chat.
2. Run the `pilot2026qa` dry-run, review the printed project/fixture summary, then run with `--confirm-create`. If Employee table ownership is not proven, stop and provide a properly authorized owner connection; do not change grants.
3. In the existing Founder session, open `/employees`, select `DEMO-QA-PILOT2026QA-EMP01`, enter the verification reason, and choose **Verify identity**. Success shows a verification timestamp; the RBAC audit trail shows `EMPLOYEE_IDENTITY_VERIFY` for that employee.
4. In Supabase Dashboard, select the verified development project and use Authentication → Users → Add user to create the manifest's fictional `@awfishub.test` account. Do not send email to a real recipient. Keep the password in the approved secret store.
5. An authorized `accounts.link.manage` account opens `/account-management`, issues the existing one-time token, and completes the normal redemption flow. Assign EMPLOYEE with the existing RBAC flow.
6. Resume with credentials injected securely into the browser runner; verify login, `/api/me`, allowed/denied routes, logout and session persistence before any additional personas or business fixtures.

## Regression risks and safe cleanup

- Employee detail responses intentionally do not include identity-verification metadata; the protected status endpoint must remain Founder-only.
- `identityVerifiedAt`/`identityVerifiedById` are protected fields. Future write paths must continue to enforce the Founder-only non-self rule and atomic audit behavior.
- Existing test identities must never be treated as QA users. No fixture exists yet, so no cleanup is needed.
- After a future pilot, use the manifest's exact employee ID: revoke any test role and account link through supported routes, then deactivate via the supported lifecycle operation. Retain append-only audit/history and the manifest until the run is closed. Never reset the shared database or delete records by broad pattern.
