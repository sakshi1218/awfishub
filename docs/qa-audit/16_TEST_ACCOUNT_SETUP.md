# Secure test account setup guide

This guide describes the supported application-level account-link workflow; it does not provide a hosted account or authorize direct database provisioning. No credentials, storage states, or synthetic identities were supplied or created in this audit.

1. An authorized project owner provisions fictional Auth users in the verified development project, without sending external email. Store credentials in an approved password manager or CI secret store.
2. Ensure each user has a synthetic, active, eligible Employee record. The current application has no employee create endpoint; employee fixture creation needs a separate owner-approved, audited mechanism.
3. An already authenticated account with `accounts.link.manage` authority issues a one-time token for the eligible employee. Redeem it through the supported link flow. Do not write `authUserId` directly or bypass token redemption.
4. Assign only approved existing role codes and department grants through authorized RBAC workflows. Do not create roles for missing personas. Founder is protected and must not be assigned as a test role.
5. Use fictional names, unique QA run IDs, and approved test-domain addresses. Never use real employee personal information.
6. Inject passwords ephemerally for Playwright. Never retain cookies or authorization headers in reports, screenshots, traces, source, or storage state.
7. Record each created synthetic record in a run manifest. Clean up only individually identified QA records; never reset the shared project.

## Audit environment facts

The verified development project contains four Employee rows, four role assignments, and four Auth users in aggregate. Existing assignments include ADMIN, EMPLOYEE, and FOUNDER; one employee is inactive and unlinked. No personal identifiers were accessed, and none of these records is treated as test data. No approved test account credentials or persona list were supplied. Role-based authenticated browser coverage is therefore **0**.

## Provisioning blocker

The local founder bootstrap refuses remote/Supabase databases and refuses to run once a linked Founder exists; the verified project already has one. Employee POST/PUT mutations are explicitly disabled absent a server-verified administrator identity. The account-link flow only connects a verified Auth user to an existing eligible Employee and requires a currently authenticated actor with link-management permission to issue the token. No app Auth-admin provisioning flow is present. See `20_TEST_ACCOUNT_PROVISIONING.md` for the precise owner action required.
