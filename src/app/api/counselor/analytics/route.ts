import { handleCounselorAnalytics } from '@/lib/counselor-analytics';

export const dynamic = 'force-dynamic';
export const GET = (request: Request) => handleCounselorAnalytics(request);
