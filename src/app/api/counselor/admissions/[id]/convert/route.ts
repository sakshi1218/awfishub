import { convertAdmission } from '@/lib/counselor-batch2';
export async function POST(request: Request, { params }: { params: { id: string } }) { return convertAdmission(request, params.id); }
