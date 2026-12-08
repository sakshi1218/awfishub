// Request-bound wiring for the account-linking routes: real Supabase session + real Prisma.
// Kept separate from src/lib/auth.ts, whose identity path must never read the email address.
// Email is used in two places only: token redemption (the session's email is the second factor
// checked against the token's employee) and the account-link administrator's employee list. Employee.authUserId
// stays the sole identity link everywhere else.
import prisma from '@/lib/prisma';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getEmployeeTarget, requirePermission } from '@/lib/authz';
import {
  getLinkStatus,
  issueLinkToken,
  LINK_ADMIN_PERMISSION,
  listLinkStatuses,
  redeemLinkToken,
  revokeLinkTokens,
  unlinkEmployee,
} from '@/lib/account-linking';
import type { IssueDeps, ListDeps, RedeemDeps, RevokeDeps, StatusDeps, UnlinkDeps } from '@/lib/account-link-handlers';

function verifiedLinkUser(): RedeemDeps['getVerifiedUser'] {
  try {
    const supabase = createSupabaseServerClient();
    if (!supabase) return null;
    return async () => {
      // getUser() validates the session with the Supabase Auth server (not just the cookie).
      const { data, error } = await supabase.auth.getUser();
      const user = data.user
        ? { id: data.user.id, email: data.user.email ?? null, emailConfirmedAt: data.user.email_confirmed_at ?? null }
        : null;
      return { user, error };
    };
  } catch {
    return null; // outside a request scope: fail closed
  }
}

export const redeemDeps = (): RedeemDeps => ({
  getVerifiedUser: verifiedLinkUser(),
  redeem: (input) => redeemLinkToken(prisma, input),
});

// Milestone 8.0: the 7C actor (verified session -> Employee.authUserId -> RBAC) holding accounts.link.manage.
// No legacy Employee.role check: until 7D assigns RBAC roles, these routes refuse everyone (approved).
const authorize = () => requirePermission(LINK_ADMIN_PERMISSION);
const loadTarget = getEmployeeTarget;

export const issueDeps = (): IssueDeps => ({
  authorize,
  loadTarget,
  issue: (input) => issueLinkToken(prisma, { purpose: 'INVITE', ...input }),
});

export const revokeDeps = (): RevokeDeps => ({
  authorize,
  loadTarget,
  revoke: (input) => revokeLinkTokens(prisma, input),
});

export const unlinkDeps = (): UnlinkDeps => ({
  authorize,
  loadTarget,
  unlink: (input) => unlinkEmployee(prisma, input),
});

export const statusDeps = (): StatusDeps => ({
  authorize,
  loadTarget,
  status: (input) => getLinkStatus(prisma, input),
});

export const listDeps = (): ListDeps => ({
  authorize,
  list: () => listLinkStatuses(prisma),
});
