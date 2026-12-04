import type { Actor } from './actor';

/**
 * TEMPORARY ACCESS RULES — to be replaced by Member 1's RBAC service.
 * Kept in one place so the replacement is a single change.
 *
 * Derived from the existing DB roles (Employee.role) and the brief:
 *  - Everyone sees their own records.
 *  - Founder and the HR department (code HR_ADMIN) see all employees.
 *  - Directors see their own department plus anyone reporting to them.
 *  - Managers see their own department plus their direct reports.
 *  - Other employees see only themselves.
 */
export const HR_DEPARTMENT_CODE = 'HR_ADMIN';

/** Which employees an actor may see records for. */
export type EmployeeScope =
  | { kind: 'ALL' }
  | { kind: 'SCOPED'; actorId: string; departmentIds: string[]; reportsToId: string | null };

const DIRECTOR_ROLES = new Set(['DIRECTOR', 'SALES_DIRECTOR']);
const MANAGER_ROLES = new Set(['MANAGER']);

export function isHr(actor: Actor) {
  return actor.departmentCode === HR_DEPARTMENT_CODE;
}

export function teamScope(actor: Actor): EmployeeScope {
  if (actor.role === 'FOUNDER' || isHr(actor)) return { kind: 'ALL' };
  if (DIRECTOR_ROLES.has(actor.role) || MANAGER_ROLES.has(actor.role)) {
    return {
      kind: 'SCOPED',
      actorId: actor.id,
      departmentIds: actor.departmentId ? [actor.departmentId] : [],
      reportsToId: actor.id,
    };
  }
  return { kind: 'SCOPED', actorId: actor.id, departmentIds: [], reportsToId: null };
}

/** True when the actor can see other employees' records at all. */
export function canViewOthers(actor: Actor) {
  const scope = teamScope(actor);
  return scope.kind === 'ALL' || scope.departmentIds.length > 0 || scope.reportsToId !== null;
}

/** In-memory scope check (used by tests and by repositories without SQL filtering). */
export function employeeInScope(
  scope: EmployeeScope,
  employee: { id: string; departmentId: string | null; reportingManagerId: string | null; reportingDirectorId: string | null },
) {
  if (scope.kind === 'ALL') return true;
  if (employee.id === scope.actorId) return true;
  if (employee.departmentId && scope.departmentIds.includes(employee.departmentId)) return true;
  if (scope.reportsToId && (employee.reportingManagerId === scope.reportsToId || employee.reportingDirectorId === scope.reportsToId)) {
    return true;
  }
  return false;
}
