import { handleLinkStatus } from '@/lib/account-link-handlers';
import { statusDeps } from '@/lib/account-link-server';

// Founder-only (temporary, until RBAC): whether an employee is linked and any pending invitation.
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  return handleLinkStatus(params.id, statusDeps());
}
