import { requirePermission } from '@/lib/authz';
import { HR_INVITE_PERMISSION } from '@/lib/account-linking';
import { handleHrInvitationRequest } from '@/lib/hr-invitation-handler';
import { deliverHrInvitation } from '@/lib/hr-invitation-delivery';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, context: { params: { employeeId: string } }) {
  return handleHrInvitationRequest(request, context.params.employeeId, {
    authorize: () => requirePermission(HR_INVITE_PERMISSION),
    deliver: deliverHrInvitation,
  });
}
