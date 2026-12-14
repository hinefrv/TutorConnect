"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Card, Icon } from "@/components/ui";
import { createRecording, formatClock, formatSize, getParts, Lesson, putPart, completeRecording } from "@/lib/lesson-api";
import { discardEntry, finishEntry, isTransient, listEntries, OutboxEntry, saveEntry, savePart, sendPending } from "@/lib/recording-outbox";

/** A part is uploaded this often, which is also the most a crash can lose. */
const SLICE_MS = 10_000;
const UPLOAD_PART_BYTES = 4 * 1024 * 1024;
const MIME_TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus", "audio/webm"];

type Phase = "idle" | "starting" | "recording" | "paused" | "finishing";

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Đã có lỗi xảy ra.");

function Waveform({ stream, active }: { stream: MediaStream; active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    const levels: number[] = [];
    let frame = 0;
    let last = 0;

    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);
      const canvas = canvasRef.current;
      if (!canvas || time - last < 70) return;
      last = time;
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const value of samples) sum += ((value - 128) / 128) ** 2;
      levels.push(active ? Math.sqrt(sum / samples.length) : 0);
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      canvas.width = width;
      canvas.height = height;
      while (levels.length > width / 4) levels.shift();
      const brush = canvas.getContext("2d");
      if (!brush) return;
      brush.fillStyle = getComputedStyle(canvas).color;
      levels.forEach((level, i) => {
        const bar = Math.max(2, Math.min(height, level * height * 4));
        brush.fillRect(i * 4, (height - bar) / 2, 2, bar);
      });
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      void context.close();
    };
  }, [stream, active]);

  return <canvas aria-label="Sóng âm đang thu" className="h-16 w-full text-[var(--primary)]" ref={canvasRef} role="img" />;
}

