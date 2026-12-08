// Founder bootstrap (local CLI only). Issues the single BOOTSTRAP link token for the Founder,
// bound to one Supabase Auth user id, while no Founder is linked yet. After the first Founder is
// linked, every later account is linked through Founder-issued invitations instead.
//
// Safety: refuses any database that is not on this machine and any production NODE_ENV. A remote
// (Supabase) bootstrap is a separate, explicitly approved procedure. The token is printed once to
// this terminal only (it is the delivery channel); it is never written to a file or audit record.
import { isUuid } from './ids';
import type { IssueResult } from './account-linking';

export const DEFAULT_APP_URL = 'http://localhost:3000';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export interface BootstrapArgs {
  /** Employee code (e.g. ML-F01) or Employee.id UUID. */
  employee: string;
  /** Supabase Auth user id of the Founder's invited account (from the Supabase dashboard). */
  authUserId: string;
  appUrl: string;
}

export const USAGE =
  'Usage: node --import tsx scripts/auth/bootstrap-founder.ts --employee <ML-F01|employee uuid> --auth-user-id <supabase auth user uuid> [--app-url http://localhost:3000]';

export function parseBootstrapArgs(argv: string[]): { ok: true; args: BootstrapArgs } | { ok: false; error: string } {
  const values: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (!['--employee', '--auth-user-id', '--app-url'].includes(flag)) return { ok: false, error: `Unknown argument: ${flag}` };
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) return { ok: false, error: `Missing value for ${flag}` };
    if (flag in values) return { ok: false, error: `Duplicate argument: ${flag}` };
    values[flag] = value;
    i++;
  }
  const employee = values['--employee']?.trim();
  const authUserId = values['--auth-user-id']?.trim();
  if (!employee || employee.length > 64) return { ok: false, error: '--employee is required.' };
  if (!isUuid(authUserId)) return { ok: false, error: '--auth-user-id must be a UUID.' };
  let appUrl = DEFAULT_APP_URL;
  if (values['--app-url'] !== undefined) {
    try {
      const parsed = new URL(values['--app-url']);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('protocol');
      appUrl = parsed.origin;
    } catch {
      return { ok: false, error: '--app-url must be an http(s) URL.' };
    }
  }
  return { ok: true, args: { employee, authUserId: authUserId.toLowerCase(), appUrl } };
}

/** Only a database on this machine is allowed. Never prints the URL (it contains a password). */
export function checkLocalDatabase(env: { DATABASE_URL?: string; DIRECT_URL?: string; NODE_ENV?: string }): { ok: true } | { ok: false; error: string } {
  if (env.NODE_ENV === 'production') return { ok: false, error: 'Refusing to run with NODE_ENV=production.' };
  for (const key of ['DATABASE_URL', 'DIRECT_URL'] as const) {
    const value = env[key];
    if (value === undefined && key === 'DIRECT_URL') continue;
    let url: URL;
    try {
      url = new URL(value ?? '');
    } catch {
      return { ok: false, error: `${key} is missing or invalid.` };
    }
    if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') return { ok: false, error: `${key} is not a PostgreSQL URL.` };
    if (!LOCAL_HOSTS.has(url.hostname) || /supabase/i.test(url.href)) {
      return { ok: false, error: `${key} does not point at a local database. Remote bootstrap requires a separately approved procedure.` };
    }
  }
  return { ok: true };
}

export interface BootstrapEmployee {
  id: string;
  employeeId: string;
  name: string;
}

export interface BootstrapDeps {
  env: { DATABASE_URL?: string; DIRECT_URL?: string; NODE_ENV?: string };
  findEmployee: (ref: { id: string } | { employeeId: string }) => Promise<BootstrapEmployee | null>;
  issueBootstrap: (input: { employeeId: string; expectedAuthUserId: string }) => Promise<IssueResult>;
  out: (line: string) => void;
  err: (line: string) => void;
}

const ISSUE_MESSAGES: Record<string, string> = {
  BOOTSTRAP_COMPLETED: 'A Founder account is already linked. Use a Founder-issued invitation instead.',
  NOT_FOUNDER: 'That employee is not a Founder.',
  ALREADY_LINKED: 'That employee is already linked to an account.',
  EMPLOYEE_INACTIVE: 'That employee is not active.',
  AUTH_USER_ALREADY_LINKED: 'That Auth user is already linked to another employee.',
  NOT_FOUND: 'Employee not found.',
  INVALID_INPUT: 'Invalid input.',
};

/** Returns the process exit code. */
export async function runBootstrap(argv: string[], deps: BootstrapDeps): Promise<number> {
  const parsed = parseBootstrapArgs(argv);
  if (!parsed.ok) {
    deps.err(parsed.error);
    deps.err(USAGE);
    return 2;
  }
  const local = checkLocalDatabase(deps.env);
  if (!local.ok) {
    deps.err(local.error);
    return 3;
  }

  const { employee: ref, authUserId, appUrl } = parsed.args;
  const employee = await deps.findEmployee(isUuid(ref) ? { id: ref } : { employeeId: ref });
  if (!employee) {
    deps.err(ISSUE_MESSAGES.NOT_FOUND);
    return 4;
  }

  const result = await deps.issueBootstrap({ employeeId: employee.id, expectedAuthUserId: authUserId });
  if (!result.ok) {
    deps.err(ISSUE_MESSAGES[result.code] ?? 'Bootstrap failed.');
    return 5;
  }

  deps.out(`Bootstrap link issued for ${employee.name} (${employee.employeeId}).`);
  deps.out(`Valid until ${result.expiresAt.toISOString()} (30 minutes), single use, only for the Auth user given.`);
  deps.out('Open it in the browser where the Founder will sign in. Do not paste it into chat, tickets or logs:');
  deps.out('');
  deps.out(`  ${appUrl}/link#token=${result.token}`);
  deps.out('');
  return 0;
}
