import Link from "next/link";
import { Avatar, Badge, Card } from "@/components/ui";
import { bookingState, ENROLLMENT_STATUS, formatSession, type Enrollment, type LearningBooking } from "@/lib/learning-api";

export function SessionList({ bookings, empty, seesPayments = true }: { bookings: LearningBooking[]; empty: string; seesPayments?: boolean }) {
  if (!bookings.length) {
    return <Card className="text-center text-sm text-[var(--on-surface-variant)]">{empty}</Card>;
  }

  return (
    <ul className="divide-y divide-[var(--outline-variant)] rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)]">
      {bookings.map((booking) => {
        const state = bookingState(booking, seesPayments);
        return (
          <li className="flex flex-col justify-between gap-2 p-4 sm:flex-row sm:items-center" key={booking.id}>
            <div className="min-w-0">
              <p className="truncate font-semibold">
                {booking.tutor.fullName}
                {booking.subject ? ` · ${booking.subject}` : ""}
              </p>
              <p className="text-sm tabular-nums text-[var(--on-surface-variant)]">
                {formatSession(booking.startsAt, booking.endsAt)} · {booking.teachingMode === "OFFLINE" ? "Trực tiếp" : "Online"}
              </p>
            </div>
            <div className="flex shrink-0 items-center justify-between gap-3">
              {booking.payment ? (
                <span className="text-sm tabular-nums">{Number(booking.payment.amount).toLocaleString("vi-VN")}đ</span>
              ) : null}
              <Badge tone={state.tone}>{state.label}</Badge>
              <Link className="inline-flex min-h-6 items-center text-sm font-medium text-[var(--primary)] underline-offset-4 hover:underline" href={`/bookings/${booking.id}`}>
                Chi tiết
              </Link>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function EnrollmentGrid({ canBook, enrollments, empty }: { canBook: boolean; enrollments: Enrollment[]; empty: string }) {
  if (!enrollments.length) {
    return <Card className="text-center text-sm text-[var(--on-surface-variant)]">{empty}</Card>;
  }

  return (
    <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {enrollments.map((enrollment) => {
        const state = ENROLLMENT_STATUS[enrollment.status];
        const closed = enrollment.status === "DECLINED" || enrollment.status === "EXPIRED" || enrollment.status === "CANCELLED";
        return (
          <li className="min-w-0" key={enrollment.id}>
            <Card className="flex h-full flex-col gap-3">
              <div className="flex flex-wrap items-start gap-3">
                <Avatar name={enrollment.tutor.fullName} size="md" src={enrollment.tutor.avatarUrl} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{enrollment.tutor.fullName}</p>
                  <p className="truncate text-sm text-[var(--on-surface-variant)]">{enrollment.subjects.join(", ") || enrollment.tutor.headline || "Gia sư 1-1"}</p>
                </div>
                <Badge tone={state.tone}>{state.label}</Badge>
              </div>
              <p className="text-sm text-[var(--on-surface-variant)]">
                {enrollment.completedSessions} buổi đã học · {enrollment.upcomingSessions} buổi sắp tới
                {enrollment.nextBooking ? ` · gần nhất ${formatSession(enrollment.nextBooking.startsAt)}` : ""}
              </p>
              <div className="mt-auto flex flex-wrap gap-4 text-sm font-medium text-[var(--primary)]">
                {enrollment.latestBookingId ? (
                  <Link className="inline-flex min-h-6 items-center underline-offset-4 hover:underline" href={`/bookings/${enrollment.nextBooking?.id ?? enrollment.latestBookingId}`}>
                    Xem buổi học
                  </Link>
                ) : null}
                {canBook ? (
                  <Link className="inline-flex min-h-6 items-center underline-offset-4 hover:underline" href={`/tutors/${enrollment.tutor.id}`}>
                    {closed || enrollment.status === "COMPLETED" ? "Đặt lại lịch" : "Đặt thêm buổi"}
                  </Link>
                ) : null}
                {canBook && closed ? (
                  <Link className="inline-flex min-h-6 items-center underline-offset-4 hover:underline" href="/tutors">
                    Tìm gia sư khác
                  </Link>
                ) : null}
              </div>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
