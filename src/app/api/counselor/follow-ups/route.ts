import { createCounselorFollowUp, listCounselorFollowUps } from '@/lib/counselor-batch2';
export async function GET(request: Request) { return listCounselorFollowUps(request); }
export async function POST(request: Request) { return createCounselorFollowUp(request); }
