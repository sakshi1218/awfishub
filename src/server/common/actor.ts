import prisma from '@/lib/prisma';
import { unauthenticated } from './errors';

/**
 * The verified employee making a request ("actor").
 *
 * TEMPORARY ADAPTER — NOT AN AUTHENTICATION SYSTEM.
 * Member 1 owns authentication (Supabase Auth). Until that session helper
 * exists, this adapter lets Member 2 develop and test locally:
 *   - It only works when NODE_ENV is 'development' or 'test'.
 *   - In any other environment (including production builds) it ALWAYS
 *     rejects the request with 401, so it can never act as a hidden login.
 *   - It has no passwords, tokens or sessions; the caller names a local
 *     Employee.id in the `x-dev-employee-id` header.
 * Replace the body of `getActor` with Member 1's helper when available;
 * no other Member 2 code needs to change.
 */
export type Actor = {
  id: string;
  employeeNumber: string;
  name: string;
  role: string;
  departmentId: string | null;
  departmentCode: string | null;
  reportingManagerId: string | null;
  reportingDirectorId: string | null;
};

export const DEV_ACTOR_HEADER = 'x-dev-employee-id';

export function devActorAllowed() {
  return process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test';
}

export async function getActor(request: Request): Promise<Actor> {
  if (!devActorAllowed()) throw unauthenticated();

  const employeeId = request.headers.get(DEV_ACTOR_HEADER)?.trim();
  if (!employeeId || employeeId.length > 64) throw unauthenticated();

  const employee = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: {
      id: true,
      employeeId: true,
      name: true,
      role: true,
      status: true,
      departmentId: true,
      reportingManagerId: true,
      reportingDirectorId: true,
      department: { select: { code: true } },
    },
  });
  if (!employee || employee.status !== 'ACTIVE') throw unauthenticated();

  return {
    id: employee.id,
    employeeNumber: employee.employeeId,
    name: employee.name,
    role: employee.role,
    departmentId: employee.departmentId,
    departmentCode: employee.department?.code ?? null,
    reportingManagerId: employee.reportingManagerId,
    reportingDirectorId: employee.reportingDirectorId,
  };
}
