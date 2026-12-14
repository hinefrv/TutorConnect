"use client";

import { LearningPage } from "@/components/learning/learning-page";
import { StudyHome } from "@/components/study/study-home";
import { FeedbackState } from "@/components/ui";

export default function StudyPage() {
  return (
    <LearningPage active="study" description="Tìm lại bài đã học, làm quiz, ôn flashcard và xem kế hoạch." title="Ôn tập với AI">
      {(overview) =>
        overview.capabilities.includes("lessons:manage") ? (
          <StudyHome base="/study" key={overview.learner?.id} learnerId={overview.learner?.id} />
        ) : (
          <FeedbackState
            description="Trợ lý học tập dành cho người học."
            title="Không dùng được với tài khoản này"
          />
        )
      }
    </LearningPage>
  );
}
