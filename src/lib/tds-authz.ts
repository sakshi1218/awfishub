// Phase 8.3: TDS authorization decisions (pure, no Next.js / Prisma imports, so it is testable offline).
//
// TDS keeps its separate login (TdsCredential + TdsSession). Once the TDS session identifies an employee, what that
// employee may do is decided ONLY here, from data loaded fresh for every request:
//   * Founder  -> an ACTIVE FOUNDER role assignment in RBAC (public.rbac_is_founder: assignment not revoked, inside its
//                 validity window, role active). The legacy Employee.role column is display-only and is never read.
//   * Others   -> an explicit TdsAccess grant (VIEW or MANAGE), created by the Founder. Deleting the grant revokes it.
// Anything missing, unknown or malformed denies (fail closed). An outage is a 503, never a grant.

export type TdsPermission = 'VIEW' | 'MANAGE' | 'ADMIN';
export type TdsAccessLevel = TdsPermission | null;

/** Authorization data for the session employee, loaded in one query (see TDS_SUBJECT_SQL). */
export interface TdsSubject {
  status: string;
  /** From public.rbac_is_founder (RBAC), never from Employee.role. */
  isFounder: boolean;
  /** TdsAccess.permission, or null when there is no grant. */
  grant: string | null;
  /** DEMO-* code or @awfishub.test email, except the exact approved ML-F01 founder identity. */
  demoIdentity?: boolean;
}

/**
 * One row for the session employee: status, RBAC Founder flag and the explicit TDS grant (if any).
 * $1 = Employee.id (uuid). No row: the employee does not exist.
 */
export const TDS_SUBJECT_SQL = `SELECT e."status" AS status, public.rbac_is_founder(e."id") AS "isFounder", ta."permission" AS "grant",
         (upper(e."employeeId") LIKE 'DEMO-%' OR (lower(e."email") LIKE '%@awfishub.test'
           AND NOT (upper(e."employeeId") = 'ML-F01' AND lower(e."email") = 'founder@awfishub.test'))) AS "demoIdentity"
  FROM public."Employee" e LEFT JOIN public."TdsAccess" ta ON ta."employeeId" = e."id"
  WHERE e."id" = $1::uuid`;

/** RBAC Founder check for any employee (used by bootstrap and enrollment). $1 = Employee.id (uuid). */
export const RBAC_FOUNDER_SQL = `SELECT public.rbac_is_founder($1::uuid) AS "isFounder"`;

const GRANTS = new Set(['VIEW', 'MANAGE']);

/** The effective TDS level of a subject, or null (no access). Validates every field; anything odd denies. */
export function tdsAccessLevel(subject: TdsSubject | null | undefined): TdsAccessLevel {
  if (!subject || typeof subject !== 'object') return null;
  if (subject.status !== 'ACTIVE') return null;
  // Phase 8.3 G5: a demo identity (even an RBAC Founder) never gets TDS access. Present and not exactly false: deny.
  if (subject.demoIdentity !== undefined && subject.demoIdentity !== false) return null;
  if (subject.isFounder === true) return 'ADMIN';
  if (subject.isFounder !== false) return null; // not a boolean: malformed
  return typeof subject.grant === 'string' && GRANTS.has(subject.grant) ? (subject.grant as 'VIEW' | 'MANAGE') : null;
}

/** Does `level` satisfy `required`? ADMIN (Founder) covers everything; MANAGE covers VIEW; ADMIN needs the Founder. */
export function tdsLevelAllows(level: TdsAccessLevel, required: TdsPermission): boolean {
  if (level === 'ADMIN') return true;
  if (required === 'ADMIN' || level === null) return false;
  return level === 'MANAGE' || required === 'VIEW';
}

export const TDS_ERRORS = {
  unauthenticated: 'Authentication required.',
  forbidden: 'Forbidden.',
  unavailable: 'TDS is temporarily unavailable.',
} as const;

export interface TdsAuthorizeDeps<A extends { employee: { id: string } }> {
  /** The employee behind the TDS session cookie (null: no valid, unexpired session for an ACTIVE employee). */
  getActor: () => Promise<A | null>;
  /** Fresh authorization data for that employee (null: no such employee). */
  loadSubject: (employeeId: string) => Promise<TdsSubject | null>;
}

export type TdsDecision<A> =
  | { ok: true; actor: A; level: Exclude<TdsAccessLevel, null> }
  | { ok: false; status: 401 | 403 | 503; error: string };

/** The single TDS authorization path: session -> fresh RBAC/grant data -> level check. Fails closed. */
export async function authorizeTds<A extends { employee: { id: string } }>(
  deps: TdsAuthorizeDeps<A>,
  required: TdsPermission,
): Promise<TdsDecision<A>> {
  let actor: A | null;
  try {
    actor = await deps.getActor();
  } catch {
    return { ok: false, status: 503, error: TDS_ERRORS.unavailable };
  }
  if (!actor) return { ok: false, status: 401, error: TDS_ERRORS.unauthenticated };
  let subject: TdsSubject | null;
  try {
    subject = await deps.loadSubject(actor.employee.id);
  } catch {
    return { ok: false, status: 503, error: TDS_ERRORS.unavailable };
  }
  const level = tdsAccessLevel(subject);
  if (level === null || !tdsLevelAllows(level, required)) return { ok: false, status: 403, error: TDS_ERRORS.forbidden };
  return { ok: true, actor, level };
}
