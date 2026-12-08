import { handleLogin } from '@/lib/auth-handlers';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  return handleLogin(request, { createClient: createSupabaseServerClient });
}
