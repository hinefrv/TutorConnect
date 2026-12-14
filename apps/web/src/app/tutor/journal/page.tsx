"use client";

import { RoleDashboardShell } from "@/components/layouts/role-dashboard-shell";
import { JournalList } from "@/components/records/journal-list";
import { PageHeader } from "@/components/ui";

export default function TutorJournalPage() {
  return (
    <RoleDashboardShell active="journal" role="tutor">
      <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-6">
        <PageHeader description="Duyệt và công bố nội dung từng buổi dạy." title="Nhật ký giảng dạy" />
        <JournalList role="TUTOR" />
      </div>
    </RoleDashboardShell>
  );
}
