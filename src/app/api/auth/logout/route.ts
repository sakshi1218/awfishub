import { cookies } from 'next/headers';
import { handleLogout } from '@/lib/auth-handlers';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const cookieStore = cookies();
  return handleLogout(request, {
    createClient: createSupabaseServerClient,
    cookies: {
      getAll: () => cookieStore.getAll(),
      set: (name, value, options) => cookieStore.set(name, value, options),
    },
  });
}
