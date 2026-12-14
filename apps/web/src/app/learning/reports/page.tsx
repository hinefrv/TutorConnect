"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { LearningPage } from "@/components/learning/learning-page";
import { Button, Card, FeedbackState, MetricCard, Skeleton } from "@/components/ui";
import { getAccessToken } from "@/lib/auth-storage";
import { getStudyReport, type LearningOverview, type ReportPeriod, type StudyReport } from "@/lib/learning-api";
import { download, print } from "@/lib/record-export";

const input = "mt-1 block h-10 rounded-[var(--radius-md)] border border-[var(--outline-variant)] bg-white px-3 text-sm";
const day = (value: string | number) => new Date(value).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
const money = (value: number) => `${value.toLocaleString("vi-VN")}đ`;
const label = (subject: string | null) => subject ?? "Chưa rõ môn";
const hours = (minutes: number) => `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút`;
// The range ends at the start of the next period.
const range = (report: StudyReport) => `${day(report.from)} – ${day(new Date(report.to).getTime() - 1)}`;

/** Sections of stored text, in the order a parent reads them. */
function sections(report: StudyReport): Array<[string, string[]]> {
  const plain = (items: StudyReport["topics"]) => items.map((item) => `${label(item.subject)}: ${item.text}`);
  const signed = (items: StudyReport["homework"]) => items.map((item) => `${day(item.date)}, ${label(item.subject)} (${item.tutorName}): ${item.text}`);
  const all: Array<[string, string[]]> = [
    ["Nội dung đã học", plain(report.topics)],
    ["Kiến thức trọng tâm", plain(report.keyKnowledge)],
    ["Cần ôn tập", plain(report.review)],
    ["Nhận xét của gia sư", signed(report.tutorComments)],
    ["Kết quả bài tập và kiểm tra", report.work.map((item) => `${item.program}: ${item.title} – ${item.score}/${item.maxScore} điểm${item.feedback ? `. ${item.feedback}` : ""}`)],
    ["Bài tập được giao", signed(report.homework)],
    ["Bài tập nhắc trong buổi học", plain(report.exercises)],
    ["Kế hoạch tiếp theo", signed(report.nextPlan)],
  ];
  return all.filter(([, items]) => items.length);
}

function toText(report: StudyReport) {
  const { totals } = report;
  const lines = [
    `# Báo cáo học tập – ${report.learner.fullName}`,
    "",
    `- Kỳ: ${range(report)}`,
    `- Môn: ${report.subject ?? "Tất cả"}`,
    `- Buổi đã lên lịch: ${totals.scheduled}; đã học: ${totals.held}; đã huỷ: ${totals.cancelled}`,
    `- Điểm danh: ${totals.checkedIn}/${totals.held}; thời lượng: ${hours(totals.minutes)}`,
    `- Buổi có nhật ký đã công bố: ${totals.published}`,
    ...(report.tuition ? [`- Học phí đã trả: ${money(report.tuition.paid)}; chờ trả: ${money(report.tuition.pending)}; đã hoàn: ${money(report.tuition.refunded)}`] : []),
  ];
  for (const [title, items] of sections(report)) lines.push("", `## ${title}`, "", ...items.map((item) => `- ${item}`));
  return `${lines.join("\n")}\n`;
}

