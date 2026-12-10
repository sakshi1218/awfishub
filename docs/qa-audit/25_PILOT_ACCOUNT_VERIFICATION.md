# Pilot Account Verification — Resume Attempt

**Date:** 2026-12-09  
**Target:** One fictional EMPLOYEE pilot in approved development project `dvhunjdjfvowkbtmmvsf`.  
**Current result:** QA-003 remains blocked on a live Prisma connection as `awfishub_owner`. The owner credential has been recovered and verified with `psql` by the user. The Prisma diagnostic code was being discarded. No fixture was created.

## Prisma connection investigation

The user verified a direct connection with PostgreSQL CLI 17.12, TLS 1.3, `current_user = awfishub_owner`, and `current_database = postgres`. Their read of `DeploymentEnvironment` returned one row, and their ownership checks passed for both `DeploymentEnvironment` and `Employee`. The subsequent fixture dry-run reported `CONNECTION` during the marker stage.

| Check | Evidence |
|---|---|
| Driver and URL selection | Node 24.11.0 and Prisma Client 6.19.3 in this checkout. Both Prisma clients receive the same explicit `datasourceUrl`. There is no driver adapter. The script selects a nonempty `QA_OWNER_DATABASE_URL` first, then falls back to `DIRECT_URL`. Node loads `.env.supabase-dev.local` and preserves values inherited from the calling shell. |
| Effective configuration in this shell | `QA_OWNER_DATABASE_URL` was absent in the process and in the inspected env files. The effective fallback is a pooler URL without `sslmode=require`, so it cannot explain the user’s later marker-stage failure. The owner URL used on the user’s machine was unavailable for inspection or testing here. |
| Direct endpoint network check | This execution environment resolved IPv6 and timed out opening TCP port 5432. Its IPv4 lookup reported `ENOTFOUND`. This check sent no credentials. It does not establish the network conditions of the user’s successful `psql` session. |
| Confirmed code defect | A real Prisma read-only transaction attempt against a closed loopback port returned `PrismaClientInitializationError.errorCode = P1001` and had no `code` or `meta.code`. The old redactor only checked those latter fields. It now preserves properly formatted Prisma initialization codes while keeping driver messages out of output. The provisioning CLI also sanitizes unexpected failures after the marker read. |
| Marker query and timeouts | Prisma lazily connects when opening the transaction. The guard uses a 10-second transaction acquisition wait and a 10-second transaction timeout. Its first SQL statement is `SET TRANSACTION READ ONLY`, followed by the fixed read of the marker’s ID, environment, and project ref. It deliberately rolls the transaction back. Prisma separately defaults to a 5-second connection timeout unless overridden in the URL. A count of one in `psql` proves table access, while the guard also checks the row’s environment and project ref. |

The live failure code from the owner session remains unknown. The closed-port reproduction identifies the cause of the missing diagnostic code. The observed TCP timeout is specific to this execution environment.

Verification completed in this checkout: 18 focused tests passed, TypeScript checking passed, and the real Prisma closed-port attempt now reports `CONNECTION P1001`. The new probe exited at its missing-owner-URL check. The guarded live dry-run was not rerun in this shell because it lacks the owner URL.

### Read-only reproduction in the terminal where psql succeeded

Run this in PowerShell from the workspace root. Use the same raw owner password that worked in `psql`. The prompt hides the input, the command percent-encodes it once for Prisma, and the environment value is scoped to the commands below. If certificate verification requires the Supabase CA, use the CA downloaded from that development project’s Database SSL settings and supply its absolute file path when prompted. An empty path uses Prisma’s system trust configuration.

