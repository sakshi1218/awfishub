// Founder-only identity verification. The actor is resolved from the verified server session.
import prisma from '@/lib/prisma';
import { requireActor } from '@/lib/authz';
import { handleGetEmployeeIdentityVerification, handleVerifyEmployeeIdentity } from '@/lib/ops/identity-verification';

const deps = () => ({ authorize: requireActor, db: prisma });

export const dynamic = 'force-dynamic';

export const POST = (request: Request, { params }: { params: { id: string } }) =>
  handleVerifyEmployeeIdentity(request, params.id, deps());

export const GET = (_request: Request, { params }: { params: { id: string } }) =>
  handleGetEmployeeIdentityVerification(params.id, deps());
