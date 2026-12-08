import { resolveCurrentEmployee } from '@/lib/auth';
import { handleMe } from '@/lib/auth-handlers';

// Per-request identity: never prerendered or cached.
export const dynamic = 'force-dynamic';

export async function GET() {
  return handleMe(resolveCurrentEmployee);
}
