# Test account provisioning

Owner authorization is on file for one synthetic EMPLOYEE pilot in the verified development project, using the narrowly scoped operation documented in `23_QA_PROVISIONING_IMPLEMENTATION.md`.

## Current state

- Founder-only identity verification is implemented at `POST /api/rbac/employees/[id]/verify-identity`, with a Founder-only status read and Founder-facing control in employee details.
- `scripts/qa/provision-employee.ts` creates only an ACTIVE, unverified and unlinked synthetic employee. It requires a development marker, exact project reference, direct 5432 database connection, Employee table ownership, and explicit `--confirm-create` for writes.
- The first dry-run attempt stopped before database connection because the configured direct URL lacked the required `sslmode=require`. No fixture has been created.
- No connected Supabase Auth Admin operation or interactive Founder session is available in this run. Therefore Auth account creation, Founder verification, account linking, EMPLOYEE role assignment and authenticated E2E remain pending.

## Resume sequence

1. Inject a development-project owner URL as `QA_OWNER_DATABASE_URL` through a secret store. It must name project `dvhunjdjfvowkbtmmvsf`, use direct port 5432 and specify `sslmode=require`; the script separately verifies the marker and Employee table ownership. Do not paste the URL into chat or logs.
2. Run `npm run qa:provision-employee -- --run-id pilot2026qa --dry-run`. If the environment/project/ownership assertions pass, run the same command with `--confirm-create`.
3. Sign in as the existing authorized Founder, open `/employees`, select the synthetic employee ID from `.qa-fixtures/manifest.json`, enter a reason and choose **Verify identity**. Confirm the verification timestamp and audit event.
4. In Supabase Dashboard for the verified development project, create the fictional email listed in the manifest without contacting a real person. Keep its password in the approved secret store.
5. An existing account with `accounts.link.manage` opens `/account-management`, issues the normal one-time account-link token for that employee, then the synthetic user redeems it through the usual link flow.
6. Use the supported RBAC workflow to assign only EMPLOYEE. Then inject the password ephemerally into Playwright and run the pilot's login, `/api/me`, allowed/denied route, logout and persistence checks.

No test identity should use FOUNDER, and no existing employee/Auth identity may be repurposed. Preserve the synthetic fixture manifest; cleanup only its exact employee ID using supported unlink/role revocation/deactivation operations, retaining append-only audit history.
