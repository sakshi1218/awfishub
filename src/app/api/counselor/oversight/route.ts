import { founderCounselorOversight } from '@/lib/counselor-batch2';
export async function GET(request: Request) { return founderCounselorOversight(request); }
