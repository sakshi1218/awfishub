import { NextResponse } from 'next/server';

export async function POST() {
  return NextResponse.json({ error: 'This action requires an authenticated session.' }, { status: 401 });
}
