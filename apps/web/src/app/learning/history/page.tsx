"use client";

import { SessionList } from "@/components/learning/learning-lists";
import { LearningPage } from "@/components/learning/learning-page";
import { isOpenBooking } from "@/lib/learning-api";

export default function LearningHistoryPage() {
  return (
    <LearningPage active="history" description="Các buổi đã học, đã hủy, bị từ chối hoặc quá hạn." title="Lịch sử học tập">
      {(overview) => (
        <SessionList
          bookings={overview.bookings.filter((booking) => !isOpenBooking(booking)).reverse()}
          empty="Chưa có lịch sử học tập."
          seesPayments={overview.capabilities.includes("payments:view")}
        />
      )}
    </LearningPage>
  );
}
