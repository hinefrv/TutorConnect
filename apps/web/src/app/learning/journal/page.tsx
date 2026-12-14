"use client";

import { LearningPage } from "@/components/learning/learning-page";
import { JournalList } from "@/components/records/journal-list";

export default function LearningJournalPage() {
  return (
    <LearningPage active="journal" description="Nội dung, tài liệu và bài tập của từng buổi học." title="Nhật ký học tập">
      {(overview) => <JournalList key={overview.learner?.id} learnerId={overview.learner?.id} role="LEARNER" />}
    </LearningPage>
  );
}
