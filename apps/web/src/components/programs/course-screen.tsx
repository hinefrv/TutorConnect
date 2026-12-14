"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { RoleDashboardShell } from "@/components/layouts/role-dashboard-shell";
import { Badge, Button, Card, ConfirmDialog, MetricCard, PageHeader } from "@/components/ui";
import {
  COURSE_STATE,
  dateTime,
  day,
  money,
  scheduleText,
  send,
  TOPIC_STATUS,
  uploadFile,
  type CourseDetail,
  type FileKind,
  type Question,
  type TopicStatus,
} from "@/lib/program-api";
import { FileList, input, link, Loaded, muted, useResource } from "./shared";

type Act = (run: () => Promise<unknown>) => Promise<boolean>;
type Props = { course: CourseDetail; act: Act; busy: boolean };

const text = (form: HTMLFormElement, name: string) => String(new FormData(form).get(name) ?? "").trim();

/** Runs a form action and clears the form only when it succeeded. */
const submit = (act: Act, run: (form: HTMLFormElement) => Promise<unknown>) => async (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (await act(() => run(form))) form.reset();
};

function Money({ course, act, busy }: Props) {
  const [confirm, setConfirm] = useState<"pay" | "cancel" | null>(null);
  const [reason, setReason] = useState("");
  const { money: amounts, role, state, id } = course;
  const canCancel = role !== "FOLLOWER" && (state === "ACTIVE" || state === "REGISTERED");

  return (
    <Card className="space-y-3">
      <h2 className="text-lg font-semibold">Học phí</h2>
      {amounts ? (
        <p className="text-sm">
          Giá gói {money(amounts.price)} · Đã trả {money(amounts.paid)} · Đã hoàn {money(amounts.refunded)}
          {amounts.released !== null ? ` · Đã vào ví gia sư ${money(amounts.released)} · Phí nền tảng (buổi chưa hoàn) ${money(amounts.platformFee ?? 0)}` : ""}
        </p>
      ) : (
        <p className={muted}>Bạn không được cấp quyền xem học phí của người học này.</p>
      )}
      <p className={muted}>
        Mỗi buổi được thanh toán riêng trong gói. Người học huỷ trước giờ học ít hơn {course.cancelNoticeHours} giờ thì buổi đó vẫn bị tính phí, trừ buổi gia sư đã đổi lịch. Gia sư hoặc quản trị viên huỷ thì buổi chưa học được hoàn đủ.
      </p>
      {course.cancelReason ? <p className="text-sm">Lý do huỷ: {course.cancelReason}</p> : null}
      {course.canPay ? (
        <Button isLoading={busy} onClick={() => setConfirm("pay")}>
          Thanh toán {amounts ? money(amounts.price) : ""} (cổng thử nghiệm MOCK)
        </Button>
      ) : null}
      {canCancel ? (
        <div className="flex flex-wrap items-center gap-2">
          <input aria-label="Lý do huỷ chương trình" className={`${input} mt-0 min-w-0 flex-1 basis-60`} maxLength={1000} onChange={(e) => setReason(e.target.value)} placeholder="Lý do huỷ (ít nhất 5 ký tự)" value={reason} />
          <Button disabled={busy || reason.trim().length < 5} onClick={() => setConfirm("cancel")} variant="danger">
            Huỷ chương trình
          </Button>
        </div>
      ) : null}
      <ConfirmDialog
        confirmLabel={confirm === "pay" ? "Thanh toán" : "Huỷ chương trình"}
        description={
          confirm === "pay"
            ? `${course.sessionCount} buổi sẽ được đặt vào lịch theo ${scheduleText(course.program.weekdays, course.program.startTime)}.`
            : "Các buổi chưa học sẽ bị huỷ. Không hoàn tác được."
        }
        isBusy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          await act(() => (confirm === "pay" ? send(`/enrollments/${id}/pay`, "POST") : send(`/enrollments/${id}/cancel`, "POST", { reason: reason.trim() })));
          setConfirm(null);
        }}
        open={confirm !== null}
        title={confirm === "pay" ? "Xác nhận thanh toán" : "Huỷ chương trình học"}
        tone={confirm === "pay" ? "primary" : "danger"}
      />
    </Card>
  );
}

