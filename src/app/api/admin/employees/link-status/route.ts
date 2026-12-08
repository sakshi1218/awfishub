import { handleListLinkStatuses } from '@/lib/account-link-handlers';
import { listDeps } from '@/lib/account-link-server';

// Founder-only (temporary, until RBAC): every employee's email, link state and pending invitation.
export const dynamic = 'force-dynamic';

export async function GET() {
  return handleListLinkStatuses(listDeps());
}
