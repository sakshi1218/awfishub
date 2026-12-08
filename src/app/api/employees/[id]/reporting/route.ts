import prisma from '@/lib/prisma';
import { requirePermission } from '@/lib/authz';
import { HIERARCHY_MANAGE_PERMISSION, handleUpdateReportingLine, updateReportingLine } from '@/lib/reporting-mutations';

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

// Milestone 8.1j: reporting-line management (hierarchy.manage at ORG). Body: reportingManagerId and/or reportingDirectorId.
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  return handleUpdateReportingLine(request, params.id, {
    authorize: () => requirePermission(HIERARCHY_MANAGE_PERMISSION),
    update: (command) => updateReportingLine(prisma, command),
  });
}
