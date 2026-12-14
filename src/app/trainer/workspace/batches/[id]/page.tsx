import { TrainerBatchDetailPage } from '@/components/trainer/TrainerAcademicPages';

export default function TrainerBatchDetailRoute({ params }: { params: { id: string } }) {
  return <TrainerBatchDetailPage batchId={params.id} />;
}
