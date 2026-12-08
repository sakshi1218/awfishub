import { handleUnlinkEmployee } from '@/lib/account-link-handlers';
import { unlinkDeps } from '@/lib/account-link-server';

// Founder-only (temporary, until RBAC): remove an employee's Auth account link, with a reason.
export const dynamic = 'force-dynamic';

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  return handleUnlinkEmployee(request, params.id, unlinkDeps());
}