```powershell
$qaPassword = Read-Host 'Password for awfishub_owner' -AsSecureString
$qaCaPath = Read-Host 'Absolute path to Supabase CA certificate (Enter to use system trust)'
$qaPreviousUrl = $env:QA_OWNER_DATABASE_URL
try {
    $qaCredential = [pscredential]::new('awfishub_owner', $qaPassword)
    $qaEscapedPassword = [Uri]::EscapeDataString($qaCredential.GetNetworkCredential().Password)
    $qaTlsOptions = 'sslmode=require&sslaccept=strict'
    if ($qaCaPath) {
        $qaCaFile = (Resolve-Path -LiteralPath $qaCaPath -ErrorAction Stop).Path
        $qaTlsOptions += '&sslcert=' + [Uri]::EscapeDataString($qaCaFile)
    }
    $env:QA_OWNER_DATABASE_URL = "postgresql://awfishub_owner:${qaEscapedPassword}@db.dvhunjdjfvowkbtmmvsf.supabase.co:5432/postgres?${qaTlsOptions}"
    node --env-file=.env.supabase-dev.local --import tsx scripts/qa/check-owner-connection.ts
    if ($LASTEXITCODE -eq 0) {
        npm run qa:provision-employee -- --run-id pilot2026qa --dry-run
    }
} finally {
    $env:QA_OWNER_DATABASE_URL = $qaPreviousUrl
    $qaPassword.Dispose()
    Remove-Variable qaPassword,qaCredential,qaEscapedPassword,qaPreviousUrl -ErrorAction SilentlyContinue
}
```

The probe opens a connection with the same Prisma connector, reports whether it reached the database, and then executes the same read-only marker transaction. If it fails, use its safe code to identify the layer. `P1001` points to endpoint reachability. `P1002` indicates that the server was reached but the connection timed out. `P1011` points to TLS negotiation or certificate trust. `P1000` calls for comparing the selected login and how the URI encodes the independently verified password. `P1013` points to the URI format. A successful connection followed by a marker error narrows the investigation to the transaction or marker. Share only the sanitized output.

