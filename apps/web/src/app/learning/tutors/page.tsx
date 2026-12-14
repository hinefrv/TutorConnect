"use client";

import { EnrollmentGrid } from "@/components/learning/learning-lists";
import { LearningPage } from "@/components/learning/learning-page";

export default function LearningTutorsPage() {
  return (
    <LearningPage active="tutors" description="Các gia sư đang theo học, đang chờ xác nhận và đã học trước đây." title="Gia sư của tôi">
      {(overview) => (
        <EnrollmentGrid canBook={overview.capabilities.includes("lessons:manage")} empty="Chưa đăng ký học với gia sư nào." enrollments={overview.enrollments} />
      )}
    </LearningPage>
  );
}
