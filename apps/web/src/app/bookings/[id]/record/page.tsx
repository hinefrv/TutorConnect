import { RecordScreen } from "@/components/records/record-screen";

export default async function RecordPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RecordScreen bookingId={id} />;
}
