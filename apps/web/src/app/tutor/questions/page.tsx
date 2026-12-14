"use client";

import { useState, type FormEvent } from "react";
import { RoleDashboardShell } from "@/components/layouts/role-dashboard-shell";
import { input, Loaded, muted, useResource } from "@/components/programs/shared";
import { Button, Card, PageHeader } from "@/components/ui";
import { send, type Question } from "@/lib/program-api";

export default function TutorQuestionsPage() {
  const { data, error, busy, act } = useResource<Question[]>("/questions");
  const [type, setType] = useState<Question["type"]>("CHOICE");

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const value = (name: string) => String(new FormData(form).get(name) ?? "").trim();
    const options = value("options").split("\n").map((line) => line.trim()).filter(Boolean);
    const done = await act(() =>
      send("/questions", "POST", {
        type,
        prompt: value("prompt"),
        points: Number(value("points")),
        tag: value("tag") || undefined,
        ...(type === "CHOICE" ? { options, answer: Number(value("answer")) - 1 } : {}),
      }),
    );
    if (done) form.reset();
  }

  return (
    <RoleDashboardShell active="questions" role="tutor">
      <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-6">
        <PageHeader description="Câu hỏi dùng lại cho bài tập và bài kiểm tra. Chỉ bạn thấy ngân hàng này." title="Ngân hàng câu hỏi" />
        <Card>
          <form className="space-y-3 text-sm font-medium" onSubmit={add}>
            <div className="grid gap-3 sm:grid-cols-3">
              <label>Loại<select className={input} onChange={(e) => setType(e.target.value as Question["type"])} value={type}><option value="CHOICE">Trắc nghiệm (tự chấm)</option><option value="ESSAY">Tự luận (gia sư chấm)</option></select></label>
              <label>Điểm<input className={input} defaultValue={1} max={100} min={1} name="points" required type="number" /></label>
              <label>Nhãn<input className={input} maxLength={100} name="tag" placeholder="Ví dụ: Hình học" /></label>
            </div>
            <label className="block">Câu hỏi<textarea className={`${input} min-h-20`} maxLength={4000} minLength={3} name="prompt" required /></label>
            {type === "CHOICE" ? (
              <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
                <label>Phương án (mỗi dòng một phương án, 2–6 dòng)<textarea className={`${input} min-h-24`} name="options" required /></label>
                <label>Đáp án đúng là dòng số<input className={input} defaultValue={1} max={6} min={1} name="answer" required type="number" /></label>
              </div>
            ) : null}
            <Button disabled={busy} type="submit">Thêm câu hỏi</Button>
          </form>
        </Card>
        <Loaded data={data} error={error}>
          {(questions) => (
            <ul className="space-y-3">
              {questions.map((question) => (
                <li key={question.id}>
                  <Card className="space-y-1 text-sm">
                    <p className="whitespace-pre-wrap break-words font-medium">{question.prompt}</p>
                    <p className={muted}>{question.type === "CHOICE" ? "Trắc nghiệm" : "Tự luận"} · {question.points} điểm{question.tag ? ` · ${question.tag}` : ""}</p>
                    {question.options.map((option, index) => <p className="break-words" key={index}>{index === question.answer ? "✓ " : "○ "}{option}</p>)}
                    <button className="text-xs font-medium text-[var(--error)]" disabled={busy} onClick={() => void act(() => send(`/questions/${question.id}`, "DELETE"))} type="button">Cất khỏi ngân hàng</button>
                  </Card>
                </li>
              ))}
              {questions.length ? null : <Card className={muted}>Chưa có câu hỏi nào.</Card>}
            </ul>
          )}
        </Loaded>
      </div>
    </RoleDashboardShell>
  );
}
