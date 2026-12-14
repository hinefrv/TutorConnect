"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { FeedbackState, Skeleton } from "@/components/ui";
import { lessonRequest } from "@/lib/lesson-api";
import { fileUrl, FILE_KINDS, type CourseFile } from "@/lib/program-api";
import { formatSize } from "@/lib/lesson-api";

export const input = "mt-1 block w-full rounded-[var(--radius-md)] border border-[var(--outline-variant)] bg-white px-3 py-2 text-sm";
export const muted = "text-sm text-[var(--on-surface-variant)]";
export const link = "font-medium text-[var(--primary)] underline-offset-4 hover:underline";

const message = (error: unknown) => (error instanceof Error ? error.message : "Không thực hiện được.");

/** Loads one resource and runs the actions that change it. */
export function useResource<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      lessonRequest<T>(path)
        .then((value) => {
          setData(value);
          setError("");
        })
        .catch((e) => setError(message(e))),
    [path],
  );
  useEffect(() => {
    void load();
  }, [load]);

  /** Returns false if it failed, so a form can keep what was typed. */
  const act = useCallback(
    async (run: () => Promise<unknown>) => {
      setBusy(true);
      setError("");
      try {
        await run();
        await load();
        return true;
      } catch (e) {
        setError(message(e));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [load],
  );

  return { data, error, busy, act, reload: load };
}

export function Loaded<T>({ children, data, error }: { children: (value: T) => ReactNode; data: T | null; error: string }) {
  if (!data) return error ? <FeedbackState description={error} title="Không tải được dữ liệu" tone="error" /> : <Skeleton className="h-48" />;
  return (
    <>
      {error ? (
        <p className="rounded-lg bg-[var(--error-container)] p-3 text-sm font-medium text-[var(--error)]" role="alert">
          {error}
        </p>
      ) : null}
      {children(data)}
    </>
  );
}

export function FileList({ files, onRemove }: { files: CourseFile[]; onRemove?: (linkId: string) => void }) {
  if (!files.length) return <p className={muted}>Chưa có tệp nào.</p>;
  return (
    <ul className="divide-y divide-[var(--outline-variant)] text-sm">
      {files.map((file) => (
        <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" key={file.linkId}>
          <a className={`${link} min-w-0 flex-1 break-words`} href={fileUrl(file.linkId)}>
            {file.name}
          </a>
          <span className={muted}>
            {FILE_KINDS[file.kind]} · {formatSize(file.sizeBytes)}
          </span>
          {onRemove ? (
            <button className="text-xs font-medium text-[var(--error)]" onClick={() => onRemove(file.linkId)} type="button">
              Gỡ
            </button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
