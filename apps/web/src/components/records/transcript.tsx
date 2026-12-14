"use client";

import { useState } from "react";
import { Button, Icon } from "@/components/ui";
import { formatClock } from "@/lib/lesson-api";
import { editSegment, getEdits, highlightSegment, Segment } from "@/lib/record-api";

/** Accent-insensitive, so "phuong trinh" finds "phương trình". */
export const fold = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLowerCase();

export function SegmentRow({
  active,
  canEdit,
  canHighlight,
  onChanged,
  onError,
  onSeek,
  segment,
}: {
  active: boolean;
  canEdit: boolean;
  canHighlight: boolean;
  onChanged: () => void;
  onError: (error: unknown) => void;
  onSeek: () => void;
  segment: Segment;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [history, setHistory] = useState<Awaited<ReturnType<typeof getEdits>> | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
      setDraft(null);
      setHistory(null);
      onChanged();
    } catch (error) {
      onError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li
      className={`rounded-lg p-2 text-sm ${active ? "ring-2 ring-[var(--primary)]" : ""} ${segment.highlighted ? "bg-amber-100" : ""}`}
      id={`segment-${segment.id}`}
    >
      <div className="flex items-start gap-2">
        <button
          className="shrink-0 rounded font-medium tabular-nums text-[var(--primary)] hover:underline focus-visible:shadow-[var(--focus-ring)]"
          onClick={onSeek}
          type="button"
        >
          {formatClock(segment.startMs / 1000)}
        </button>
        {draft === null ? (
          <button className="min-w-0 flex-1 break-words text-left" onClick={onSeek} type="button">
            {segment.text}
          </button>
        ) : (
          <textarea
            aria-label="Sửa đoạn chép lời"
            className="min-w-0 flex-1 rounded-[var(--radius-md)] border border-[var(--outline-variant)] bg-white px-2 py-1"
            maxLength={5000}
            onChange={(e) => setDraft(e.target.value)}
            rows={3}
            value={draft}
          />
        )}
        {canHighlight ? (
          <Button
            aria-label={segment.highlighted ? "Bỏ đánh dấu quan trọng" : "Đánh dấu quan trọng"}
            aria-pressed={segment.highlighted}
            disabled={busy}
            onClick={() => void run(() => highlightSegment(segment.id, !segment.highlighted))}
            size="icon"
            variant="ghost"
          >
            <Icon name={segment.highlighted ? "bookmark_added" : "bookmark_add"} />
          </Button>
        ) : null}
        {canEdit && draft === null ? (
          <Button aria-label="Sửa lỗi nhận diện" onClick={() => setDraft(segment.text)} size="icon" variant="ghost">
            <Icon name="edit" />
          </Button>
        ) : null}
      </div>
      {draft !== null ? (
        <div className="mt-2 flex gap-2">
          <Button disabled={busy || !draft.trim()} onClick={() => void run(() => editSegment(segment.id, draft))} size="sm">Lưu</Button>
          <Button onClick={() => setDraft(null)} size="sm" variant="outline">Huỷ</Button>
        </div>
      ) : null}
      {segment.edits ? (
        <button
          aria-expanded={!!history}
          className="mt-1 text-xs text-[var(--on-surface-variant)] underline"
          onClick={() => (history ? setHistory(null) : void getEdits(segment.id).then(setHistory).catch(onError))}
          type="button"
        >
          Đã sửa {segment.edits} lần
        </button>
      ) : null}
      {history ? (
        <ul className="mt-1 space-y-1 border-l-2 border-[var(--outline-variant)] pl-3 text-xs text-[var(--on-surface-variant)]">
          <li>Bản gốc: {history.original}</li>
          {history.edits.map((edit) => (
            <li key={edit.at}>
              {new Date(edit.at).toLocaleString("vi-VN")}: {edit.after}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
