import { handleRedeemLink } from '@/lib/account-link-handlers';
import { redeemDeps } from '@/lib/account-link-server';

// Redeems an account-link token for the signed-in Supabase user. Never cached.
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  return handleRedeemLink(request, redeemDeps());
}
