"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { RoleDashboardShell } from "@/components/layouts/role-dashboard-shell";
import { Button, Card, FeedbackState, Icon, Skeleton, StatusBadge, StatusTone } from "@/components/ui";
import { getAccessToken } from "@/lib/auth-storage";
import {
  ApiError,
  completeRecording,
  deleteRecording,
  formatClock,
  formatSize,
  getLesson,
  getParts,
  getTranscript,
  grantConsent,
  JOB_ERRORS,
  JobStatus,
  Lesson,
  lessonAction,
  LessonRecording,
  recordingAudioUrl,
  retryTranscript,
  revokeConsent,
  Transcript,
} from "@/lib/lesson-api";
import { formatSession } from "@/lib/learning-api";
import { useHasMounted } from "@/lib/use-has-mounted";
import { LessonRecorder } from "./lesson-recorder";

type Tone = { label: string; tone: StatusTone };

const BOOKING: Record<Lesson["booking"]["status"], Tone> = {
  PENDING: { label: "Chờ gia sư xác nhận", tone: "warning" },
  CONFIRMED: { label: "Đã xác nhận", tone: "info" },
  CANCELLED: { label: "Đã hủy", tone: "danger" },
  COMPLETED: { label: "Đã hoàn thành", tone: "success" },
};
const PAYMENT: Record<string, Tone> = {
  PENDING: { label: "Chờ thanh toán", tone: "warning" },
  PAID: { label: "Đã thanh toán", tone: "success" },
  FAILED: { label: "Thanh toán lỗi", tone: "danger" },
  CANCELLED: { label: "Thanh toán đã hủy", tone: "neutral" },
  REFUNDED: { label: "Đã hoàn tiền", tone: "neutral" },
};
const SESSION: Record<Lesson["session"]["state"], Tone> = {
  NOT_STARTED: { label: "Chưa bắt đầu", tone: "neutral" },
  IN_PROGRESS: { label: "Đang diễn ra", tone: "success" },
  ENDED: { label: "Đã kết thúc", tone: "info" },
};
const JOB: Record<JobStatus, Tone> = {
  QUEUED: { label: "Chờ xử lý", tone: "info" },
  PROCESSING: { label: "Đang chép lời", tone: "warning" },
  COMPLETED: { label: "Đã có bản chép lời", tone: "success" },
  FAILED: { label: "Chép lời lỗi", tone: "danger" },
  CANCELLED: { label: "Đã huỷ chép lời", tone: "neutral" },
};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Đã có lỗi xảy ra.");