References: [Prisma 6 PostgreSQL connector](https://www.prisma.io/docs/orm/v6/overview/databases/postgresql), [Prisma error codes](https://www.prisma.io/docs/orm/v6/reference/error-reference), [Supabase direct connections and TLS](https://supabase.com/docs/guides/database/connecting-to-postgres), [Node.js environment file precedence](https://nodejs.org/api/cli.html#--env-fileconfig).

## Historical owner credential investigation — 2026-12-09

Local configuration was inspected without printing values. Files checked: `.env.supabase-dev.local`, `.env.local`, `.env`, `.env.example`, the current process environment, and likely QA-owner secret-file paths. The only database variable names present in the environment files are `DATABASE_URL` and `DIRECT_URL`; none contains a `QA_OWNER_DATABASE_URL` key. No QA owner secret file or process environment value is present.

Repository searches covered Prisma migrations, `scripts/db`, database architecture/RBAC documentation, QA provisioning documentation, and local database notes. Findings:

- The application/repository refers to the migration/owner connection as `DIRECT_URL` and relies on a database owner for schema and protected operations.
- No project setup script or migration in the checkout creates `awfishub_owner` as a LOGIN role or provisions its password. Role-setup scripts create test/group roles only; migration files assume an already-existing migration owner.
- The available local docs do not record the original `awfishub_owner` credential source or an approved rotation procedure. The current credential must therefore be obtained from the database/platform owner’s approved secret store or recovered through an owner-approved custom-role rotation.
- User-provided independent diagnostics report the configured session is `postgres`, `public."Employee"` is owned by `awfishub_owner`, `postgres` is a member but cannot `SET ROLE`, and does not inherit that owner role. These facts explain why membership does not satisfy the fixture CLI’s direct `current_user = table owner` requirement. The CLI ownership check remains unchanged.

Supabase’s documented **Reset database password** flow applies to the project database password and its standard connection string; Supabase warns that resetting it breaks existing connections using the old password. It does not establish the password for this separately named custom login `awfishub_owner`. **Do not use that reset as assumed recovery for this custom role.** If no approved secret exists, the project/database owner must select and authorize a custom-role credential rotation procedure, confirm the current administrative role is permitted to alter that login, and assess every consumer before rotation. No password was reset or changed in this run.

Reference: [Supabase Connect to Postgres documentation](https://supabase.com/docs/guides/database/connecting-to-postgres) describes retrieving the direct connection string and resetting the project database password, and warns that old-password connections break. This is not evidence that a custom owner-role password can be recovered from the Dashboard.

## Historical QA database connection validation

Local environment inspection was limited to checking presence and variable names; no connection URL or credential value was printed.

| Check | Result |
|---|---|
| `.env.supabase-dev.local` present | Yes |
| `QA_OWNER_DATABASE_URL` in current process environment | No |
| QA owner URL file `.qa-owner-database-url` present | No |
| `.env.qa-owner.local` present | No |
| Existing DB variable names | `DATABASE_URL`, `DIRECT_URL` |
| `awfishub_owner` credential found in approved local secret store | No |
| Owner authorization for existing `DIRECT_URL` established | No; user reports it connects as `postgres`, not the `Employee` table owner |
| Required `sslmode=require` | User reports resolved for the configured connection; owner URL was not found locally |
| `awfishub_owner` credential in configuration/approved local secret store | Not found |
| Project identity, connectivity, development marker, Employee ownership, and record eligibility | Latest reported dry-run passed far enough to fail the ownership check; marker/eligibility stage details were not independently verified in this turn |

Previous workspace command and result (TLS blocker, historical):

```text
npm run qa:provision-employee -- --run-id pilot2026qa --dry-run
```

Result:

```text
Project assertion failed: connection URL must set sslmode=require.
```

The normal `DIRECT_URL` was not edited, and the script was not given a modified version of it. Although the CLI can fall back to `DIRECT_URL`, the required owner-capable status has not been confirmed. I did not infer authorization from the variable name or append SSL options to an unverified connection. The latest dry-run result in this thread was supplied by the user: it failed because the connected role does not own the Employee table. I did not repeat a database connection in this turn because no authorized `awfishub_owner` credential was found locally.

## Historical owner recovery and provisioning steps

1. Ask the organization/project database owner to retrieve the existing `awfishub_owner` credential from the approved secret manager. Confirm it is the owner login for `public."Employee"`; do not substitute the `postgres` project connection.
2. If the owner credential is not available, stop before resetting anything. The database/platform owner must authorize a custom-role password rotation, confirm that the administrative connection is permitted to alter `awfishub_owner`, inventory its consumers, and plan coordinated updates. Rotation may break every active connection/client using the old credential until its secret is updated. Supabase’s standard database password reset is not a proven reset for this custom role and may disrupt standard `postgres` connections; do not invoke it for this task without an explicit platform-owner decision.
3. After existing credentials are recovered or the custom-role rotation is explicitly approved and performed by its authorized operator, open the approved development project’s **Connect** dialog and select **Direct connection** (port `5432`). Verify the host belongs to `dvhunjdjfvowkbtmmvsf` and the login is `awfishub_owner`.
4. Ensure the URL has exactly one query parameter `sslmode=require`. If the Dashboard connection string omits it, add it only to the owner secret in the approved secret manager. Do not paste the URL into chat, a ticket, command line, or logs.
5. Securely inject it as `QA_OWNER_DATABASE_URL` for the CLI process using the team-approved secret store or ephemeral process environment. Do not put it in `.env`, `.env.local`, source control, or normal runtime `DATABASE_URL`/`DIRECT_URL`. No approved local owner-secret file convention exists in this repository.
6. Re-run the dry-run below. It must pass project, development marker, connection, owner, and conflict checks and print a sanitized fixture summary. If any guard fails, stop and report only the redacted failure.

```text
npm run qa:provision-employee -- --run-id pilot2026qa --dry-run
```

7. Only after every guard passes and the dry-run reports `would-create`, execute the exact approved write:

```text
npm run qa:provision-employee -- --run-id pilot2026qa --confirm-create
```

8. Verify the CLI’s sanitized JSON output and `.qa-fixtures/manifest.json`; independently query the exact employee ID through the authorized owner workflow to confirm status ACTIVE, `identityVerifiedAt` null, `authUserId` null, `isDemo` false, and no RBAC role assignment. The manifest should identify project `dvhunjdjfvowkbtmmvsf` and only the one pilot.

## Pilot status

| Verification item | Status | Evidence |
|---|---|---|
| Project URL/TLS validation | **Direct TLS passed in user’s psql session** | Prisma certificate verification awaits the live probe |
| Database connectivity as `awfishub_owner` | **psql passed per user, Prisma blocked** | The owner URL is absent from this shell |
| Development environment marker | **psql count returned 1 per user, Prisma blocked** | The Prisma guard must also validate the environment and project reference |
| Employee table ownership | **Verified by user with psql** | `awfishub_owner` owns both required tables |
| Fixture eligibility and conflict check | **NOT RUN** | Employee lookup is after ownership assertion |
| Dry-run | **Latest user-reported result: FAILED CLOSED at the marker stage** | Live Prisma code awaits the updated probe |
| Employee created / persisted | **No** | No database write; prior provisioning report also records zero fixtures |
| Fixture manifest | **Not created by this attempt** | No create path reached |
| Founder identity verification | **Not performed** | Requires persisted fixture and existing Founder UI session |
| Auth user | **Not created** | Requires authorized Supabase Auth administration |
| Account link | **Not issued/redeemed** | Requires supported existing account-link manager workflow |
| EMPLOYEE assignment | **Not assigned** | Requires supported RBAC operation after link |
| Authenticated pilot tests | **Not run** | No legitimate pilot account/session exists |

## Manual workflow after pilot creation

No account setup can begin until the fixture is safely created and its manifest reviewed. Then use these existing workflows, in order:

1. Sign in to AWfisHub with the existing authorized Founder account; open `/employees`.
2. Find `DEMO-QA-PILOT2026QA-EMP01` using the employee ID from the manifest. Open its detail view, enter a specific QA identity-verification reason, and select **Verify identity**. Confirm the recorded timestamp and `EMPLOYEE_IDENTITY_VERIFY` audit event.
3. In the same verified development project’s Supabase Dashboard, open **Authentication → Users → Add user**. Create the exact fictional `@awfishub.test` email from the manifest without sending mail to a real person. Keep the password only in the approved secret store.
4. Sign in as an existing account authorized for `accounts.link.manage`; open `/account-management`, select the pilot employee, issue the normal one-time account-link token, and complete the usual redemption flow as the synthetic account. Do not copy the token into chat or this report.
5. Through existing RBAC functionality, assign the pilot only the `EMPLOYEE` role. Verify the resulting identity/link/role mapping through authorized database inspection.
6. Securely inject the pilot credentials into the browser runner and then run authenticated checks for login, `/api/me`, role, dashboard, allowed workspace, denied administrative route, Founder-only verification denial, persistence, logout, and protected-route behavior.

Founder verification, Auth account creation, link issuance/redemption and role assignment are manual authorized actions. No credentials, passwords, or tokens are requested here.

## Ticket status

No Linear connector or connected issue-tracking tool is available in this session, so no external issue was queried or created. Local master register: [11_MASTER_ISSUE_REGISTER.md](./11_MASTER_ISSUE_REGISTER.md).

| Ticket | Status | Basis / next step |
|---|---|---|
| QA-003 — Secure database configuration | **BLOCKED / live Prisma result pending** | Owner login verified by the user with `psql`. The initialization-code redaction defect is fixed. Run the read-only probe in the credential-owning shell and rerun dry-run on success. |
| QA-004 — Pilot employee provisioning | **BLOCKED / not created** | Latest reported dry-run failed at the development marker stage. Creation remains gated on a successful dry-run. |
| QA-005 — Auth account creation and linking | **BLOCKED / dependencies incomplete** | Requires created fixture, Founder verification, authorized Auth user creation, and normal one-time link workflow. |
| QA-006 — Authenticated pilot E2E testing | **BLOCKED / dependencies incomplete** | Requires linked pilot with EMPLOYEE role and securely injected credentials. No session bypass permitted. |

## Existing QA report updates

The latest results are recorded here and in the master issue register. Earlier reports retain their original test results.
