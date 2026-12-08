import { handleSetPassword } from '@/lib/auth-invite-handlers';
import { createSupabaseServerClient } from '@/lib/supabase/server';

// Sets the signed-in user's password (after an invitation or reset link). Never cached.
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  return handleSetPassword(request, { createClient: createSupabaseServerClient });
}
