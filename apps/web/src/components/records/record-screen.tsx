"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { RoleDashboardShell } from "@/components/layouts/role-dashboard-shell";
import { Button, Card, FeedbackState, Icon, Skeleton, StatusBadge } from "@/components/ui";
import { getAccessToken } from "@/lib/auth-storage";
import { ApiError, formatClock, recordingAudioUrl } from "@/lib/lesson-api";
import {
  getRecord,
  publishReport,
  RecordView,
  ReportItem,
  requestSummary,
  saveNote,
  saveReport,
  setAiConsent,
  SUMMARY_ERRORS,
} from "@/lib/record-api";
import { download, print, toMarkdown } from "@/lib/record-export";
import { useHasMounted } from "@/lib/use-has-mounted";
import { ReportEditor, ReportStatus, ReportView } from "./report-panel";
import { fold, SegmentRow } from "./transcript";

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Đã có lỗi xảy ra.");

function Notes({ bookingId, initial, onError }: { bookingId: string; initial: string; onError: (e: unknown) => void }) {
  const [text, setText] = useState(initial);
  const [saved, setSaved] = useState(initial);
  return (
    <Card>
      <h2 className="text-lg font-semibold">Ghi chú của riêng bạn</h2>
      <p className="text-xs text-[var(--on-surface-variant)]">Người khác trong buổi học không đọc được.</p>
      <textarea
        aria-label="Ghi chú cá nhân"
        className="mt-2 w-full rounded-[var(--radius-md)] border border-[var(--outline-variant)] px-3 py-2 text-sm"
        maxLength={10000}
        onChange={(e) => setText(e.target.value)}
        rows={5}
        value={text}
      />
      <div className="mt-2 flex items-center gap-3">
        <Button
          disabled={text === saved}
          onClick={() => void saveNote(bookingId, text).then(() => setSaved(text)).catch(onError)}
          size="sm"
        >
          Lưu ghi chú
        </Button>
        {text === saved && saved ? <span className="text-xs text-[var(--on-surface-variant)]" role="status">Đã lưu</span> : null}
      </div>
    </Card>
  );
}

