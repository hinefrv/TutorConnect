"use client";

import { LearningPage } from "@/components/learning/learning-page";
import { LibraryView } from "@/components/programs/library-view";

export default function LibraryPage() {
  return (
    <LearningPage active="library" description="Bản ghi, nhật ký, tài liệu, bài tập và kết quả kiểm tra." title="Thư viện học tập">
      {(overview) => <LibraryView key={overview.learner?.id} learnerId={overview.learner?.id} />}
    </LearningPage>
  );
}
