"use client";

import { useParams } from "next/navigation";
import { RoleDashboardShell } from "@/components/layouts/role-dashboard-shell";
import { StudySetScreen } from "@/components/study/study-set";

export default function TutorStudySetPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <RoleDashboardShell active="study" role="tutor">
      <div className="mx-auto flex w-full max-w-[860px] flex-col gap-4">
        <StudySetScreen base="/tutor/study" id={id} />
      </div>
    </RoleDashboardShell>
  );
}
