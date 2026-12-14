"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { RoleDashboardShell } from "@/components/layouts/role-dashboard-shell";
import { FileList, input, link, Loaded, muted, useResource } from "@/components/programs/shared";
import { Button, Card, FeedbackState, PageHeader, Skeleton } from "@/components/ui";
import { dateTime, send, uploadFile, type Assignment } from "@/lib/program-api";

type Act = (run: () => Promise<unknown>) => Promise<boolean>;

/** Minutes and seconds left; asks for the closed state when it runs out. */
function Countdown({ endsAt, onEnd }: { endsAt: string; onEnd: () => void }) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const timer = window.setInterval(() => {
      const seconds = Math.max(0, Math.round((new Date(endsAt).getTime() - Date.now()) / 1000));
      setLeft(seconds);
      if (!seconds) {
        window.clearInterval(timer);
        onEnd();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [endsAt, onEnd]);
  return left === null ? null : (
    <p className="font-semibold tabular-nums" role="timer">
      Còn {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
    </p>
  );
}

function Answering({ work, act, busy, reload }: { work: Assignment; act: Act; busy: boolean; reload: () => void }) {
  const [answers, setAnswers] = useState<Record<string, number | string>>(work.submission?.answers ?? {});
  const [text, setText] = useState(work.submission?.text ?? "");
  const [saved, setSaved] = useState("");
  const body = { answers, text };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (window.confirm("Nộp bài? Sau khi nộp bạn không sửa được.")) void act(() => send(`/assignments/${work.id}/submit`, "POST", body));
      }}
    >
      {work.endsAt ? <Countdown endsAt={work.endsAt} onEnd={reload} /> : null}
      {work.items.map((item, index) => (
        <Card className="space-y-2 text-sm" key={item.id}>
          <p className="whitespace-pre-wrap break-words font-medium">Câu {index + 1} ({item.points} điểm). {item.prompt}</p>
          {item.type === "CHOICE" ? (
            item.options.map((option, choice) => (
              <label className="flex items-start gap-2" key={choice}>
                <input checked={answers[item.id] === choice} className="mt-1" name={item.id} onChange={() => setAnswers({ ...answers, [item.id]: choice })} type="radio" />
                <span className="min-w-0 break-words">{option}</span>
              </label>
            ))
          ) : (
            <textarea aria-label={`Trả lời câu ${index + 1}`} className={`${input} min-h-28`} maxLength={10000} onChange={(e) => setAnswers({ ...answers, [item.id]: e.target.value })} value={String(answers[item.id] ?? "")} />
          )}
        </Card>
      ))}
      {work.kind === "HOMEWORK" ? (
        <Card className="space-y-3">
          <label className="block text-sm font-medium">Bài làm<textarea className={`${input} min-h-32`} maxLength={20000} onChange={(e) => setText(e.target.value)} value={text} /></label>
          <FileList files={work.files} onRemove={(linkId) => void act(() => send(`/learning-files/${linkId}`, "DELETE"))} />
          <label className="block text-sm font-medium">
            Đính kèm tệp
            <input
              accept=".pdf,.doc,.docx,image/*"
              className={input}
              onChange={(e) => {
                const field = e.target;
                const file = field.files?.[0];
                if (file) void act(() => uploadFile(work.enrollmentId, file, { kind: "SUBMISSION", assignmentId: work.id })).then(() => (field.value = ""));
              }}
              type="file"
            />
          </label>
        </Card>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={busy || (work.kind === "TEST" && !work.submission)}
          onClick={() => void act(() => send(`/assignments/${work.id}/answers`, "PUT", body)).then((done) => setSaved(done ? "Đã lưu nháp." : ""))}
          variant="outline"
        >
          Lưu nháp
        </Button>
        <Button isLoading={busy} type="submit">Nộp bài</Button>
        <span className={muted} role="status">{saved}</span>
      </div>
    </form>
  );
}

function Result({ work, act, busy }: { work: Assignment; act: Act; busy: boolean }) {
  const submission = work.submission!;
  const tutor = work.role === "TUTOR";

  function grade(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const scores = Object.fromEntries(
      work.items.filter((item) => String(data.get(item.id) ?? "") !== "").map((item) => [item.id, Number(data.get(item.id))]),
    );
    void act(() =>
      send(`/assignments/${work.id}/grade`, "PUT", {
        ...(work.items.length ? { scores } : { score: Number(data.get("score")), maxScore: Number(data.get("maxScore")) }),
        feedback: String(data.get("feedback") ?? ""),
      }),
    );
  }

  return (
    <form className="space-y-4" onSubmit={grade}>
      <Card className="text-sm">
        <p>Nộp lúc {dateTime(submission.submittedAt!)}{submission.late ? " (muộn)" : ""}.</p>
        <p className="mt-1 text-lg font-semibold">{submission.gradedAt ? `${submission.score}/${submission.maxScore} điểm` : "Chờ gia sư chấm"}</p>
        {submission.feedback && !tutor ? <p className="mt-2 whitespace-pre-wrap break-words">Nhận xét: {submission.feedback}</p> : null}
      </Card>
      {work.items.map((item, index) => {
        const given = submission.answers[item.id];
        return (
          <Card className="space-y-2 text-sm" key={item.id}>
            <p className="whitespace-pre-wrap break-words font-medium">Câu {index + 1} ({item.points} điểm). {item.prompt}</p>
            {item.type === "CHOICE" ? (
              item.options.map((option, choice) => (
                <p className="break-words" key={choice}>
                  {given === choice ? "● " : "○ "}
                  {option}
                  {item.answer === choice ? " — đáp án đúng" : ""}
                </p>
              ))
            ) : (
              <p className="whitespace-pre-wrap break-words rounded-lg bg-[var(--surface-container-low)] p-3">{given || "Không trả lời."}</p>
            )}
            {tutor ? (
              <label className="flex items-center gap-2 font-medium">
                Điểm
                <input className={`${input} mt-0 w-24`} defaultValue={submission.scores[item.id]} max={item.points} min={0} name={item.id} required step="0.25" type="number" />
              </label>
            ) : submission.scores[item.id] !== undefined ? (
              <p className={muted}>Được {submission.scores[item.id]}/{item.points} điểm</p>
            ) : null}
          </Card>
        );
      })}
      {submission.text || work.files.length ? (
        <Card className="space-y-2 text-sm">
          {submission.text ? <p className="whitespace-pre-wrap break-words">{submission.text}</p> : null}
          <FileList files={work.files} />
        </Card>
      ) : null}
      {tutor ? (
        <Card className="space-y-3 text-sm font-medium">
          {work.items.length ? null : (
            <div className="flex flex-wrap gap-3">
              <label>Điểm<input className={input} defaultValue={submission.score ?? ""} min={0} name="score" required step="0.25" type="number" /></label>
              <label>Thang điểm<input className={input} defaultValue={submission.maxScore ?? 10} min={1} name="maxScore" required type="number" /></label>
            </div>
          )}
          <label className="block">Nhận xét và phản hồi<textarea className={`${input} min-h-24`} defaultValue={submission.feedback ?? ""} maxLength={4000} name="feedback" /></label>
          <Button disabled={busy} type="submit">{submission.gradedAt ? "Cập nhật điểm" : "Chấm bài"}</Button>
        </Card>
      ) : null}
    </form>
  );
}

function Work({ work, act, busy, reload }: { work: Assignment; act: Act; busy: boolean; reload: () => void }) {
  const learner = work.role === "LEARNER";
  const submitted = !!work.submission?.submittedAt;
  const back = work.role === "TUTOR" ? `/tutor/programs/${work.enrollmentId}` : `/programs/${work.enrollmentId}`;

  return (
    <>
      <PageHeader
        description={[
          work.kind === "TEST" ? "Bài kiểm tra trực tuyến" : "Bài tập",
          `${work.questionCount} câu hỏi`,
          work.timeLimitMinutes ? `${work.timeLimitMinutes} phút` : null,
          work.dueAt ? `hạn ${dateTime(work.dueAt)}` : null,
        ].filter(Boolean).join(" · ")}
        title={work.title}
      />
      <Link className={`${link} text-sm`} href={back}>← Về chương trình</Link>
      {work.instructions ? <Card className="whitespace-pre-wrap break-words text-sm">{work.instructions}</Card> : null}

      {submitted ? (
        <Result act={act} busy={busy} key={work.submission!.gradedAt} work={work} />
      ) : learner && work.active && !work.closed ? (
        work.kind === "TEST" && !work.submission ? (
          <Card className="space-y-3 text-sm">
            <p>Đề chỉ hiện sau khi bạn bắt đầu{work.timeLimitMinutes ? ", và đồng hồ chạy ngay từ lúc đó" : ""}.</p>
            <Button isLoading={busy} onClick={() => void act(() => send(`/assignments/${work.id}/start`, "POST"))}>Bắt đầu làm bài</Button>
          </Card>
        ) : (
          <Answering act={act} busy={busy} reload={reload} work={work} />
        )
      ) : (
        <Card className={muted}>
          {work.closed ? "Đã hết hạn, bài không được nộp." : "Người học chưa nộp bài."}
        </Card>
      )}
    </>
  );
}

export default function AssignmentPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, busy, act, reload } = useResource<Assignment>(`/assignments/${id}`);

  // The workspace around the page depends on who is reading.
  if (!data) {
    return (
      <main className="mx-auto max-w-[720px] p-6">
        {error ? <FeedbackState description={error} title="Không mở được bài" tone="error" /> : <Skeleton className="h-48" />}
      </main>
    );
  }
  return (
    <RoleDashboardShell active="programs" role={data.role === "TUTOR" ? "tutor" : "student"}>
      <div className="mx-auto flex w-full max-w-[820px] flex-col gap-4">
        <Loaded data={data} error={error}>
          {(work) => <Work act={act} busy={busy} reload={reload} work={work} />}
        </Loaded>
      </div>
    </RoleDashboardShell>
  );
}
