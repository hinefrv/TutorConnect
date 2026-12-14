"use client";

import { useParams } from "next/navigation";
import { CourseScreen } from "@/components/programs/course-screen";

export default function ProgramPage() {
  const { id } = useParams<{ id: string }>();
  return <CourseScreen id={id} role="student" />;
}
