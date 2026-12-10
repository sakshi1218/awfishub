# QA provisioning implementation status

## Implemented

- Added a Founder-only identity-verification operation at `POST /api/rbac/employees/[id]/verify-identity`.
- The server resolves the actor only through `requireActor()` and the verified session. The handler rejects cross-site requests, unknown request fields, invalid IDs, missing/short reasons, and ineligible actors. `assertCanGrant` enforces Founder-only and non-self verification.
- The transaction locks the employee row, verifies active/non-demo/unverified state, conditionally updates only `identityVerifiedAt` and `identityVerifiedById`, and records `EMPLOYEE_IDENTITY_VERIFY` in `AuditLog` with actor, reason, timestamp, and request IP. Serializable transaction behavior prevents duplicate successful verification; audit failure rolls back the identity change.
- RBAC audit listing includes the new event. The employee detail panel shows verification status and a reason field/button only to the verified Founder UI state; the API remains the security boundary.
- Added `scripts/qa/provision-employee.ts` and `npm run qa:provision-employee`. It accepts one synthetic run ID, requires dry-run or explicit `--confirm-create`, validates the exact project and development marker using `scripts/db/assert-project.ts`, requires a direct 5432 connection and Employee table ownership, and creates only a fictional ACTIVE `DEMO-QA-*` employee that is unverified, unlinked, non-demo in the RBAC boolean, and has no RBAC role assignment. It never writes verification fields, `authUserId`, roles, or Founder state. Repeated runs are idempotent; it writes a sanitized local manifest under ignored `.qa-fixtures/`.
- No schema migration, RLS policy, grant, role catalogue, Founder bootstrap guard, or account-link flow was changed.

## Pilot execution and remaining operational boundary

No employee fixture was written. The dry-run command was executed:

```text
npm run qa:provision-employee -- --run-id pilot2026qa --dry-run
```

It failed closed before connecting because `.env.supabase-dev.local`'s `DIRECT_URL` did not specify the required `sslmode=require`. The project assertion deliberately requires explicit TLS mode; it was not weakened. The configured URL did not get printed. No `QA_OWNER_DATABASE_URL` was available through the current environment. Supply the owner-controlled direct connection through secure environment injection with exact project ref `dvhunjdjfvowkbtmmvsf`, port 5432, and `sslmode=require`; the script independently verifies its development marker and Employee-table ownership before any write.

No connected Supabase Auth Admin user-creation capability or interactive Founder session is available in this run. Even after fixture creation, a Founder must verify through the website UI; an authorized link manager must issue the existing one-time token; the fictional Auth account must be created through project administration and then redeem the token normally. No credentials or tokens were requested.

| Item | Result |
|---|---|
| Identity-verification operation | Implemented; no migration or policy change |
| Identity verification handler tests | 15 passed, 0 failed (included in the full focused regression run below) |
| Focused regression run | 148 passed, 0 failed across identity verification, authz-core, RBAC, employee detail, and route-lockdown |
| TypeScript `tsc --noEmit` | Passed |
| QA fixture script | Implemented; explicit target, marker, owner and confirmation guards |
| Dry-run | Attempted; refused before database connection because direct URL omitted `sslmode=require` |
| Synthetic employee fixtures | 0 created |
| Auth accounts / links / RBAC grants | 0 created |
| Pilot authentication / authenticated browser tests | Not run |
| Cleanup required | None |

Next steps: inject a compliant owner direct URL; rerun dry-run; create exactly one pilot with `--confirm-create`; verify its manifest and database row; have a Founder submit the verification form with a specific reason; create fictional Auth user through authorized Supabase administration; issue/redeem link normally; assign EMPLOYEE through the existing RBAC workflow by an authorized non-self grantor; then execute authenticated tests. Do not add more personas or company data until the pilot passes.
