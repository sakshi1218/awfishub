import { NextResponse } from 'next/server';

// TEMPORARY SECURITY LOCKDOWN (Milestone 6I-2): these handlers had no authentication or
// authorization. Every method returns 401 before reading the request or touching the database.
// The original implementation is preserved unchanged in ./_locked/original-route.ts (a private
// folder, never routed) and must be restored with proper RBAC checks in the authorization milestone.

export const dynamic = 'force-dynamic';

const locked = () =>
  NextResponse.json(
    { error: 'This action requires an authenticated session.' },
    { status: 401, headers: { 'Cache-Control': 'no-store' } },
  );

export async function GET() {
  return locked();
}

export async function POST() {
  return locked();
}

export async function PUT() {
  return locked();
}
