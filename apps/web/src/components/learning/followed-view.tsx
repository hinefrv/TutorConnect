"use client";

import { useEffect, useState, type ReactNode } from "react";
import { SessionList } from "@/components/learning/learning-lists";
import { LearningPage } from "@/components/learning/learning-page";
import { Card } from "@/components/ui";
import { getAccessToken } from "@/lib/auth-storage";
import { getLearningMe, type Learner } from "@/lib/learning-api";
import { useSelectedLearner } from "@/lib/selected-learner";

/**
 * Schedule and tuition pages act on the account's own bookings. While another
 * person's learning is being viewed, the same route shows that learner's data
 * without any action.
 */
export function FollowedSwitch({ followed, own }: { followed: ReactNode; own: ReactNode }) {
  const selected = useSelectedLearner();
  const [learners, setLearners] = useState<Learner[] | null>(null);

  useEffect(() => {
    const token = getAccessToken();
    if (!token) {
      Promise.resolve().then(() => setLearners([])); // the page redirects to the login
      return;
    }
    getLearningMe(token)
      .then((result) => setLearners(result.learners))
      .catch(() => setLearners([]));
  }, []);

  if (!learners) return null;
  const viewed = learners.find((item) => item.id === selected) ?? learners[0];
  return viewed && !viewed.capabilities.includes("lessons:manage") ? followed : own;
}

export function FollowedSchedule() {
  return (
    <LearningPage active="bookings" description="Lịch học của người bạn đang theo dõi. Chỉ xem." title="Lịch học">
      {(overview) => (
        <SessionList
          bookings={[...overview.bookings].reverse()}
          empty="Chưa có buổi học nào."
          seesPayments={overview.capabilities.includes("payments:view")}
        />
      )}
    </LearningPage>
  );
}

export function FollowedTuition() {
  return (
    <LearningPage active="payments" description="Học phí người học cho phép bạn xem. Chỉ xem." title="Học phí">
      {(overview) =>
        overview.capabilities.includes("payments:view") ? (
          <SessionList bookings={overview.bookings.filter((item) => item.payment).reverse()} empty="Chưa có khoản học phí nào." />
        ) : (
          <Card className="text-sm text-[var(--on-surface-variant)]">Người học chưa chia sẻ học phí với bạn.</Card>
        )
      }
    </LearningPage>
  );
}
