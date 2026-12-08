// Phase 8.3 G5: demo identities and the database environment marker (application side).
//
// A demo identity carries the employee code prefix DEMO- and/or an @awfishub.test email. The database requires
// both together; here EITHER marker makes an identity "demo" (a mixed one is never allowed). A demo identity is
// usable only when the DATABASE says it is a development environment (public.awfishub_is_development(), backed
// by the owner-written DeploymentEnvironment marker). NODE_ENV and environment variables are never consulted.
// Every failure (missing function before the G5 migration, a query error, an odd value) means "not development".

export const DEMO_CODE_PREFIX = 'DEMO-';
export const DEMO_EMAIL_DOMAIN = '@awfishub.test';

export interface DemoIdentityFields {
  employeeId?: string | null;
  email?: string | null;
}

export const hasDemoCode = (employeeId: unknown): boolean =>
  typeof employeeId === 'string' && employeeId.toUpperCase().startsWith(DEMO_CODE_PREFIX);
export const hasDemoEmail = (email: unknown): boolean =>
  typeof email === 'string' && email.trim().toLowerCase().endsWith(DEMO_EMAIL_DOMAIN);

/** Either marker present. */
export const isDemoIdentity = (e: DemoIdentityFields | null | undefined): boolean => !!e && (hasDemoCode(e.employeeId) || hasDemoEmail(e.email));

/**
 * May this identity act? Non-demo identities: always (this guard never restricts them). Demo identities: only when
 * both markers are present AND the database reported development (exactly `true`).
 */
export function demoIdentityAllowed(e: DemoIdentityFields | null | undefined, development: unknown): boolean {
  if (!isDemoIdentity(e)) return true;
  return hasDemoCode(e!.employeeId) && hasDemoEmail(e!.email) && development === true;
}

/** The database decision. One row, one boolean column. */
export const DEVELOPMENT_SQL = 'SELECT public.awfishub_is_development() AS "development"';

type RawQuery = { $queryRawUnsafe: <T = unknown>(query: string, ...values: unknown[]) => Promise<T> };

/**
 * Asks the database. Fails closed: any error (function missing, connection, permission) or any value other than
 * `true` returns false. Do NOT call this inside an interactive transaction that must survive a failure: a failed
 * statement aborts a PostgreSQL transaction (which also fails closed, but rolls the transaction back).
 */
export async function loadIsDevelopment(db: RawQuery): Promise<boolean> {
  try {
    const rows = await db.$queryRawUnsafe<{ development: unknown }[]>(DEVELOPMENT_SQL);
    return Array.isArray(rows) && rows.length === 1 && rows[0]?.development === true;
  } catch {
    return false;
  }
}
