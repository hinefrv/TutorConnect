"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { input, link, Loaded, muted, useResource } from "@/components/programs/shared";
import { Badge, Button, Card } from "@/components/ui";
import {
  answerQuiz,
  KIND_NAMES,
  reviewCard,
  toQuestionBank,
  type Evidence,
  type Grade,
  type MindNode,
  type QuizResult,
  type StudySet,
} from "@/lib/study-api";

const message = (error: unknown) => (error instanceof Error ? error.message : "Không thực hiện được.");

export function StudySetScreen({ id, base }: { id: string; base: "/study" | "/tutor/study" }) {
  const { data, error } = useResource<StudySet>(`/study/sets/${id}`);
  return (
    <>
      <Link className={link} href={base}>← Tất cả bộ ôn tập</Link>
      <Loaded data={data} error={error}>
        {(set) => (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone="info">{KIND_NAMES[set.kind]}</Badge>
              <h1 className="min-w-0 break-words text-2xl font-semibold">{set.title}</h1>
            </div>
            <p className={muted}>Do AI soạn từ bài học và tài liệu của bạn. Hãy đối chiếu với nguồn nếu thấy có gì chưa đúng.</p>
            {set.kind === "QUIZ" ? <Quiz canKeep={base === "/tutor/study"} set={set} /> : null}
            {set.kind === "FLASHCARDS" ? <Cards set={set} /> : null}
            {set.kind === "MINDMAP" ? <MindMap set={set} /> : null}
          </>
        )}
      </Loaded>
    </>
  );
}

function Source({ evidence }: { evidence: Evidence }) {
  return (
    <p className={muted}>
      Nguồn: {evidence.source}
      {evidence.where ? ` · ${evidence.where}` : ""}
      {evidence.quote ? ` — “${evidence.quote}”` : ""}
    </p>
  );
}