export function LessonRecorder({ lesson, onChanged }: { lesson: Lesson; onChanged: () => void }) {
  const { bookingId, recording: rules } = lesson;
  const [phase, setPhase] = useState<Phase>("idle");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [markers, setMarkers] = useState<number[]>([]);
  const [sync, setSync] = useState<{ saved: number; sent: number; offline: boolean }>({ saved: 0, sent: 0, offline: false });
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [pending, setPending] = useState<OutboxEntry[]>([]);
  const [upload, setUpload] = useState<{ file: File; id?: string; done: number; total: number; failed?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const recorder = useRef<MediaRecorder | null>(null);
  const entry = useRef<OutboxEntry | null>(null);
  const writes = useRef<Promise<unknown>>(Promise.resolve());
  const sending = useRef(false);
  const clock = useRef({ total: 0, since: 0 });
  const stopping = useRef(false);

  const elapsed = () => clock.current.total + (clock.current.since ? (performance.now() - clock.current.since) / 1000 : 0);
  const reloadPending = useCallback(() => {
    void listEntries(bookingId)
      .then((items) => setPending(items.filter((item) => item.recordingId !== entry.current?.recordingId)))
      .catch(() => undefined);
  }, [bookingId]);

  useEffect(reloadPending, [reloadPending]);

  const stop = useCallback(() => {
    const active = recorder.current;
    if (!active || active.state === "inactive" || stopping.current) return;
    stopping.current = true;
    clock.current = { total: elapsed(), since: 0 };
    setPhase("finishing");
    active.stop();
  }, []);

  /** Pushes whatever is stored locally; a failure leaves it there for later. */
  const flush = useCallback(async () => {
    const current = entry.current;
    if (!current || sending.current) return;
    sending.current = true;
    try {
      await sendPending(current.recordingId);
      setSync((s) => ({ ...s, sent: current.partCount, offline: false }));
    } catch (failure) {
      if (isTransient(failure)) setSync((s) => ({ ...s, offline: true }));
      else {
        setError(`${messageOf(failure)} Đã dừng ghi âm.`);
        stop();
      }
    } finally {
      sending.current = false;
    }
  }, [stop]);

  useEffect(() => {
    if (phase !== "recording" && phase !== "paused") return;
    const timer = setInterval(() => {
      setSeconds(elapsed());
      if (elapsed() >= rules.maxMinutes * 60) {
        setWarning(`Đã đạt giới hạn ${rules.maxMinutes} phút, bản ghi được dừng tự động.`);
        stop();
      }
    }, 250);
    const retry = setInterval(() => void flush(), 5000);
    return () => {
      clearInterval(timer);
      clearInterval(retry);
    };
  }, [phase, rules.maxMinutes, stop, flush]);

  // The other side can withdraw consent or end the lesson while we record.
  const allowed = rules.canRecordLive;
  useEffect(() => {
    if (!allowed && (phase === "recording" || phase === "paused")) {
      setWarning("Buổi học đã kết thúc hoặc đồng ý ghi âm đã được rút, bản ghi được dừng.");
      stop();
    }
  }, [allowed, phase, stop]);

  useEffect(() => {
    if (phase === "idle") return;
    const beforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    const visibility = () => {
      if (document.visibilityState === "hidden") {
        setWarning("Bạn vừa rời màn hình này. Trên điện thoại, khoá màn hình hoặc chuyển ứng dụng có thể làm ngắt micro; hãy nghe lại để kiểm tra.");
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("visibilitychange", visibility);
    // Keeps a phone screen from sleeping, where the browser allows it.
    let lock: WakeLockSentinel | null = null;
    const keepAwake = () => void navigator.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => undefined);
    keepAwake();
    document.addEventListener("visibilitychange", keepAwake);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("visibilitychange", visibility);
      document.removeEventListener("visibilitychange", keepAwake);
      void lock?.release();
    };
  }, [phase]);

  // Leaving the page releases the microphone; captured audio stays in the outbox.
  useEffect(() => () => {
    const active = recorder.current;
    if (active && active.state !== "inactive") active.stop();
    active?.stream.getTracks().forEach((track) => track.stop());
  }, []);

  async function start() {
    setError("");
    setWarning("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Trình duyệt này không hỗ trợ ghi âm. Bạn có thể tải lên tệp ghi âm có sẵn.");
      return;
    }
    setPhase("starting");
    let media: MediaStream | null = null;
    try {
      // The browser's call filters would remove the other person's voice coming
      // out of the speakers, which is exactly what a lesson recording needs.
      media = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, noiseSuppression: false, echoCancellation: false, autoGainControl: true },
      });
      const mimeType = MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
      const created = await createRecording(bookingId, { source: "LIVE", mimeType: mimeType || "audio/webm" });
      const current: OutboxEntry = { recordingId: created.id, bookingId, partCount: 0, markers: [], seconds: 0, updatedAt: Date.now() };
      entry.current = current;
      await saveEntry(current);

      const active = new MediaRecorder(media, { mimeType: mimeType || undefined, audioBitsPerSecond: 32_000 });
      recorder.current = active;
      stopping.current = false;
      active.ondataavailable = (event) => {
        if (!event.data.size) return;
        const index = current.partCount;
        current.partCount += 1;
        current.seconds = elapsed();
        writes.current = writes.current
          .then(() => savePart(current.recordingId, index, event.data))
          .then(() => saveEntry(current))
          .then(() => {
            setSync((s) => ({ ...s, saved: current.partCount }));
            return flush();
          })
          .catch(() => setError("Trình duyệt không lưu được âm thanh (có thể đã đầy bộ nhớ)."));
      };
      active.onstop = () => void finish();
      media.getAudioTracks()[0].onended = () => {
        setWarning("Micro bị ngắt. Phần đã ghi được lưu lại.");
        stop();
      };
      media.getAudioTracks()[0].onmute = () => setWarning("Micro đang bị tắt tiếng bởi hệ thống, âm thanh có thể bị mất đoạn.");

      clock.current = { total: 0, since: performance.now() };
      setSeconds(0);
      setMarkers([]);
      setSync({ saved: 0, sent: 0, offline: false });
      setStream(media);
      active.start(SLICE_MS);
      setPhase("recording");
      onChanged();
    } catch (failure) {
      media?.getTracks().forEach((track) => track.stop());
      entry.current = null;
      setPhase("idle");
      const name = failure instanceof DOMException ? failure.name : "";
      setError(
        name === "NotAllowedError"
          ? "Bạn chưa cho phép dùng micro. Hãy bật quyền micro cho trang này rồi thử lại."
          : name === "NotFoundError"
            ? "Không tìm thấy micro trên thiết bị này."
            : messageOf(failure),
      );
    }
  }

  async function finish() {
    const current = entry.current;
    recorder.current?.stream.getTracks().forEach((track) => track.stop());
    setStream(null);
    await writes.current;
    if (!current) return;
    try {
      if (!current.partCount) {
        await discardEntry(current.recordingId);
      } else {
        // A send may be in flight; give it a moment before taking over.
        for (let i = 0; i < 100 && sending.current; i += 1) await new Promise((r) => setTimeout(r, 100));
        await finishEntry(current);
      }
    } catch (failure) {
      setError(`${messageOf(failure)} Bản ghi còn trong trình duyệt này, bạn bấm "Gửi nốt" khi có mạng.`);
    } finally {
      entry.current = null;
      recorder.current = null;
      setPhase("idle");
      reloadPending();
      onChanged();
    }
  }

  function togglePause() {
    const active = recorder.current;
    if (!active) return;
    if (active.state === "recording") {
      active.requestData();
      active.pause();
      clock.current = { total: elapsed(), since: 0 };
      setPhase("paused");
    } else {
      active.resume();
      clock.current.since = performance.now();
      setPhase("recording");
    }
  }

  function addMarker() {
    const current = entry.current;
    if (!current || current.markers.length >= 200) return;
    current.markers = [...current.markers, Math.round(elapsed())];
    setMarkers(current.markers);
    void saveEntry(current);
  }

  async function recover(item: OutboxEntry) {
    setBusy(true);
    setError("");
    try {
      await finishEntry(item);
      onChanged();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
      reloadPending();
    }
  }

  async function uploadFile(file: File, existingId?: string) {
    setError("");
    if (file.size > rules.maxUploadMb * 1024 * 1024) {
      setError(`Tệp lớn hơn giới hạn ${rules.maxUploadMb} MB.`);
      return;
    }
    const total = Math.ceil(file.size / UPLOAD_PART_BYTES);
    let id = existingId;
    setUpload({ file, id, done: 0, total });
    setBusy(true);
    try {
      id ??= (await createRecording(bookingId, {
        source: "UPLOAD",
        mimeType: /^(audio|video)\//.test(file.type) ? file.type : "audio/mpeg",
        fileName: file.name.slice(0, 200),
      })).id;
      const have = new Set((await getParts(id)).parts.map((part) => part.index));
      for (let index = 0; index < total; index += 1) {
        if (!have.has(index)) {
          const blob = file.slice(index * UPLOAD_PART_BYTES, (index + 1) * UPLOAD_PART_BYTES);
          for (let attempt = 1; ; attempt += 1) {
            try {
              await putPart(id, index, blob);
              break;
            } catch (failure) {
              if (!isTransient(failure) || attempt >= 5) throw failure;
              await new Promise((r) => setTimeout(r, attempt * 2000));
            }
          }
        }
        setUpload({ file, id, done: index + 1, total });
      }
      await completeRecording(id, total, []);
      setUpload(null);
    } catch (failure) {
      setUpload((u) => (u ? { ...u, id, failed: messageOf(failure) } : u));
    } finally {
      setBusy(false);
      onChanged();
    }
  }

  const live = phase === "recording" || phase === "paused";

  return (
    <Card>
      <h2 className="text-lg font-semibold">Ghi âm buổi học</h2>
      <p className="mt-1 text-sm text-[var(--on-surface-variant)]">
        Tối đa {rules.maxMinutes} phút. Âm thanh được lưu riêng tư và tự xoá sau {rules.retentionDays} ngày.
      </p>

      {rules.blockedReason ? (
        <p className="mt-3 rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 text-sm text-[var(--status-warning-text)]">
          {rules.blockedReason}
        </p>
      ) : null}
      {error ? <p className="mt-3 text-sm font-medium text-[var(--error)]" role="alert">{error}</p> : null}
      {warning ? <p className="mt-3 text-sm text-[var(--status-warning-text)]" role="status">{warning}</p> : null}

      {live || phase === "finishing" ? (
        <div className="mt-4 rounded-2xl border-2 border-[var(--error)] p-4">
          <p className="flex items-center gap-2 font-semibold text-[var(--error)]" role="status">
            <span className={`h-3 w-3 rounded-full bg-current ${phase === "recording" ? "animate-pulse" : ""}`} />
            {phase === "recording" ? "ĐANG GHI ÂM" : phase === "paused" ? "Đang tạm dừng" : "Đang gửi phần cuối..."}
            <span className="ml-auto text-2xl tabular-nums text-[var(--on-surface)]">{formatClock(seconds)}</span>
          </p>
          {stream ? <Waveform active={phase === "recording"} stream={stream} /> : null}
          <p className="text-xs text-[var(--on-surface-variant)]">
            {sync.offline
              ? `Mất kết nối. Đã giữ ${sync.saved} phần trong trình duyệt, sẽ gửi tiếp khi có mạng.`
              : `Đã ghi ${sync.saved} phần, máy chủ nhận ${sync.sent}.`}
            {markers.length ? ` Đánh dấu: ${markers.map(formatClock).join(", ")}.` : ""}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button disabled={!live} leftIcon={<Icon name={phase === "paused" ? "play_arrow" : "pause"} />} onClick={togglePause} variant="outline">
              {phase === "paused" ? "Tiếp tục" : "Tạm dừng"}
            </Button>
            <Button disabled={!live} leftIcon={<Icon name="bookmark_add" />} onClick={addMarker} variant="secondary">
              Đánh dấu đoạn quan trọng
            </Button>
            <Button disabled={!live} leftIcon={<Icon name="stop" />} onClick={stop} variant="danger">
              Kết thúc ghi âm
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button disabled={!rules.canRecordLive || busy} isLoading={phase === "starting"} leftIcon={<Icon name="mic" />} onClick={() => void start()}>
            Bắt đầu ghi âm
          </Button>
          <label
            className={`inline-flex h-10 items-center gap-2 rounded-[var(--radius-md)] border border-[var(--outline-variant)] px-4 text-sm font-medium focus-within:shadow-[var(--focus-ring)] ${rules.canUpload && !busy ? "cursor-pointer hover:border-[var(--primary)]" : "opacity-50"}`}
          >
            <Icon name="upload_file" />
            Tải tệp có sẵn
            <input
              accept="audio/*,video/webm,video/mp4"
              className="sr-only"
              disabled={!rules.canUpload || busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void uploadFile(file);
              }}
              type="file"
            />
          </label>
        </div>
      )}

      {upload ? (
        <div className="mt-4 text-sm">
          <p className="break-all font-medium">{upload.file.name} · {formatSize(upload.file.size)}</p>
          <progress aria-label="Tiến trình tải lên" className="mt-1 h-2 w-full accent-[var(--primary)]" max={upload.total} value={upload.done} />
          {upload.failed ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-[var(--error)]">{upload.failed}</span>
              <Button onClick={() => void uploadFile(upload.file, upload.id)} size="sm" variant="outline">Thử lại</Button>
              <Button onClick={() => setUpload(null)} size="sm" variant="ghost">Bỏ</Button>
            </div>
          ) : (
            <p className="text-[var(--on-surface-variant)]">Đã gửi {upload.done}/{upload.total} phần. Đừng đóng trang cho tới khi gửi xong.</p>
          )}
        </div>
      ) : null}

      {pending.map((item) => (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 text-sm" key={item.recordingId}>
          <span className="min-w-0 flex-1 text-[var(--status-warning-text)]">
            Có bản ghi {formatClock(item.seconds)} chưa gửi xong trong trình duyệt này.
          </span>
          <Button disabled={busy} onClick={() => void recover(item)} size="sm">Gửi nốt</Button>
          <Button
            disabled={busy}
            onClick={() => {
              if (window.confirm("Bỏ phần âm thanh chưa gửi? Không thể khôi phục.")) void discardEntry(item.recordingId).then(reloadPending);
            }}
            size="sm"
            variant="ghost"
          >
            Bỏ
          </Button>
        </div>
      ))}
    </Card>
  );
}
