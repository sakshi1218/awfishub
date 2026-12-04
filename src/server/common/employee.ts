import type { Prisma } from '@prisma/client';
import type { EmployeeScope } from './access';

/** Prisma filter for the employees an actor may see (see access.ts). */
export function employeeScopeWhere(scope: EmployeeScope): Prisma.EmployeeWhereInput {
  if (scope.kind === 'ALL') return {};
  const or: Prisma.EmployeeWhereInput[] = [{ id: scope.actorId }];
  if (scope.departmentIds.length) {
    or.push({ departmentId: { in: scope.departmentIds }, ...(scope.departmentRoles ? { role: { in: scope.departmentRoles } } : {}) });
  }
  if (scope.reportsToId) {
    or.push({ reportingManagerId: scope.reportsToId }, { reportingDirectorId: scope.reportsToId });
  }
  return { OR: or };
}

/** Safe employee projection. Never return full Employee rows (they contain a password column). */
export type EmployeeSummary = {
  id: string;
  employeeNumber: string;
  name: string;
  designation: string;
  departmentId: string | null;
};

export const employeeSummarySelect = {
  id: true,
  employeeId: true,
  name: true,
  designation: true,
  departmentId: true,
} satisfies Prisma.EmployeeSelect;

export type EmployeeSummaryRecord = Prisma.EmployeeGetPayload<{ select: typeof employeeSummarySelect }>;

export const toEmployeeSummary = (e: EmployeeSummaryRecord): EmployeeSummary => ({
  id: e.id,
  employeeNumber: e.employeeId,
  name: e.name,
  designation: e.designation,
  departmentId: e.departmentId,
});
