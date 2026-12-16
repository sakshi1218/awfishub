import { updateCounselingSession } from '@/lib/counselor-batch2';
export async function PATCH(request: Request, { params }: { params: { id: string } }) { return updateCounselingSession(request, params.id); }
