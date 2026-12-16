import { createAdmission, listAdmissions } from '@/lib/counselor-batch2';
export async function GET(request: Request) { return listAdmissions(request); }
export async function POST(request: Request) { return createAdmission(request); }