export function RecordScreen({ bookingId }: { bookingId: string }) {
  const hasMounted = useHasMounted();
  const router = useRouter();
  const [record, setRecord] = useState<RecordView | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState("");
  const [onlyMarked, setOnlyMarked] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [withTranscript, setWithTranscript] = useState(false);
  const players = useRef(new Map<string, HTMLAudioElement>());

  const load = useCallback(() => {
    getRecord(bookingId)
      .then((value) => {
        setRecord(value);
        setError((current) => (current === "Mất kết nối tới máy chủ." ? "" : current));
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) router.replace(`/auth/login?next=/bookings/${bookingId}/record`);
        else setError(messageOf(e));
      });
  }, [bookingId, router]);

  // Poll only while something is still being produced.
  const pending =
    record?.ai?.job?.status === "QUEUED" ||
    record?.ai?.job?.status === "PROCESSING" ||
    record?.recordings.some((item) => item.status === "QUEUED" || item.status === "PROCESSING");

  useEffect(() => {
    if (!hasMounted) return;
    if (!getAccessToken()) {
      router.replace(`/auth/login?next=/bookings/${bookingId}/record`);
      return;
    }
    load();
  }, [hasMounted, load, bookingId, router]);

  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [pending, load]);

  const fail = useCallback((e: unknown) => setError(messageOf(e)), []);

  async function act(action: () => Promise<RecordView>) {
    setBusy(true);
    setError("");
    try {
      setRecord(await action());
      return true;
    } catch (e) {
      fail(e);
      return false;
    } finally {
      setBusy(false);
    }
  }

  function seek(recordingId: string, seconds: number, segmentId: string | null) {
    const player = players.current.get(recordingId);
    if (player) {
      player.currentTime = seconds;
      void player.play().catch(() => undefined);
    }
    setActive(segmentId);
  }

  function jump(item: ReportItem) {
    if (!item.recordingId || item.at === null) return;
    setQuery("");
    setOnlyMarked(false);
    seek(item.recordingId, item.at, item.segmentId);
    // After the filters are cleared the line is on the page again.
    setTimeout(() => document.getElementById(`segment-${item.segmentId}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 50);
  }

  if (!record) {
    return (
      <main className="mx-auto w-full max-w-3xl p-5">
        {error ? (
          <>
            <FeedbackState description={error} title="Không mở được hồ sơ bài giảng" />
            <Link className="mt-3 inline-block text-sm font-medium text-[var(--primary)]" href="/bookings">Về lịch học</Link>
          </>
        ) : (
          <Skeleton className="h-64 w-full" />
        )}
      </main>
    );
  }

  const { lesson, report, ai } = record;
  const tutor = record.viewer === "TUTOR";
  const content = tutor ? report.draft : report.published;
  const needle = fold(query.trim());
  const shown = record.recordings.map((recording) => ({
    ...recording,
    shown: recording.segments.filter((segment) => (!onlyMarked || segment.highlighted) && (!needle || fold(segment.text).includes(needle))),
  }));
  const matches = shown.reduce((sum, item) => sum + item.shown.length, 0);
  const hasTranscript = record.recordings.some((item) => item.segments.length);
  const exported = () => toMarkdown(record, content, tutor && (!report.publishedAt || report.unpublishedChanges), withTranscript);
  const summarising = ai?.job?.status === "QUEUED" || ai?.job?.status === "PROCESSING";

  return (
    <RoleDashboardShell active="library" role={tutor ? "tutor" : "student"}>
      <div className="flex min-w-0 flex-col gap-5 pb-24 lg:pb-0">
        <header>
          <Link className="inline-flex items-center gap-1 text-sm font-medium text-[var(--primary)]" href={`/bookings/${bookingId}/session`}>
            <Icon name="arrow_back" /> Trang buổi học
          </Link>
          <h1 className="mt-2 text-2xl font-bold">Hồ sơ bài giảng {lesson.subject ?? ""}</h1>
          <p className="mt-1 text-sm text-[var(--on-surface-variant)]">
            {new Date(lesson.startedAt ?? lesson.startsAt).toLocaleString("vi-VN")}
            {lesson.durationMinutes === null ? "" : ` · ${lesson.durationMinutes} phút`} · Gia sư {lesson.tutorName} · Học viên {lesson.learnerName}
          </p>
        </header>

        {error ? <p className="text-sm font-medium text-[var(--error)]" role="alert">{error}</p> : null}

        {ai ? (
          <Card>
            <h2 className="text-lg font-semibold">Tổng hợp bằng AI</h2>
            <p className="mt-1 text-sm text-[var(--on-surface-variant)]">
              Khi cả hai bên đồng ý, bản chép lời (đã che số điện thoại và email, không kèm âm thanh) được gửi tới Claude API của Anthropic để soạn bản tóm tắt.
              Gia sư kiểm tra rồi mới công bố.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <StatusBadge tone={ai.tutorAgreed ? "success" : "neutral"}>Gia sư: {ai.tutorAgreed ? "Đã đồng ý" : "Chưa đồng ý"}</StatusBadge>
              <StatusBadge tone={ai.learnerAgreed ? "success" : "neutral"}>Phía học viên: {ai.learnerAgreed ? "Đã đồng ý" : "Chưa đồng ý"}</StatusBadge>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {ai.canAgree ? (
                <Button disabled={busy} onClick={() => void act(() => setAiConsent(bookingId, true))} size="sm">Đồng ý gửi bản chép lời cho AI</Button>
              ) : null}
              {ai.mine ? (
                <Button disabled={busy} onClick={() => void act(() => setAiConsent(bookingId, false))} size="sm" variant="outline">Rút đồng ý dùng AI</Button>
              ) : null}
              {ai.needsRecordingConsent ? (
                <span className="text-sm text-[var(--on-surface-variant)]">
                  Hãy <Link className="font-medium text-[var(--primary)]" href={`/bookings/${bookingId}/session`}>đồng ý ghi âm</Link> trước.
                </span>
              ) : null}
              {tutor && ai.tutorAgreed && ai.learnerAgreed && ai.enabled && hasTranscript ? (
                <Button disabled={busy || summarising} onClick={() => void act(() => requestSummary(bookingId))} size="sm" variant="secondary">
                  {report.aiGenerated ? "Tổng hợp lại" : "Tổng hợp ngay"}
                </Button>
              ) : null}
            </div>
            {summarising ? <p className="mt-2 text-sm" role="status">Đang tổng hợp. Bạn có thể rời trang.</p> : null}
            {ai.job && (ai.job.status === "FAILED" || ai.job.status === "CANCELLED") ? (
              <p className="mt-2 text-sm text-[var(--error)]">{SUMMARY_ERRORS[ai.job.errorCode ?? "failed"] ?? "Không tóm tắt được."}</p>
            ) : null}
          </Card>
        ) : null}

        <Card>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex-1 text-lg font-semibold">Nhật ký buổi học</h2>
            {tutor && lesson.startedAt ? <ReportStatus publishedAt={report.publishedAt} unpublished={report.unpublishedChanges} /> : null}
          </div>
          {report.aiGenerated && tutor ? (
            <p className="mt-1 text-xs text-[var(--on-surface-variant)]">
              Nội dung do AI soạn từ bản chép lời, có thể sai. Hãy bấm “Nghe lại” để đối chiếu trước khi công bố.
            </p>
          ) : null}
          <div className="mt-3">
            {editing && report.draft ? (
              <ReportEditor
                busy={busy}
                content={report.draft}
                onCancel={() => setEditing(false)}
                onSave={(value) => void act(() => saveReport(bookingId, value)).then((ok) => ok && setEditing(false))}
              />
            ) : content ? (
              <ReportView content={content} onJump={jump} />
            ) : (
              <p className="text-sm text-[var(--on-surface-variant)]">Gia sư chưa công bố nhật ký của buổi này.</p>
            )}
          </div>
          {tutor && !editing && lesson.startedAt ? (
            <div className="mt-4 flex flex-wrap gap-2">
              <Button onClick={() => setEditing(true)} variant="outline">Sửa nội dung</Button>
              <Button
                disabled={busy || (!!report.publishedAt && !report.unpublishedChanges)}
                onClick={() => {
                  if (window.confirm("Bạn đã kiểm tra nội dung? Sau khi công bố, học viên sẽ xem được.")) void act(() => publishReport(bookingId));
                }}
              >
                Xác nhận và công bố
              </Button>
            </div>
          ) : null}
        </Card>

        {record.canReadRecords ? (
          <Card>
            <h2 className="text-lg font-semibold">Bản ghi và bản chép lời</h2>
            {hasTranscript ? (
              <>
                <p className="mt-1 text-xs text-[var(--on-surface-variant)]">Bản chép lời do máy tạo, có thể sai. Bấm vào câu để nghe lại đoạn đó.</p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <input
                    aria-label="Tìm trong bài giảng"
                    className="h-10 min-w-0 flex-1 basis-56 rounded-[var(--radius-md)] border border-[var(--outline-variant)] px-3 text-sm"
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Tìm trong bài giảng"
                    type="search"
                    value={query}
                  />
                  <label className="flex items-center gap-2 text-sm">
                    <input checked={onlyMarked} onChange={(e) => setOnlyMarked(e.target.checked)} type="checkbox" /> Chỉ đoạn đã đánh dấu
                  </label>
                  {needle || onlyMarked ? <span className="text-sm text-[var(--on-surface-variant)]" role="status">{matches} đoạn</span> : null}
                </div>
              </>
            ) : null}
            {shown.length ? (
              shown.map((recording, index) => (
                <section className="mt-4" key={recording.id}>
                  <h3 className="text-sm font-semibold">
                    Bản ghi {index + 1}
                    {recording.durationSeconds ? ` · ${formatClock(recording.durationSeconds)}` : ""}
                  </h3>
                  {recording.audioAvailable ? (
                    <audio
                      className="mt-2 w-full"
                      controls
                      crossOrigin="use-credentials"
                      preload="metadata"
                      ref={(node) => {
                        if (node) players.current.set(recording.id, node);
                        else players.current.delete(recording.id);
                      }}
                      src={recordingAudioUrl(recording.id)}
                    />
                  ) : (
                    <p className="mt-1 text-sm text-[var(--on-surface-variant)]">Âm thanh đã hết hạn lưu, chỉ còn bản chép lời.</p>
                  )}
                  {recording.markers.length ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                      <span>Mốc đánh dấu khi ghi:</span>
                      {recording.markers.map((mark) => (
                        <Button key={mark} onClick={() => seek(recording.id, mark, null)} size="sm" variant="secondary">{formatClock(mark)}</Button>
                      ))}
                    </div>
                  ) : null}
                  {recording.shown.length ? (
                    <ol className="mt-2 max-h-[28rem] space-y-1 overflow-y-auto pr-1">
                      {recording.shown.map((segment) => (
                        <SegmentRow
                          active={active === segment.id}
                          canEdit={tutor}
                          canHighlight={record.viewer !== "FOLLOWER"}
                          key={segment.id}
                          onChanged={load}
                          onError={fail}
                          onSeek={() => seek(recording.id, segment.startMs / 1000, segment.id)}
                          segment={segment}
                        />
                      ))}
                    </ol>
                  ) : (
                    <p className="mt-2 text-sm text-[var(--on-surface-variant)]">
                      {recording.segments.length ? "Không có đoạn khớp." : "Chưa có bản chép lời."}
                    </p>
                  )}
                </section>
              ))
            ) : (
              <p className="mt-2 text-sm text-[var(--on-surface-variant)]">Chưa có bản ghi nào.</p>
            )}
          </Card>
        ) : null}

        {record.note !== null && lesson.startedAt ? <Notes bookingId={bookingId} initial={record.note} onError={fail} /> : null}

        {content ? (
          <Card>
            <h2 className="text-lg font-semibold">Sao chép và xuất tài liệu</h2>
            {record.canReadRecords ? (
              <label className="mt-2 flex items-center gap-2 text-sm">
                <input checked={withTranscript} onChange={(e) => setWithTranscript(e.target.checked)} type="checkbox" /> Kèm bản chép lời
              </label>
            ) : null}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                onClick={() => void navigator.clipboard.writeText(exported()).then(() => setNotice("Đã sao chép.")).catch(() => setNotice("Trình duyệt không cho sao chép."))}
                variant="outline"
              >
                Sao chép
              </Button>
              <Button onClick={() => download(`buoi-hoc-${(lesson.startedAt ?? lesson.startsAt).slice(0, 10)}.md`, exported())} variant="outline">Tải về (.md)</Button>
              <Button onClick={() => { if (!print(exported())) setNotice("Trình duyệt đã chặn cửa sổ in."); }} variant="outline">In hoặc lưu PDF</Button>
              {notice ? <span className="text-sm text-[var(--on-surface-variant)]" role="status">{notice}</span> : null}
            </div>
          </Card>
        ) : null}
      </div>
    </RoleDashboardShell>
  );
}
