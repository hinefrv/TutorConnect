import { LessonScreen } from "@/components/lessons/lesson-screen";

export default async function LessonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LessonScreen bookingId={id} />;
}
