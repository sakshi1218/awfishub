import SalesAccountDetail from '@/components/sales/SalesAccountDetail';
export const dynamic = 'force-dynamic';
export default function SalesAccountPage({ params }: { params: { id: string } }) { return <SalesAccountDetail id={params.id}/>; }
