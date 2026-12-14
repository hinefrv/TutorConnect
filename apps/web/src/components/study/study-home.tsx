"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { input, link, Loaded, muted, useResource } from "@/components/programs/shared";
import { Badge, Button, Card } from "@/components/ui";
import { day, fileUrl } from "@/lib/program-api";
import {
  explainPlan,
  generateSet,
  KIND_NAMES,
  removeSet,
  searchStudy,
  type QuestionType,
  type SearchResult,
  type StudyKind,
  type StudyOverview,
} from "@/lib/study-api";

const TYPE_NAMES: Record<QuestionType, string> = { CHOICE: "Trắc nghiệm", TRUE_FALSE: "Đúng/Sai", OPEN: "Tự luận ngắn" };
const SOURCE_NAMES = { TRANSCRIPT: "Bản chép lời", JOURNAL: "Nhật ký", NOTE: "Ghi chú", DOCUMENT: "Tài liệu" };
const UNAVAILABLE = { disabled: "đang được quản trị viên tắt", not_configured: "chưa được cấu hình" };
const message = (error: unknown) => (error instanceof Error ? error.message : "Không thực hiện được.");

type Base = "/study" | "/tutor/study";

export function StudyHome({ learnerId, base }: { learnerId?: string; base: Base }) {
  const { data, error, act, busy } = useResource<StudyOverview>(learnerId ? `/study?learnerId=${learnerId}` : "/study");

  return (
    <Loaded data={data} error={error}>
      {(overview) => (
        <>
          <Search learnerId={learnerId} />
          {overview.analytics ? <Figures analytics={overview.analytics} canExplain={!overview.features.plan_explain} learnerId={learnerId} /> : null}
          <Create base={base} learnerId={learnerId} overview={overview} />
          <Card>
            <h2 className="text-lg font-semibold">Bộ ôn tập đã lưu</h2>
            <p className={muted}>Làm lại bao nhiêu lần cũng không tốn thêm lượt AI.</p>
            {overview.sets.length ? (
              <ul className="mt-3 divide-y divide-[var(--outline-variant)] text-sm">
                {overview.sets.map((set) => (
                  <li className="flex flex-wrap items-center gap-3 py-2" key={set.id}>
                    <Badge tone="info">{KIND_NAMES[set.kind]}</Badge>
                    <Link className={`${link} min-w-0 flex-1 break-words`} href={`${base}/${set.id}`}>
                      {set.title}
                    </Link>
                    <span className={muted}>
                      {set.lastScore ? `Lần gần nhất ${set.lastScore.score}/${set.lastScore.maxScore} · ` : ""}
                      {day(set.createdAt)}
                    </span>
                    <button className="text-xs font-medium text-[var(--error)] disabled:opacity-50" disabled={busy} onClick={() => void act(() => removeSet(set.id))} type="button">
                      Xoá
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={`${muted} mt-3`}>Chưa có bộ nào.</p>
            )}
          </Card>
        </>
      )}
    </Loaded>
  );
}

function Search({ learnerId }: { learnerId?: string }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SearchResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      setResult(await searchStudy(query.trim(), learnerId));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="text-lg font-semibold">Tìm lại trong bài học và tài liệu</h2>
      <p className={muted}>Tìm trên máy chủ, không dùng lượt AI. Muốn được giải thích, hãy hỏi trợ lý ở góc màn hình.</p>
      <form className="mt-3 flex flex-wrap gap-2" onSubmit={submit} role="search">
        <input aria-label="Nội dung cần tìm" className={`${input} !mt-0 min-w-0 flex-1`} maxLength={300} minLength={2} onChange={(e) => setQuery(e.target.value)} placeholder="Ví dụ: cách tính delta" required value={query} />
        <Button isLoading={busy} type="submit">Tìm</Button>
      </form>
      {error ? <p className="mt-2 text-sm text-[var(--error)]" role="alert">{error}</p> : null}
      {result ? (
        <div className="mt-3 space-y-3 text-sm" role="status">
          {result.degraded ? <p className={muted}>Dịch vụ tìm theo ngữ nghĩa đang tạm ngưng, chỉ tìm được theo từ khóa.</p> : null}
          {result.passages.length ? (
            result.passages.map((passage, index) => (
              <article className="rounded-[var(--radius-md)] border border-[var(--outline-variant)] p-3" key={`${passage.key}-${index}`}>
                <p className="font-semibold">
                  {passage.title}
                  {passage.where ? ` · ${passage.where}` : ""}
                </p>
                <p className="mt-1 whitespace-pre-wrap break-words">{passage.text}</p>
                {passage.bookingId ? (
                  <Link className={link} href={`/bookings/${passage.bookingId}/record`}>Mở buổi học</Link>
                ) : passage.linkId ? (
                  <a className={link} href={fileUrl(passage.linkId)}>Tải tài liệu</a>
                ) : null}
              </article>
            ))
          ) : (
            <p className={muted}>Không tìm thấy đoạn nào đủ liên quan trong bài học và tài liệu của bạn.</p>
          )}
        </div>
      ) : null}
    </Card>
  );
}

function Figures({ analytics, canExplain, learnerId }: { analytics: NonNullable<StudyOverview["analytics"]>; canExplain: boolean; learnerId?: string }) {
  const [explained, setExplained] = useState<{ summary: string; suggestions: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const numbers: Array<[string, string]> = [
    ["Quiz đúng", analytics.quizAccuracy === null ? "—" : `${analytics.quizAccuracy}%`],
    ["Thẻ cần ôn", String(analytics.cardsDue)],
    ["Bài quá hạn", String(analytics.assignments.overdue)],
    ["Bài đã chấm", `${analytics.assignments.graded}/${analytics.assignments.total}`],
  ];

  async function explain() {
    setBusy(true);
    setError("");
    try {
      setExplained(await explainPlan(learnerId));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="text-lg font-semibold">Tiến độ và kế hoạch 7 ngày</h2>
      <p className={muted}>Tính từ bài đã chấm, quiz đã làm và lịch ôn thẻ.</p>
      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {numbers.map(([label, value]) => (
          <div className="rounded-[var(--radius-md)] bg-[var(--surface-container)]/60 p-3" key={label}>
            <dt className={muted}>{label}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {analytics.plan.length ? (
        <ol className="mt-4 space-y-2 text-sm">
          {analytics.plan.map((entry) => (
            <li className="flex flex-wrap gap-x-3" key={entry.date}>
              <span className="w-24 shrink-0 font-semibold">{day(entry.date)}</span>
              <ul className="min-w-0 flex-1">
                {entry.tasks.map((task) => (
                  <li key={`${task.link}-${task.title}`}>
                    <Link className={link} href={task.link}>{task.title}</Link> <span className={muted}>— {task.reason}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      ) : (
        <p className={`${muted} mt-4`}>Hiện không có việc nào cần ưu tiên.</p>
      )}
      {canExplain && (analytics.priorities.length > 0 || analytics.topics.length > 0) ? (
        <div className="mt-4">
          <Button isLoading={busy} onClick={() => void explain()} size="sm" variant="outline">Nhờ AI diễn giải</Button>
          {error ? <p className="mt-2 text-sm text-[var(--error)]" role="alert">{error}</p> : null}
          {explained ? (
            <div className="mt-2 text-sm" role="status">
              <p>{explained.summary}</p>
              <ul className="mt-1 list-disc pl-5">
                {explained.suggestions.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}

function Create({ overview, base, learnerId }: { overview: StudyOverview; base: Base; learnerId?: string }) {
  const router = useRouter();
  const [kind, setKind] = useState<StudyKind>("QUIZ");
  const [picked, setPicked] = useState<string[]>([]);
  const [focus, setFocus] = useState("");
  const [count, setCount] = useState(8);
  const [difficulty, setDifficulty] = useState<"easy" | "medium" | "hard">("medium");
  const [types, setTypes] = useState<QuestionType[]>(["CHOICE"]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // One choice per lesson and per file, only those that may be sent to the AI.
  const choices = new Map<string, { label: string; kinds: Set<string> }>();
  for (const source of overview.sources.filter((item) => item.aiAllowed)) {
    const id = source.bookingId ? `b:${source.bookingId}` : `f:${source.fileId}`;
    const entry = choices.get(id) ?? { label: source.bookingId ? source.title.split(" · ").slice(1).join(" · ") : source.title, kinds: new Set<string>() };
    entry.kinds.add(SOURCE_NAMES[source.kind]);
    choices.set(id, entry);
  }
  const blocked = overview.features[kind === "QUIZ" ? "quiz" : kind === "FLASHCARDS" ? "flashcards" : "mindmap"];
  const withheld = overview.sources.filter((item) => !item.aiAllowed).length;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const of = (prefix: string) => picked.filter((id) => id.startsWith(prefix)).map((id) => id.slice(2));
    try {
      const set = await generateSet({
        kind,
        learnerId,
        bookingIds: of("b:"),
        fileIds: of("f:"),
        topicId: focus && focus !== "weak" ? focus : undefined,
        weak: focus === "weak" || undefined,
        ...(kind === "MINDMAP" ? {} : { count }),
        ...(kind === "QUIZ" ? { difficulty, types } : {}),
      });
      router.push(`${base}/${set.id}`);
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="text-lg font-semibold">Soạn bộ ôn tập mới</h2>
      <form className="mt-3 space-y-4" onSubmit={submit}>
        <div className="grid gap-3 sm:grid-cols-4">
          <label className="text-sm font-medium">
            Dạng
            <select className={input} onChange={(e) => setKind(e.target.value as StudyKind)} value={kind}>
              {(Object.keys(KIND_NAMES) as StudyKind[]).map((value) => <option key={value} value={value}>{KIND_NAMES[value]}</option>)}
            </select>
          </label>
          {kind !== "MINDMAP" ? (
            <label className="text-sm font-medium">
              Số lượng
              <input className={input} max={20} min={3} onChange={(e) => setCount(Number(e.target.value))} required type="number" value={count} />
            </label>
          ) : null}
          {kind === "QUIZ" ? (
            <label className="text-sm font-medium">
              Độ khó
              <select className={input} onChange={(e) => setDifficulty(e.target.value as typeof difficulty)} value={difficulty}>
                <option value="easy">Dễ</option>
                <option value="medium">Trung bình</option>
                <option value="hard">Khó</option>
              </select>
            </label>
          ) : null}
          <label className="text-sm font-medium">
            Chủ đề
            <select className={input} onChange={(e) => setFocus(e.target.value)} value={focus}>
              <option value="">Theo nội dung đã chọn</option>
              {overview.topics.some((topic) => topic.percent !== null && topic.percent < 65) ? <option value="weak">Các chủ đề còn yếu</option> : null}
              {overview.topics.map((topic) => <option key={topic.id} value={topic.id}>{topic.title} ({topic.course})</option>)}
            </select>
          </label>
        </div>

        {kind === "QUIZ" ? (
          <fieldset className="flex flex-wrap gap-4 text-sm">
            <legend className="font-medium">Dạng câu hỏi</legend>
            {(Object.keys(TYPE_NAMES) as QuestionType[]).map((type) => (
              <label className="flex items-center gap-2" key={type}>
                <input checked={types.includes(type)} onChange={(e) => setTypes(e.target.checked ? [...types, type] : types.filter((item) => item !== type))} type="checkbox" />
                {TYPE_NAMES[type]}
              </label>
            ))}
          </fieldset>
        ) : null}

        <fieldset>
          <legend className="text-sm font-medium">Nội dung {focus ? "(để trống = tìm trong tất cả)" : "(chọn ít nhất một)"}</legend>
          {choices.size ? (
            <div className="mt-2 max-h-56 space-y-1 overflow-y-auto rounded-[var(--radius-md)] border border-[var(--outline-variant)] p-3 text-sm">
              {[...choices].map(([id, entry]) => (
                <label className="flex items-start gap-2" key={id}>
                  <input checked={picked.includes(id)} className="mt-1" onChange={(e) => setPicked(e.target.checked ? [...picked, id] : picked.filter((item) => item !== id))} type="checkbox" />
                  <span>
                    {entry.label} <span className={muted}>— {[...entry.kinds].join(", ")}</span>
                  </span>
                </label>
              ))}
            </div>
          ) : (
            <p className={`${muted} mt-1`}>Chưa có nội dung nào dùng được. Cần có bản chép lời đã đồng ý dùng AI, nhật ký đã công bố, ghi chú hoặc tài liệu.</p>
          )}
          {withheld ? <p className={`${muted} mt-1`}>{withheld} bản chép lời không dùng với AI vì chưa đủ đồng ý của hai bên.</p> : null}
        </fieldset>

        {blocked ? <p className="text-sm text-[var(--error)]">Chức năng này {UNAVAILABLE[blocked]}.</p> : null}
        {error ? <p className="text-sm text-[var(--error)]" role="alert">{error}</p> : null}
        <Button disabled={!!blocked || (!focus && !picked.length) || (kind === "QUIZ" && !types.length)} isLoading={busy} type="submit">Soạn bằng AI</Button>
      </form>
    </Card>
  );
}