function TranscriptPanel({ recording }: { recording: LessonRecording }) {
  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [error, setError] = useState("");
  const audio = useRef<HTMLAudioElement>(null);
  const version = `${recording.job?.status}-${Math.floor((recording.job?.progressSeconds ?? 0) / 30)}`;

  useEffect(() => {
    getTranscript(recording.id).then(setTranscript).catch((e) => setError(messageOf(e)));
  }, [recording.id, version]);

  function seek(seconds: number) {
    if (!audio.current) return;
    audio.current.currentTime = seconds;
    void audio.current.play().catch(() => undefined);
  }

  return (
    <div className="mt-3 border-t border-[var(--outline-variant)] pt-3">
      {recording.audioAvailable ? (
        <audio className="w-full" controls crossOrigin="use-credentials" preload="metadata" ref={audio} src={recordingAudioUrl(recording.id)} />
      ) : (
        <p className="text-sm text-[var(--on-surface-variant)]">Âm thanh đã hết hạn lưu, chỉ còn bản chép lời.</p>
      )}
      {recording.markers.length ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">Đoạn đã đánh dấu:</span>
          {recording.markers.map((mark) => (
            <Button key={mark} onClick={() => seek(mark)} size="sm" variant="secondary">{formatClock(mark)}</Button>
          ))}
        </div>
      ) : null}
      {error ? <p className="mt-2 text-sm text-[var(--error)]">{error}</p> : null}
      {transcript?.segments.length ? (
        <>
          <p className="mt-3 text-xs text-[var(--on-surface-variant)]">
            Bản chép lời do máy tạo, có thể sai. Bấm mốc thời gian để nghe lại. Đoạn gạch chân chấm là đoạn máy không chắc.
          </p>
          <ol className="mt-2 max-h-96 space-y-2 overflow-y-auto pr-1">
            {transcript.segments.map((segment) => (
              <li className="flex gap-3 text-sm" key={segment.startMs}>
                <button
                  className="h-fit shrink-0 rounded font-medium tabular-nums text-[var(--primary)] hover:underline focus-visible:shadow-[var(--focus-ring)]"
                  onClick={() => seek(segment.startMs / 1000)}
                  type="button"
                >
                  {formatClock(segment.startMs / 1000)}
                </button>
                <span className={`min-w-0 ${segment.lowConfidence ? "underline decoration-dotted underline-offset-4" : ""}`}>{segment.text}</span>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p className="mt-3 text-sm text-[var(--on-surface-variant)]">Chưa có nội dung chép lời.</p>
      )}
    </div>
  );
}

export function LessonScreen({ bookingId }: { bookingId: string }) {
  const hasMounted = useHasMounted();
  const router = useRouter();
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(() => {
    getLesson(bookingId)
      .then((value) => {
        setLesson(value);
        setError((current) => (current === "Mất kết nối tới máy chủ." ? "" : current));
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) router.replace(`/auth/login?next=/bookings/${bookingId}/session`);
        else setError(messageOf(e));
      });
  }, [bookingId, router]);

  useEffect(() => {
    if (!hasMounted) return;
    if (!getAccessToken()) {
      router.replace(`/auth/login?next=/bookings/${bookingId}/session`);
      return;
    }
    load();
    // Consent, attendance and job progress change from the other side too.
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [hasMounted, load, bookingId, router]);

  async function act(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      load();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function finishSaved(recording: LessonRecording) {
    const { parts } = await getParts(recording.id);
    let count = 0;
    while (parts[count]?.index === count) count += 1;
    if (!count || count !== parts.length) throw new Error("Bản ghi thiếu phần ở giữa nên không ghép được. Bạn có thể xoá nó.");
    await completeRecording(recording.id, count, []);
  }

  const role = lesson?.viewer === "TUTOR" ? "tutor" : "student";

  // Not inside the dashboard shell yet: it sends the wrong role elsewhere,
  // and the role is only known once the lesson has loaded.
  if (!lesson) {
    return (
      <main className="mx-auto w-full max-w-3xl p-5">
        {error ? (
          <>
            <FeedbackState description={error} title="Không mở được buổi học" />
            <Link className="mt-3 inline-block text-sm font-medium text-[var(--primary)]" href="/bookings">Về lịch học</Link>
          </>
        ) : (
          <Skeleton className="h-64 w-full" />
        )}
      </main>
    );
  }

  const { booking, session, consent } = lesson;
  const follower = lesson.viewer === "FOLLOWER";
  const facts: Array<[string, string]> = [
    ["Môn học", booking.subject ?? "Chưa chọn"],
    ["Gia sư", booking.tutorName],
    ["Học viên", booking.learnerName],
    ["Thời gian dự kiến", formatSession(booking.startsAt, booking.endsAt)],
    ["Bắt đầu thực tế", session.startedAt ? formatSession(session.startedAt) : "—"],
    ["Kết thúc thực tế", session.endedAt ? formatSession(session.endedAt) : "—"],
    ["Học viên điểm danh", session.learnerJoinedAt ? formatSession(session.learnerJoinedAt) : "Chưa"],
  ];

  return (
    <RoleDashboardShell active="bookings" role={role}>
      <div className="flex min-w-0 flex-col gap-5 pb-24 lg:pb-0">
        <header>
          <Link className="inline-flex items-center gap-1 text-sm font-medium text-[var(--primary)]" href={`/bookings/${bookingId}`}>
            <Icon name="arrow_back" /> Chi tiết lịch đặt
          </Link>
          <h1 className="mt-2 text-2xl font-bold">Buổi học {booking.subject ?? ""}</h1>
          <div className="mt-2 flex flex-wrap gap-2">
            <StatusBadge tone={BOOKING[booking.status].tone}>Lịch: {BOOKING[booking.status].label}</StatusBadge>
            {booking.paymentStatus ? (
              <StatusBadge tone={PAYMENT[booking.paymentStatus].tone}>{PAYMENT[booking.paymentStatus].label}</StatusBadge>
            ) : null}
            <StatusBadge tone={SESSION[session.state].tone}>Buổi học: {SESSION[session.state].label}</StatusBadge>
          </div>
        </header>

        {error ? <p className="text-sm font-medium text-[var(--error)]" role="alert">{error}</p> : null}
        {lesson.recording.liveNow ? (
          <p className="flex items-center gap-2 rounded-xl border-2 border-[var(--error)] p-3 font-semibold text-[var(--error)]" role="status">
            <span className="h-3 w-3 animate-pulse rounded-full bg-current" /> Buổi học đang được ghi âm
          </p>
        ) : null}

        {session.state !== "NOT_STARTED" ? (
          <Link className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-[var(--primary)] hover:underline" href={`/bookings/${bookingId}/record`}>
            <Icon name="menu_book" /> Hồ sơ bài giảng và nhật ký buổi học
          </Link>
        ) : null}

        <Card>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {facts.map(([label, value]) => (
              <div className="min-w-0" key={label}>
                <dt className="text-xs text-[var(--on-surface-variant)]">{label}</dt>
                <dd className="mt-0.5 text-sm font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {lesson.viewer === "TUTOR" && session.state === "NOT_STARTED" ? (
              <Button disabled={!session.canStart} isLoading={busy} onClick={() => void act(() => lessonAction(bookingId, "start"))}>
                Bắt đầu buổi học
              </Button>
            ) : null}
            {session.canEnd ? (
              <Button
                isLoading={busy}
                onClick={() => {
                  if (window.confirm("Kết thúc buổi học? Bản ghi đang chạy sẽ dừng.")) void act(() => lessonAction(bookingId, "end"));
                }}
                variant="outline"
              >
                Kết thúc buổi học
              </Button>
            ) : null}
            {session.canJoin ? (
              <Button isLoading={busy} onClick={() => void act(() => lessonAction(bookingId, "join"))} variant="success">
                Điểm danh tham gia
              </Button>
            ) : null}
            {session.state === "NOT_STARTED" && session.startBlockedReason ? (
              <span className="text-sm text-[var(--on-surface-variant)]">{session.startBlockedReason}</span>
            ) : null}
          </div>
        </Card>

        {follower ? (
          <Card>
            <p className="text-sm text-[var(--on-surface-variant)]">
              Bạn đang theo dõi lịch học này. Bản ghi âm và bản chép lời chỉ dành cho gia sư, học viên và người giám hộ.
            </p>
          </Card>
        ) : (
          <>
            <Card>
              <h2 className="text-lg font-semibold">Đồng ý ghi âm</h2>
              <div className="mt-2 flex flex-wrap gap-2">
                <StatusBadge tone={consent.tutor ? "success" : "neutral"}>Gia sư: {consent.tutor ? "Đã đồng ý" : "Chưa đồng ý"}</StatusBadge>
                <StatusBadge tone={consent.learner ? "success" : "neutral"}>Phía học viên: {consent.learner ? "Đã đồng ý" : "Chưa đồng ý"}</StatusBadge>
              </div>
              {consent.mine ? (
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <span className="text-sm text-[var(--on-surface-variant)]">Bạn đã đồng ý. Có thể rút bất cứ lúc nào.</span>
                  <Button
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm("Rút đồng ý? Việc ghi âm, tải lên và chép lời đang chạy sẽ dừng ngay. Bản ghi đã lưu vẫn còn cho đến khi bạn xoá.")) {
                        void act(() => revokeConsent(bookingId));
                      }
                    }}
                    size="sm"
                    variant="danger"
                  >
                    Rút đồng ý
                  </Button>
                </div>
              ) : booking.status !== "CANCELLED" ? (
                <div className="mt-3">
                  <label className="flex items-start gap-2 text-sm">
                    <input checked={agreed} className="mt-1" onChange={(e) => setAgreed(e.target.checked)} type="checkbox" />
                    <span>
                      Tôi đồng ý ghi âm buổi học này. Âm thanh được chép thành văn bản ngay trên máy chủ TutorConnect, không gửi ra ngoài. Việc gửi bản chép lời cho dịch vụ AI để tóm tắt là một lựa chọn riêng, được hỏi ở hồ sơ bài giảng.{" "}
                      <a className="underline" href="/privacy" target="_blank" rel="noreferrer">Đọc chính sách lưu trữ và xoá dữ liệu</a>
                      Gia sư, học viên và người giám hộ được nghe và đọc; quản trị viên chỉ thấy thông tin vận hành. Âm thanh tự xoá sau {lesson.recording.retentionDays} ngày,
                      bản chép lời được giữ đến khi bạn hoặc người trong buổi học xoá.
                    </span>
                  </label>
                  <Button className="mt-3" disabled={!agreed} isLoading={busy} onClick={() => void act(() => grantConsent(bookingId, consent.termsVersion))}>
                    Đồng ý ghi âm
                  </Button>
                </div>
              ) : null}
            </Card>

            <LessonRecorder lesson={lesson} onChanged={load} />

            {lesson.session.state === "IN_PROGRESS" && booking.teachingMode !== "OFFLINE" ? (
              <p className="text-sm text-[var(--on-surface-variant)]">
                Học trực tuyến: trình ghi chỉ thu micro của thiết bị này. Nếu bạn đeo tai nghe, tiếng của người kia sẽ không được ghi; hãy mở loa ngoài,
                hoặc ghi bằng phần mềm họp rồi tải tệp lên.
              </p>
            ) : null}

            <Card>
              <h2 className="text-lg font-semibold">Bản ghi ({lesson.recordings.length})</h2>
              {lesson.recordings.length ? (
                <ul className="mt-3 divide-y divide-[var(--outline-variant)]">
                  {lesson.recordings.map((recording) => {
                    const job = recording.job;
                    const percent = job && recording.durationSeconds ? Math.min(99, Math.round((job.progressSeconds / recording.durationSeconds) * 100)) : 0;
                    return (
                      <li className="py-3 first:pt-0 last:pb-0" key={recording.id}>
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="min-w-0 flex-1 basis-56">
                            <p className="break-words text-sm font-semibold">{recording.fileName ?? (recording.source === "LIVE" ? "Ghi âm trực tiếp" : "Tệp tải lên")}</p>
                            <p className="text-xs text-[var(--on-surface-variant)]">
                              {recording.createdByName} · {new Date(recording.createdAt).toLocaleString("vi-VN")}
                              {recording.durationSeconds ? ` · ${formatClock(recording.durationSeconds)}` : ""}
                              {recording.sizeBytes ? ` · ${formatSize(recording.sizeBytes)}` : ""}
                            </p>
                          </div>
                          {recording.status === "UPLOADING" ? (
                            <StatusBadge tone="warning">Chưa tải xong</StatusBadge>
                          ) : job ? (
                            <StatusBadge tone={JOB[job.status].tone}>
                              {JOB[job.status].label}{job.status === "PROCESSING" && percent ? ` ${percent}%` : ""}
                            </StatusBadge>
                          ) : null}
                          {recording.status === "UPLOADING" && recording.mine ? (
                            <Button disabled={busy} onClick={() => void act(() => finishSaved(recording))} size="sm" variant="outline">
                              Chốt phần đã lưu
                            </Button>
                          ) : null}
                          {job && (job.status === "FAILED" || job.status === "CANCELLED") && recording.audioAvailable ? (
                            <Button disabled={busy} onClick={() => void act(() => retryTranscript(recording.id))} size="sm" variant="outline">Thử lại</Button>
                          ) : null}
                          {recording.status === "UPLOADED" ? (
                            <Button aria-expanded={open === recording.id} onClick={() => setOpen(open === recording.id ? null : recording.id)} size="sm" variant="secondary">
                              {open === recording.id ? "Đóng" : "Nghe & đọc"}
                            </Button>
                          ) : null}
                          <Button
                            aria-label="Xoá bản ghi"
                            disabled={busy}
                            onClick={() => {
                              if (window.confirm("Xoá vĩnh viễn âm thanh và bản chép lời của bản ghi này?")) void act(() => deleteRecording(recording.id));
                            }}
                            size="icon"
                            variant="ghost"
                          >
                            <Icon name="delete" />
                          </Button>
                        </div>
                        {job?.errorCode && job.status !== "COMPLETED" ? (
                          <p className="mt-1 text-xs text-[var(--error)]">{JOB_ERRORS[job.errorCode] ?? "Không chép lời được."}</p>
                        ) : null}
                        {job && (job.status === "QUEUED" || job.status === "PROCESSING") ? (
                          <p className="mt-1 text-xs text-[var(--on-surface-variant)]">Máy chủ đã nhận đủ bản ghi. Bạn có thể rời trang, hệ thống sẽ thông báo khi xong.</p>
                        ) : null}
                        {open === recording.id ? <TranscriptPanel recording={recording} /> : null}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-[var(--on-surface-variant)]">Chưa có bản ghi nào.</p>
              )}
            </Card>
          </>
        )}
      </div>
    </RoleDashboardShell>
  );
}
