"use client";

import { RoleDashboardShell } from "@/components/layouts/role-dashboard-shell";
import { LibraryView } from "@/components/programs/library-view";
import { PageHeader } from "@/components/ui";

export default function TutorLibraryPage() {
  return (
    <RoleDashboardShell active="library" role="tutor">
      <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-6">
        <PageHeader description="Bản ghi, nhật ký, giáo án, tài liệu và kết quả của các buổi bạn dạy." title="Thư viện giảng dạy" />
        <LibraryView />
      </div>
    </RoleDashboardShell>
  );
}