function Path({ course, act, busy }: Props) {
  const { id, role, topics } = course;
  const tutor = role === "TUTOR";
  const plan = (name: "assessment" | "goals", label: string, editable: boolean) =>
    editable ? (
      <form className="text-sm font-medium" onSubmit={(e) => { e.preventDefault(); void act(() => send(`/enrollments/${id}/plan`, "PATCH", { [name]: text(e.currentTarget, name) })); }}>
        <label>
          {label}
          <textarea className={`${input} min-h-20`} defaultValue={course[name] ?? ""} key={course[name]} maxLength={4000} name={name} />
        </label>
        <Button className="mt-2" disabled={busy} size="sm" type="submit" variant="outline">Lưu</Button>
      </form>
    ) : (
      <div className="text-sm">
        <p className="font-medium">{label}</p>
        <p className="whitespace-pre-wrap break-words">{course[name] || "Chưa có."}</p>
      </div>
    );

  return (
    <Card className="space-y-4">
      <h2 className="text-lg font-semibold">Lộ trình học tập</h2>
      <div className="grid gap-4 md:grid-cols-2">
        {plan("assessment", "Đánh giá năng lực đầu vào", tutor)}
        {plan("goals", "Mục tiêu học tập", role !== "FOLLOWER")}
      </div>
      <p className={muted}>“Đã dạy xong” chỉ nói chủ đề đã được dạy. Mức nắm bài xem ở cột kết quả, tính từ bài đã chấm.</p>
      {topics.length ? (
        <ul className="divide-y divide-[var(--outline-variant)] text-sm">
          {topics.map((topic) => (
            <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" key={topic.id}>
              <span className="min-w-0 flex-1 basis-48 break-words">
                <span className={muted}>{topic.stage}</span> {topic.title}
              </span>
              <span className={muted}>{topic.result ? `Kết quả ${topic.result.percent}% (${topic.result.count} bài)` : "Chưa có bài chấm"}</span>
              {tutor ? (
                <>
                  <select aria-label={`Trạng thái ${topic.title}`} className="rounded-lg border border-[var(--outline-variant)] bg-white px-2 py-1" disabled={busy} onChange={(e) => void act(() => send(`/enrollments/${id}/topics/${topic.id}`, "PATCH", { status: e.target.value as TopicStatus }))} value={topic.status}>
                    {Object.entries(TOPIC_STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                  <button className="text-xs font-medium text-[var(--error)]" disabled={busy} onClick={() => void act(() => send(`/enrollments/${id}/topics/${topic.id}`, "DELETE"))} type="button">Bỏ</button>
                </>
              ) : (
                <Badge tone={topic.status === "COVERED" ? "success" : topic.status === "IN_PROGRESS" ? "info" : "neutral"}>{TOPIC_STATUS[topic.status]}</Badge>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className={muted}>Chưa có chủ đề.</p>
      )}
      {tutor ? (
        <form className="flex flex-wrap gap-2" onSubmit={submit(act, (form) => send(`/enrollments/${id}/topics`, "POST", { stage: text(form, "stage"), title: text(form, "title") }))}>
          <input aria-label="Giai đoạn" className={`${input} mt-0 w-40`} maxLength={100} name="stage" placeholder="Giai đoạn" />
          <input aria-label="Chủ đề mới" className={`${input} mt-0 min-w-0 flex-1 basis-48`} maxLength={200} name="title" placeholder="Chủ đề mới" required />
          <Button disabled={busy} type="submit" variant="outline">Thêm chủ đề</Button>
        </form>
      ) : null}
      {course.changes.length ? (
        <details>
          <summary className="cursor-pointer text-sm font-medium">Lịch sử thay đổi ({course.changes.length})</summary>
          <ul className="mt-2 space-y-1 text-sm">
            {course.changes.map((item) => <li className="break-words" key={item.id}>{dateTime(item.at)} · {item.actor ?? "?"}: {item.summary}</li>)}
          </ul>
        </details>
      ) : null}
    </Card>
  );
}

function SessionRow({ course, act, busy, session, index }: Props & { session: CourseDetail["sessions"][number]; index: number }) {
  const [time, setTime] = useState("");
  const tutor = course.role === "TUTOR";
  const state =
    session.status === "COMPLETED" ? "Đã hoàn thành"
      : session.status === "CANCELLED" ? (session.charged ? "Huỷ muộn, tính phí" : "Đã huỷ, hoàn tiền")
        : session.started ? "Đã bắt đầu" : "Sắp học";
  const movable = tutor && session.status === "CONFIRMED" && !session.started;

  return (
    <li className="space-y-2 py-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="min-w-0 flex-1">
          Buổi {index + 1} · {dateTime(session.startsAt)}
          {session.rescheduled ? " · đã đổi lịch" : ""}
        </span>
        <span className={muted}>{state}</span>
        <Link className={link} href={session.published ? `/bookings/${session.bookingId}/record` : `/bookings/${session.bookingId}`}>
          {session.published ? "Nhật ký" : "Chi tiết"}
        </Link>
      </div>
      {session.topicIds.length ? (
        <p className={muted}>Chủ đề: {course.topics.filter((t) => session.topicIds.includes(t.id)).map((t) => t.title).join(", ")}</p>
      ) : null}
      {tutor && course.state === "ACTIVE" ? (
        <details>
          <summary className="cursor-pointer text-xs font-medium text-[var(--primary)]">Chủ đề, đổi lịch</summary>
          <div className="mt-2 space-y-2">
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {course.topics.map((topic) => (
                <label className="flex items-center gap-1.5" key={topic.id}>
                  <input
                    checked={session.topicIds.includes(topic.id)}
                    disabled={busy}
                    onChange={(e) =>
                      void act(() =>
                        send(`/enrollments/${course.id}/sessions/${session.bookingId}/topics`, "PUT", {
                          topicIds: e.target.checked ? [...session.topicIds, topic.id] : session.topicIds.filter((item) => item !== topic.id),
                        }),
                      )
                    }
                    type="checkbox"
                  />
                  {topic.title}
                </label>
              ))}
            </div>
            {movable ? (
              <div className="flex flex-wrap gap-2">
                <input aria-label="Giờ học mới" className={`${input} mt-0 w-auto`} onChange={(e) => setTime(e.target.value)} type="datetime-local" value={time} />
                <Button disabled={busy || !time} onClick={() => void act(() => send(`/program-sessions/${session.bookingId}/reschedule`, "POST", { startsAt: new Date(time).toISOString() }))} size="sm" variant="outline">Đổi lịch</Button>
              </div>
            ) : null}
          </div>
        </details>
      ) : null}
    </li>
  );
}

function Work({ course, act, busy }: Props) {
  const { id, role } = course;
  return (
    <Card className="space-y-4">
      <h2 className="text-lg font-semibold">Bài tập và kiểm tra</h2>
      {course.assignments.length ? (
        <ul className="divide-y divide-[var(--outline-variant)] text-sm">
          {course.assignments.map((item) => (
            <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" key={item.id}>
              <Link className={`${link} min-w-0 flex-1 break-words`} href={`/assignments/${item.id}`}>{item.title}</Link>
              <span className={muted}>
                {item.kind === "TEST" ? "Kiểm tra" : "Bài tập"}
                {item.dueAt ? ` · hạn ${dateTime(item.dueAt)}` : ""}
                {item.late ? " · nộp muộn" : ""}
              </span>
              <Badge tone={item.gradedAt ? "success" : item.submittedAt ? "info" : "warning"}>
                {item.gradedAt ? `${item.score}/${item.maxScore} điểm` : item.submittedAt ? "Chờ chấm" : "Chưa nộp"}
              </Badge>
            </li>
          ))}
        </ul>
      ) : (
        <p className={muted}>Chưa có bài nào.</p>
      )}
      {role === "TUTOR" && course.state === "ACTIVE" ? <NewAssignment act={act} busy={busy} course={course} id={id} /> : null}
    </Card>
  );
}

function NewAssignment({ course, act, busy, id }: Props & { id: string }) {
  const bank = useResource<Question[]>("/questions");
  const [kind, setKind] = useState<"HOMEWORK" | "TEST">("HOMEWORK");
  const [chosen, setChosen] = useState<string[]>([]);

  return (
    <details>
      <summary className="cursor-pointer text-sm font-medium text-[var(--primary)]">Giao bài mới</summary>
      <form
        className="mt-3 space-y-3 text-sm font-medium"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const due = text(form, "dueAt");
          const done = await act(() =>
            send(`/enrollments/${id}/assignments`, "POST", {
              kind,
              title: text(form, "title"),
              instructions: text(form, "instructions"),
              topicId: text(form, "topicId") || undefined,
              bookingId: text(form, "bookingId") || undefined,
              dueAt: due ? new Date(due).toISOString() : undefined,
              timeLimitMinutes: Number(text(form, "minutes")) || undefined,
              questionIds: chosen,
            }),
          );
          if (done) {
            form.reset();
            setChosen([]);
          }
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <label>Loại<select className={input} onChange={(e) => setKind(e.target.value as "HOMEWORK" | "TEST")} value={kind}><option value="HOMEWORK">Bài tập</option><option value="TEST">Bài kiểm tra trực tuyến</option></select></label>
          <label>Tên bài<input className={input} maxLength={200} minLength={3} name="title" required /></label>
          <label>Chủ đề<select className={input} name="topicId"><option value="">Không gắn</option>{course.topics.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select></label>
          <label>Buổi học<select className={input} name="bookingId"><option value="">Không gắn</option>{course.sessions.map((s, i) => <option key={s.bookingId} value={s.bookingId}>Buổi {i + 1} · {day(s.startsAt)}</option>)}</select></label>
          <label>Hạn nộp<input className={input} name="dueAt" type="datetime-local" /></label>
          {kind === "TEST" ? <label>Thời gian làm (phút)<input className={input} max={240} min={1} name="minutes" type="number" /></label> : null}
        </div>
        <label className="block">Yêu cầu<textarea className={`${input} min-h-20`} maxLength={5000} name="instructions" /></label>
        <fieldset>
          <legend>Câu hỏi từ ngân hàng ({chosen.length} đã chọn)</legend>
          {bank.data?.length ? (
            <div className="mt-1 max-h-48 space-y-1 overflow-y-auto font-normal">
              {bank.data.map((q) => (
                <label className="flex items-start gap-2" key={q.id}>
                  <input checked={chosen.includes(q.id)} className="mt-1" onChange={(e) => setChosen(e.target.checked ? [...chosen, q.id] : chosen.filter((item) => item !== q.id))} type="checkbox" />
                  <span className="min-w-0 break-words">{q.prompt} <span className={muted}>({q.type === "CHOICE" ? "trắc nghiệm" : "tự luận"}, {q.points} điểm)</span></span>
                </label>
              ))}
            </div>
          ) : (
            <p className={`${muted} font-normal`}>Chưa có câu hỏi. <Link className={link} href="/tutor/questions">Thêm vào ngân hàng</Link></p>
          )}
        </fieldset>
        <Button disabled={busy || (kind === "TEST" && !chosen.length)} type="submit">Giao bài</Button>
      </form>
    </details>
  );
}

function Files({ course, act, busy }: Props) {
  const tutor = course.role === "TUTOR";
  return (
    <Card className="space-y-3">
      <h2 className="text-lg font-semibold">Tài liệu{tutor ? " và giáo án" : ""}</h2>
      <FileList files={course.files} onRemove={tutor ? (linkId) => void act(() => send(`/learning-files/${linkId}`, "DELETE")) : undefined} />
      {tutor && course.state === "ACTIVE" ? (
        <form
          className="flex flex-wrap items-end gap-2 text-sm font-medium"
          onSubmit={submit(act, (form) => {
            const data = new FormData(form);
            return uploadFile(course.id, data.get("file") as File, { kind: data.get("kind") as FileKind, bookingId: String(data.get("bookingId") || "") || undefined });
          })}
        >
          <label>Loại<select className={input} name="kind"><option value="MATERIAL">Tài liệu cho học viên</option><option value="LESSON_PLAN">Giáo án (chỉ gia sư)</option></select></label>
          <label>Buổi<select className={input} name="bookingId"><option value="">Cả chương trình</option>{course.sessions.map((s, i) => <option key={s.bookingId} value={s.bookingId}>Buổi {i + 1}</option>)}</select></label>
          <label className="min-w-0 basis-56">Tệp<input accept=".pdf,.doc,.docx,image/*" className={input} name="file" required type="file" /></label>
          <Button disabled={busy} type="submit" variant="outline">Tải lên</Button>
        </form>
      ) : null}
    </Card>
  );
}

function Support({ course, act, busy }: Props) {
  if (course.role === "FOLLOWER") return null;
  return (
    <Card className="space-y-3">
      <h2 className="text-lg font-semibold">Khiếu nại về chương trình và học phí</h2>
      {course.disputes.map((item) => (
        <div className="text-sm" key={item.id}>
          <p className="break-words">{item.message}</p>
          <p className={muted}>{item.resolution ? `Trả lời: ${item.resolution}` : "Đang chờ quản trị viên xử lý."}</p>
        </div>
      ))}
      <form className="space-y-2" onSubmit={submit(act, (form) => send(`/enrollments/${course.id}/disputes`, "POST", { message: text(form, "message") }))}>
        <textarea aria-label="Nội dung khiếu nại" className={`${input} min-h-20`} maxLength={2000} minLength={10} name="message" placeholder="Mô tả vấn đề (ít nhất 10 ký tự)" required />
        <Button disabled={busy} size="sm" type="submit" variant="outline">Gửi</Button>
      </form>
    </Card>
  );
}

/** The workspace of one course: the learner acts, a follower reads, the tutor teaches. */
export function CourseScreen({ id, role }: { id: string; role: "tutor" | "student" }) {
  const { data, error, busy, act } = useResource<CourseDetail>(`/enrollments/${id}`);

  return (
    <RoleDashboardShell active="programs" role={role}>
      <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-6">
        <Loaded data={data} error={error}>
          {(course) => {
            const { stats, program } = course;
            const props = { course, act, busy };
            return (
              <>
                <PageHeader
                  actions={<Badge tone={COURSE_STATE[course.state].tone}>{COURSE_STATE[course.state].label}</Badge>}
                  description={`${program.subject ?? "Chưa rõ môn"} · Gia sư ${program.tutorName} · Người học ${program.learnerName} · ${scheduleText(program.weekdays, program.startTime)}, ${program.sessionMinutes} phút/buổi`}
                  title={program.title}
                />
                <section aria-label="Số liệu" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <MetricCard icon="event_available" label={`Buổi đã học · còn ${stats.upcoming}`} tone="success" value={`${stats.completed}/${stats.total}`} />
                  <MetricCard icon="schedule" label="Thời gian học ghi nhận" tone="info" value={`${Math.floor(stats.studyMinutes / 60)} giờ ${stats.studyMinutes % 60} phút`} />
                  <MetricCard icon="route" label="Chủ đề đã dạy" tone="neutral" value={`${stats.topicsCovered}/${stats.topicsTotal}`} />
                  <MetricCard icon="grading" label={`Điểm trung bình · ${stats.graded}/${stats.assignments} bài đã chấm`} tone="warning" value={stats.averagePercent === null ? "—" : `${stats.averagePercent}%`} />
                </section>
                {stats.forfeited || stats.refunded ? <p className={muted}>{stats.forfeited} buổi huỷ muộn vẫn tính phí · {stats.refunded} buổi đã hoàn tiền.</p> : null}
                <Card className="text-sm">
                  <p className="whitespace-pre-wrap break-words">{program.description}</p>
                  <p className="mt-2 whitespace-pre-wrap break-words"><span className="font-medium">Mục tiêu chương trình:</span> {program.objectives}</p>
                </Card>
                <Money {...props} />
                <Path {...props} />
                <Work {...props} />
                <Files {...props} />
                <Card>
                  <h2 className="text-lg font-semibold">Lịch buổi học</h2>
                  {course.sessions.length ? (
                    <ul className="mt-2 divide-y divide-[var(--outline-variant)] text-sm">
                      {course.sessions.map((session, index) => <SessionRow {...props} index={index} key={session.bookingId} session={session} />)}
                    </ul>
                  ) : (
                    <p className={`${muted} mt-2`}>Lịch được tạo sau khi thanh toán.</p>
                  )}
                </Card>
                {course.comments.length ? (
                  <Card>
                    <h2 className="text-lg font-semibold">Nhận xét của gia sư</h2>
                    <ul className="mt-2 space-y-2 text-sm">
                      {course.comments.map((item) => <li className="break-words" key={item.bookingId}>{day(item.date)}: {item.text}</li>)}
                    </ul>
                  </Card>
                ) : null}
                <Support {...props} />
              </>
            );
          }}
        </Loaded>
      </div>
    </RoleDashboardShell>
  );
}
