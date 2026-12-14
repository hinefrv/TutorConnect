"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { RoleDashboardShell } from "@/components/layouts/role-dashboard-shell";
import { Avatar, Badge, Card, FeedbackState, PageHeader, Skeleton } from "@/components/ui";
import { getAccessToken } from "@/lib/auth-storage";
import { ENROLLMENT_STATUS, formatSession, getTeachingStudents, type TeachingStudent } from "@/lib/learning-api";

export default function TutorStudentsPage() {
  const [students, setStudents] = useState<TeachingStudent[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const token = getAccessToken();
    if (!token) return; // the shell redirects to the login page
    getTeachingStudents(token)
      .then(setStudents)
      .catch((requestError) => setError(requestError instanceof Error ? requestError.message : "Không thể tải học viên."));
  }, []);

  return (
    <RoleDashboardShell active="students" role="tutor">
      <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-6">
        <PageHeader description="Những người đã gửi yêu cầu học với bạn, kèm trạng thái và số buổi." title="Học viên" />
        {error ? (
          <FeedbackState description={error} title="Không thể tải học viên" tone="error" />
        ) : !students ? (
          <Skeleton className="h-48" />
        ) : students.length ? (
          <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {students.map((student) => (
              <li className="min-w-0" key={student.id}>
                <Card className="flex h-full flex-col gap-3">
                  <div className="flex flex-wrap items-start gap-3">
                    <Avatar name={student.learner.fullName} size="md" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{student.learner.fullName}</p>
                      <p className="truncate text-sm text-[var(--on-surface-variant)]">{student.subjects.join(", ") || "Chưa chọn môn"}</p>
                    </div>
                    <Badge tone={ENROLLMENT_STATUS[student.status].tone}>{ENROLLMENT_STATUS[student.status].label}</Badge>
                  </div>
                  <p className="text-sm text-[var(--on-surface-variant)]">
                    {student.completedSessions} buổi đã dạy · {student.upcomingSessions} buổi sắp tới
                    {student.nextBooking ? ` · gần nhất ${formatSession(student.nextBooking.startsAt)}` : ""}
                  </p>
                  {student.latestBookingId ? (
                    <Link className="mt-auto text-sm font-medium text-[var(--primary)] underline-offset-4 hover:underline" href={`/bookings/${student.nextBooking?.id ?? student.latestBookingId}`}>
                      Xem buổi học
                    </Link>
                  ) : null}
                </Card>
              </li>
            ))}
          </ul>
        ) : (
          <FeedbackState description="Học viên xuất hiện ở đây sau khi gửi yêu cầu đặt lịch." title="Chưa có học viên" tone="empty" />
        )}
      </div>
    </RoleDashboardShell>
  );
}
