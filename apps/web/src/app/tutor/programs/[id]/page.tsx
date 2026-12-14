"use client";

import { useParams } from "next/navigation";
import { CourseScreen } from "@/components/programs/course-screen";

export default function TutorProgramPage() {
  const { id } = useParams<{ id: string }>();
  return <CourseScreen id={id} role="tutor" />;
}
