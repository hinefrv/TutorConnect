"use client";

import { FormEvent, useState } from "react";
import { Button, Icon, StatusBadge } from "@/components/ui";
import { formatClock } from "@/lib/lesson-api";
import { NOTES, ReportContent, ReportItem, SECTIONS } from "@/lib/record-api";

type Jump = (item: ReportItem) => void;

function Source({ item, onJump }: { item: ReportItem; onJump: Jump }) {
  if (item.at === null) {
    return item.source === "tutor" ? <span className="text-xs text-[var(--on-surface-variant)]">Gia sư viết</span> : null;
  }
  return (
    <button
      className="rounded text-xs font-medium tabular-nums text-[var(--primary)] hover:underline focus-visible:shadow-[var(--focus-ring)]"
      onClick={() => onJump(item)}
      title={item.quote ? `Trích: “${item.quote}”` : undefined}
      type="button"
    >
      Nghe lại {formatClock(item.at)}
    </button>
  );
}

export function ReportView({ content, onJump }: { content: ReportContent; onJump: Jump }) {
  const empty = SECTIONS.every(([key]) => !content[key].length) && NOTES.every(([key]) => !content[key]);
  if (empty) return <p className="text-sm text-[var(--on-surface-variant)]">Chưa có nội dung.</p>;
  return (
    <div className="flex flex-col gap-4">
      {SECTIONS.map(([key, title]) =>
        content[key].length ? (
          <section key={key}>
            <h3 className="text-sm font-semibold">{title}</h3>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
              {content[key].map((item) => (
                <li key={item.id}>
                  <span className="break-words">{item.text}</span> <Source item={item} onJump={onJump} />
                </li>
              ))}
            </ul>
          </section>
        ) : null,
      )}
      {NOTES.map(([key, title]) =>
        content[key] ? (
          <section key={key}>
            <h3 className="text-sm font-semibold">{title}</h3>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm">{content[key]}</p>
          </section>
        ) : null,
      )}
    </div>
  );
}

const FIELD = "w-full rounded-[var(--radius-md)] border border-[var(--outline-variant)] bg-white px-3 py-2 text-sm";

export function ReportEditor({
  busy,
  content,
  onCancel,
  onSave,
}: {
  busy: boolean;
  content: ReportContent;
  onCancel: () => void;
  onSave: (value: object) => void;
}) {
  // A copy: polling must not overwrite what is being typed.
  const [draft, setDraft] = useState<ReportContent>(content);
  const change = (key: (typeof SECTIONS)[number][0], items: ReportItem[]) => setDraft({ ...draft, [key]: items });

  function submit(event: FormEvent) {
    event.preventDefault();
    onSave({
      ...Object.fromEntries(SECTIONS.map(([key]) => [key, draft[key].map(({ id, text }) => ({ id, text }))])),
      ...Object.fromEntries(NOTES.map(([key]) => [key, draft[key]])),
    });
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={submit}>
      {SECTIONS.map(([key, title]) => (
        <fieldset className="min-w-0" key={key}>
          <legend className="text-sm font-semibold">{title}</legend>
          {draft[key].map((item, index) => (
            <div className="mt-1 flex items-start gap-2" key={item.id}>
              <textarea
                aria-label={`${title}, ý ${index + 1}`}
                className={FIELD}
                maxLength={1000}
                onChange={(e) => change(key, draft[key].map((entry) => (entry.id === item.id ? { ...entry, text: e.target.value } : entry)))}
                rows={2}
                value={item.text}
              />
              <Button aria-label="Bỏ ý này" onClick={() => change(key, draft[key].filter((entry) => entry.id !== item.id))} size="icon" type="button" variant="ghost">
                <Icon name="delete" />
              </Button>
            </div>
          ))}
          <Button
            className="mt-1"
            onClick={() =>
              change(key, [
                ...draft[key],
                { id: `new-${key}-${Date.now()}`, text: "", source: "tutor", recordingId: null, segmentId: null, at: null, quote: null },
              ])
            }
            size="sm"
            type="button"
            variant="ghost"
          >
            <Icon name="add" /> Thêm ý
          </Button>
        </fieldset>
      ))}
      {NOTES.map(([key, title]) => (
        <label className="text-sm font-semibold" key={key}>
          {title}
          <textarea className={`${FIELD} mt-1 font-normal`} maxLength={4000} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} rows={3} value={draft[key]} />
        </label>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button isLoading={busy} type="submit">Lưu bản nháp</Button>
        <Button onClick={onCancel} type="button" variant="outline">Huỷ</Button>
      </div>
    </form>
  );
}

export function ReportStatus({ publishedAt, unpublished }: { publishedAt: string | null; unpublished: boolean }) {
  if (!publishedAt) return <StatusBadge tone="warning">Bản nháp, học viên chưa thấy</StatusBadge>;
  return (
    <StatusBadge tone={unpublished ? "warning" : "success"}>
      {unpublished ? "Có thay đổi chưa công bố" : `Đã công bố ${new Date(publishedAt).toLocaleString("vi-VN")}`}
    </StatusBadge>
  );
}
