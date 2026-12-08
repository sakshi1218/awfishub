import { handleConfirmOtp } from '@/lib/auth-invite-handlers';
import { createSupabaseServerClient } from '@/lib/supabase/server';

// Verifies an invitation / password-reset link (token_hash) and starts a session. Never cached.
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  return handleConfirmOtp(request, { createClient: createSupabaseServerClient });
}