function ReportView({ overview }: { overview: LearningOverview }) {
  const [period, setPeriod] = useState<ReportPeriod>("week");
  const [date, setDate] = useState("");
  const [subject, setSubject] = useState("");
  const [report, setReport] = useState<StudyReport | null>(null);
  const [error, setError] = useState("");
  const learnerId = overview.learner?.id;

  useEffect(() => {
    const token = getAccessToken();
    if (!token || !learnerId) return;
    let current = true;
    getStudyReport(token, { period, date, subject, learnerId })
      .then((result) => {
        if (!current) return;
        setReport(result);
        setError("");
      })
      .catch((e) => current && setError(e instanceof Error ? e.message : "Không tải được báo cáo."));
    return () => {
      current = false;
    };
  }, [period, date, subject, learnerId]);

  if (!learnerId) return <Card className="text-sm text-[var(--on-surface-variant)]">Chưa có dữ liệu học tập để lập báo cáo.</Card>;

  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm font-medium">
          Kỳ báo cáo
          <select className={input} onChange={(e) => setPeriod(e.target.value as ReportPeriod)} value={period}>
            <option value="week">Theo tuần</option>
            <option value="month">Theo tháng</option>
          </select>
        </label>
        <label className="text-sm font-medium">
          Chứa ngày
          <input className={input} onChange={(e) => setDate(e.target.value)} type="date" value={date} />
        </label>
        <label className="text-sm font-medium">
          Môn học
          <select className={input} onChange={(e) => setSubject(e.target.value)} value={subject}>
            <option value="">Tất cả</option>
            {report?.subjects.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        {report ? (
          <>
            <Button onClick={() => download(`bao-cao-${report.from.slice(0, 10)}.md`, toText(report))} variant="outline">Tải về (.md)</Button>
            <Button onClick={() => { if (!print(toText(report))) setError("Trình duyệt đã chặn cửa sổ in."); }} variant="outline">In hoặc lưu PDF</Button>
          </>
        ) : null}
      </div>

      {error ? <FeedbackState description={error} title="Không tải được báo cáo" tone="error" /> : null}
      {!report ? (
        error ? null : <Skeleton className="h-48" />
      ) : (
        <>
          <p className="text-sm text-[var(--on-surface-variant)]">
            {report.learner.fullName} · {range(report)}. Báo cáo lấy từ lịch học, nhật ký gia sư đã công bố và bài đã chấm trong kỳ.
          </p>
          <section aria-label="Số liệu" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard icon="event_available" label="Buổi đã học / đã lên lịch" tone="success" value={`${report.totals.held}/${report.totals.scheduled}`} />
            <MetricCard icon="how_to_reg" label="Có điểm danh" tone="info" value={`${report.totals.checkedIn}/${report.totals.held}`} />
            <MetricCard icon="schedule" label="Thời lượng học" tone="neutral" value={hours(report.totals.minutes)} />
            <MetricCard icon="event_busy" label="Buổi đã huỷ" tone="warning" value={report.totals.cancelled} />
          </section>

          {report.bySubject.length ? (
            <Card>
              <h2 className="text-lg font-semibold">Tiến độ theo môn</h2>
              <ul className="mt-2 space-y-1 text-sm">
                {report.bySubject.map((item) => <li key={item.name}>{item.name}: {item.lessons} buổi, {hours(item.minutes)}</li>)}
              </ul>
            </Card>
          ) : null}

          {report.tuition ? (
            <Card>
              <h2 className="text-lg font-semibold">Học phí trong kỳ</h2>
              <p className="mt-1 text-sm">Đã trả {money(report.tuition.paid)} · Chờ trả {money(report.tuition.pending)} · Đã hoàn {money(report.tuition.refunded)}</p>
            </Card>
          ) : null}

          {sections(report).map(([title, items]) => (
            <Card key={title}>
              <h2 className="text-lg font-semibold">{title}</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                {items.map((item, index) => <li className="break-words" key={index}>{item}</li>)}
              </ul>
            </Card>
          ))}

          <Card>
            <h2 className="text-lg font-semibold">Các buổi trong kỳ</h2>
            {report.sessions.length ? (
              <ul className="mt-2 divide-y divide-[var(--outline-variant)] text-sm">
                {report.sessions.map((item) => (
                  <li className="flex flex-wrap items-center gap-x-3 py-2" key={item.bookingId}>
                    <span className="min-w-0 flex-1">
                      {day(item.startsAt)} · {label(item.subject)} · {item.tutorName}
                      {item.status === "CANCELLED" ? " · đã huỷ" : item.held ? ` · ${item.minutes} phút` : " · chưa diễn ra"}
                    </span>
                    <Link className="inline-flex min-h-6 items-center font-medium text-[var(--primary)] hover:underline" href={item.published ? `/bookings/${item.bookingId}/record` : `/bookings/${item.bookingId}`}>
                      {item.published ? "Xem nhật ký" : "Chi tiết"}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-[var(--on-surface-variant)]">Không có buổi học nào trong kỳ này.</p>
            )}
          </Card>
        </>
      )}
    </>
  );
}

export default function LearningReportsPage() {
  return (
    <LearningPage active="reports" description="Tổng hợp theo tuần, tháng và môn học." title="Báo cáo học tập">
      {(overview) => <ReportView key={overview.learner?.id} overview={overview} />}
    </LearningPage>
  );
}
