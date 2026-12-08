import { NextResponse } from 'next/server';
import { resolveTdsSession } from '@/lib/tds-auth';

// Phase 8.3: the level comes from RBAC (active FOUNDER role) or an explicit TdsAccess grant, never Employee.role.
export async function GET() {
  const decision = await resolveTdsSession();
  const headers = { 'Cache-Control': 'private, no-store' };
  if (!decision.ok) {
    if (decision.status === 401) return NextResponse.json({ authenticated: false }, { status: 401, headers });
    if (decision.status === 403) return NextResponse.json({ authenticated: true, authorized: false }, { status: 403, headers });
    return NextResponse.json({ error: decision.error }, { status: decision.status, headers });
  }
  return NextResponse.json({ authenticated: true, authorized: true, permission: decision.level, employee: decision.actor.employee }, { headers });
}
