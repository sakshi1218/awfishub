import { handleIssueLinkToken, handleRevokeLinkTokens } from '@/lib/account-link-handlers';
import { issueDeps, revokeDeps } from '@/lib/account-link-server';

// Founder-only (temporary, until RBAC): issue or revoke an employee's account-link invitation.
export const dynamic = 'force-dynamic';

type Context = { params: { id: string } };

export async function POST(request: Request, { params }: Context) {
  return handleIssueLinkToken(request, params.id, issueDeps());
}

export async function DELETE(request: Request, { params }: Context) {
  return handleRevokeLinkTokens(request, params.id, revokeDeps());
}
