const RUN_ID = /^[a-z0-9]{6,24}$/;
const EMPLOYEE_ID = /^DEMO-[A-Z0-9-]{1,26}$/;
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const USAGE = 'Usage: ... provision-employee.ts --run-id <6-24 lowercase letters/digits> [--profile generic|trainer] [--employee-id DEMO-...] [--name <display name>] --dry-run | --confirm-create';

export const FIXTURE_PROFILES = {
  generic: { email: (runId: string) => `qa+${runId}@awfishub.test`, name: (runId: string) => `QA Employee ${runId.toUpperCase()}`, designation: 'QA Test Employee', department: null },
  trainer: { email: () => 'trainerdemo@awfishub.test', name: () => 'Trainer Demo', designation: 'Trainer', department: 'Training & Education' },
} as const;
export type ProvisionEmployeeOptions = { runId: string; dryRun: boolean; employeeId: string; name: string; profile: keyof typeof FIXTURE_PROFILES };

export function isSupportedQaProvisioningUrl(raw: string, expectedRef = 'dvhunjdjfvowkbtmmvsf'): boolean {
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    const port = url.port || '5432';
    const direct = host === `db.${expectedRef}.supabase.co` && port === '5432';
    const pooler = host === 'aws-1-ap-southeast-1.pooler.supabase.com' && port === '5432'
      && decodeURIComponent(url.username) === `awfishub_owner.${expectedRef}`
      && url.pathname === '/postgres';
    return (direct || pooler) && url.pathname === '/postgres' && url.searchParams.get('sslmode') === 'require'
      && url.searchParams.getAll('sslmode').length === 1;
  } catch {
    return false;
  }
}

export function parseProvisionEmployeeArgs(args: string[]): ProvisionEmployeeOptions {
  const values = new Map<string, string>();
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === '--dry-run' || arg === '--confirm-create') {
      if (values.has(arg)) throw new Error(USAGE);
      values.set(arg, '');
      continue;
    }
    if (!['--run-id', '--employee-id', '--name', '--profile'].includes(arg) || values.has(arg) || !args[index + 1] || args[index + 1].startsWith('--')) throw new Error(USAGE);
    values.set(arg, args[++index]);
  }

  const runId = values.get('--run-id');
  const dryRun = values.has('--dry-run');
  const confirm = values.has('--confirm-create');
  const profile = (values.get('--profile') ?? 'generic') as keyof typeof FIXTURE_PROFILES;
  const config = FIXTURE_PROFILES[profile];
  const employeeId = values.get('--employee-id') ?? (runId ? `DEMO-QA-${runId.toUpperCase()}-EMP01` : '');
  const name = values.get('--name') ?? (runId ? config?.name(runId) : '');
  if (!runId || !RUN_ID.test(runId) || dryRun === confirm || !EMPLOYEE_ID.test(employeeId)
    || !config || (profile === 'trainer' && (values.has('--name') || values.has('--employee-id')))
    || !name.trim() || name.trim().length > 120 || CONTROL_CHARS.test(name)) throw new Error(USAGE);
  return { runId, dryRun, employeeId, name: name.trim(), profile };
}
