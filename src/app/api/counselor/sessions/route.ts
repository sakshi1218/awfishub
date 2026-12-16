import { createCounselingSession, listCounselingSessions } from '@/lib/counselor-batch2';
export async function GET(request: Request) { return listCounselingSessions(request); }
export async function POST(request: Request) { return createCounselingSession(request); }
