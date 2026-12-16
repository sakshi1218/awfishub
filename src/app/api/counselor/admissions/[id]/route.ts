import { updateAdmission } from '@/lib/counselor-batch2';
export async function PATCH(request: Request, { params }: { params: { id: string } }) { return updateAdmission(request, params.id); }
