"use client";

import { RoleDashboardShell } from "@/components/layouts/role-dashboard-shell";
import { StudyHome } from "@/components/study/study-home";
import { PageHeader } from "@/components/ui";

export default function TutorStudyPage() {
  return (
    <RoleDashboardShell active="study" role="tutor">
      <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-6">
        <PageHeader description="Chuẩn bị bài giảng và nội dung ôn tập từ các buổi bạn dạy và tài liệu của bạn." title="Soạn bài với AI" />
        <StudyHome base="/tutor/study" />
      </div>
    </RoleDashboardShell>
  );
}
