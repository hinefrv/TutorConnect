"use client";

import Link from "next/link";
import { EnrollmentGrid, SessionList } from "@/components/learning/learning-lists";
import { Can, LearningPage } from "@/components/learning/learning-page";
import { MetricCard } from "@/components/ui";
import { isOpenBooking, type LearningOverview } from "@/lib/learning-api";

const bookLink = "inline-flex items-center justify-center whitespace-nowrap rounded-full bg-[var(--primary)] px-5 py-2.5 text-sm font-medium text-[var(--on-primary)] hover:bg-[var(--primary-container)]";

function OverviewContent({ overview }: { overview: LearningOverview }) {
  const open = overview.bookings.filter(isOpenBooking);
  const awaitingTutor = open.filter((booking) => booking.status === "PENDING");
  const awaitingPayment = open.filter((booking) => booking.status === "CONFIRMED" && booking.payment?.status !== "PAID");
  const current = overview.enrollments.filter((item) => item.status !== "CANCELLED");
  const completed = overview.bookings.filter((booking) => booking.status === "COMPLETED").length;

  return (
    <>
      <section aria-label="Tình trạng đăng ký" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard icon="hourglass_top" label="Chờ gia sư xác nhận" tone="info" value={awaitingTutor.length} />
        <Can overview={overview} permission="payments:view">
          <MetricCard icon="payments" label="Chờ thanh toán" tone="warning" value={awaitingPayment.length} />
        </Can>
        <MetricCard icon="event_upcoming" label="Buổi sắp tới" tone="success" value={open.length} />
        <MetricCard icon="task_alt" label="Buổi đã học" tone="neutral" value={completed} />
      </section>

      <Can overview={overview} permission="payments:manage">
        {awaitingPayment.length ? (
          <p className="rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-4 py-3 text-sm font-medium text-[var(--status-warning-text)]">
            Gia sư đã xác nhận {awaitingPayment.length} buổi.{" "}
            <Link className="underline underline-offset-4" href={`/bookings/${awaitingPayment[0].id}`}>
              Thanh toán để giữ lịch
            </Link>
          </p>
        ) : null}
      </Can>

      <section className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-xl font-semibold">Lịch sắp tới và đang chờ</h2>
          <Link className="inline-flex min-h-6 items-center text-sm font-medium text-[var(--primary)] hover:underline" href="/bookings">
            Xem tất cả
          </Link>
        </div>
        <SessionList bookings={open.slice(0, 5)} empty="Không có buổi học nào sắp tới." seesPayments={overview.capabilities.includes("payments:view")} />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Gia sư của bạn</h2>
        <EnrollmentGrid canBook={overview.capabilities.includes("lessons:manage")} empty="Chưa đăng ký học với gia sư nào." enrollments={current.slice(0, 4)} />
      </section>
    </>
  );
}

export default function DashboardPage() {
  return (
    <LearningPage
      actions={(overview) => (
        <Can overview={overview} permission="lessons:manage">
          <Link className={bookLink} href="/tutors">
            Đặt lịch mới
          </Link>
        </Can>
      )}
      active="dashboard"
      description="Theo dõi đăng ký học, lịch và thanh toán."
      title="Góc học tập"
    >
      {(overview) => <OverviewContent overview={overview} />}
    </LearningPage>
  );
}