function Quiz({ set, canKeep }: { set: StudySet; canKeep: boolean }) {
  const questions = set.content.questions ?? [];
  const [answers, setAnswers] = useState<Array<number | string | null>>(() => questions.map(() => null));
  const [result, setResult] = useState<QuizResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const answer = (index: number, value: number | string) => setAnswers((all) => all.map((item, i) => (i === index ? value : item)));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    try {
      setResult(await answerQuiz(set.id, answers));
    } catch (e) {
      setNotice(message(e));
    } finally {
      setBusy(false);
    }
  }

  async function keep() {
    setBusy(true);
    try {
      const { added } = await toQuestionBank(set.id);
      setNotice(added ? `Đã thêm ${added} câu vào ngân hàng câu hỏi.` : "Các câu này đã có trong ngân hàng.");
    } catch (e) {
      setNotice(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={submit}>
      {set.content.requested && questions.length < set.content.requested ? (
        <p className={muted}>Chỉ giữ {questions.length}/{set.content.requested} câu qua được kiểm tra nguồn, đáp án và trùng lặp.</p>
      ) : null}
      {questions.map((question, index) => {
        const marked = result?.results[index];
        return (
          <Card key={question.prompt}>
            <fieldset disabled={!!result}>
              <legend className="font-semibold">
                Câu {index + 1}. {question.prompt}
              </legend>
              {question.type === "OPEN" ? (
                <textarea
                  aria-label={`Trả lời câu ${index + 1}`}
                  className={input}
                  onChange={(e) => answer(index, e.target.value)}
                  rows={3}
                  value={String(answers[index] ?? "")}
                />
              ) : (
                <div className="mt-2 space-y-1 text-sm">
                  {question.options.map((option, choice) => (
                    <label className="flex items-start gap-2" key={option}>
                      <input checked={answers[index] === choice} className="mt-1" name={`q${index}`} onChange={() => answer(index, choice)} type="radio" />
                      <span className={marked && marked.answer === choice ? "font-semibold" : ""}>
                        {option}
                        {marked && marked.answer === choice ? " ✓" : ""}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
            {marked ? (
              <div className="mt-3 space-y-1 text-sm">
                {marked.correct === null ? (
                  <p>
                    <span className="font-semibold">Đáp án mẫu:</span> {marked.sampleAnswer} <span className={muted}>(tự so sánh, không tính điểm)</span>
                  </p>
                ) : (
                  <p className={marked.correct ? "font-semibold text-[var(--status-success-text)]" : "font-semibold text-[var(--error)]"}>{marked.correct ? "Đúng" : "Chưa đúng"}</p>
                )}
                {marked.explanation ? <p>{marked.explanation}</p> : null}
                <Source evidence={marked.evidence} />
              </div>
            ) : null}
          </Card>
        );
      })}
      <div className="flex flex-wrap items-center gap-3">
        {result ? (
          <p className="font-semibold" role="status">Kết quả: {result.score}/{result.maxScore}</p>
        ) : (
          <Button isLoading={busy} type="submit">Nộp bài</Button>
        )}
        {result ? (
          <Button
            onClick={() => {
              setResult(null);
              setAnswers(questions.map(() => null));
            }}
            variant="outline"
          >
            Làm lại
          </Button>
        ) : null}
        {canKeep ? <Button disabled={busy} onClick={() => void keep()} variant="secondary">Đưa vào ngân hàng câu hỏi</Button> : null}
        {notice ? <span className={muted} role="status">{notice}</span> : null}
      </div>
    </form>
  );
}

const GRADES: Array<[Grade, string]> = [["again", "Quên"], ["hard", "Khó"], ["good", "Nhớ"], ["easy", "Dễ"]];

function Cards({ set }: { set: StudySet }) {
  const cards = set.content.cards ?? [];
  // Cards due today, fixed when the page opens.
  const [queue] = useState(() => {
    const later = new Set(set.reviews.filter((item) => new Date(item.dueAt) > new Date()).map((item) => item.card));
    return cards.map((_, i) => i).filter((i) => !later.has(i));
  });
  const [all, setAll] = useState(false);
  const [position, setPosition] = useState(0);
  const [turned, setTurned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const order = all ? cards.map((_, i) => i) : queue;
  const index = order[position];
  const card = cards[index];

  async function grade(value: Grade) {
    setBusy(true);
    setError("");
    try {
      await reviewCard(set.id, index, value);
      setTurned(false);
      setPosition(position + 1);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  if (!card) {
    return (
      <Card>
        <p className="font-semibold" role="status">{position ? "Đã ôn xong lượt này." : "Chưa có thẻ nào đến lịch ôn."}</p>
        <Button
          className="mt-3"
          onClick={() => {
            setAll(true);
            setPosition(0);
            setTurned(false);
          }}
          variant="outline"
        >
          Ôn tất cả {cards.length} thẻ
        </Button>
      </Card>
    );
  }

  return (
    <Card>
      <p className={muted}>Thẻ {position + 1}/{order.length}</p>
      <p className="mt-3 break-words text-center text-xl font-semibold">{card.front}</p>
      {turned ? (
        <div className="mt-4 border-t border-[var(--outline-variant)] pt-4" role="status">
          <p className="whitespace-pre-wrap break-words text-center">{card.back}</p>
          <div className="mt-3 text-center"><Source evidence={card.evidence} /></div>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {GRADES.map(([value, label]) => (
              <Button disabled={busy} key={value} onClick={() => void grade(value)} variant={value === "good" ? "primary" : "outline"}>{label}</Button>
            ))}
          </div>
        </div>
      ) : (
        <div className="mt-4 text-center"><Button onClick={() => setTurned(true)}>Lật thẻ</Button></div>
      )}
      {error ? <p className="mt-2 text-sm text-[var(--error)]" role="alert">{error}</p> : null}
    </Card>
  );
}

/** Native disclosure elements: the map folds and unfolds, by keyboard too. */
function Branch({ node, depth }: { node: MindNode; depth: number }) {
  const box = "inline-block rounded-[var(--radius-md)] border border-[var(--outline-variant)] bg-white px-3 py-1.5 text-sm";
  if (!node.children.length) {
    return (
      <li className="py-1">
        <span className={box}>{node.label}</span>
      </li>
    );
  }
  return (
    <li className="py-1">
      <details open={depth < 1}>
        <summary className="cursor-pointer">
          <span className={`${box} font-semibold`}>{node.label}</span>
        </summary>
        {node.evidence ? <div className="ml-5 mt-1"><Source evidence={node.evidence} /></div> : null}
        <ul className="ml-4 border-l-2 border-[var(--primary)]/30 pl-4">
          {node.children.map((child, i) => <Branch depth={depth + 1} key={`${child.label}-${i}`} node={child} />)}
        </ul>
      </details>
    </li>
  );
}

function MindMap({ set }: { set: StudySet }) {
  return (
    <Card>
      <ul>
        <Branch depth={0} node={{ label: set.title, children: set.content.branches ?? [] }} />
      </ul>
    </Card>
  );
}
