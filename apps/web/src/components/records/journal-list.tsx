"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Card, FeedbackState, Skeleton, StatusBadge } from "@/components/ui";
import { getAccessToken } from "@/lib/auth-storage";
import { getJournal, JournalEntry } from "@/lib/record-api";

/** The study journal, shared by the Learning and Teaching workspaces. */
export function JournalList({ learnerId, role }: { learnerId?: string; role: JournalEntry["role"] }) {
  const [entries, setEntries] = useState<JournalEntry[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!getAccessToken()) return; // the shell redirects to the login page
    getJournal(learnerId)
      .then((all) => setEntries(all.filter((entry) => entry.role === role)))
      .catch((e) => setError(e instanceof Error ? e.message : "Không tải được nhật ký."));
  }, [learnerId, role]);

  if (error) return <FeedbackState description={error} title="Không tải được nhật ký" tone="error" />;
  if (!entries) return <Skeleton className="h-48" />;
  if (!entries.length) {
    return <Card><p className="text-sm text-[var(--on-surface-variant)]">Chưa có buổi học nào trong nhật ký.</p></Card>;
  }
  return (
    <ul className="flex flex-col gap-3">
      {entries.map((entry) => (
        <li key={entry.bookingId}>
          <Card>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="min-w-0 flex-1 basis-56 text-base font-semibold">
                <Link className="hover:underline" href={`/bookings/${entry.bookingId}/record`}>
                  {entry.subject ?? "Buổi học"} · {role === "TUTOR" ? entry.learnerName : entry.tutorName}
                </Link>
              </h2>
              <StatusBadge tone={entry.status === "PUBLISHED" ? "success" : entry.status === "DRAFT" ? "warning" : "neutral"}>
                {entry.status === "PUBLISHED" ? "Đã công bố" : entry.status === "DRAFT" ? (role === "TUTOR" ? "Chờ bạn duyệt" : "Chờ gia sư duyệt") : "Chưa có nội dung"}
              </StatusBadge>
            </div>
            <p className="mt-1 text-sm text-[var(--on-surface-variant)]">
              {new Date(entry.startedAt).toLocaleString("vi-VN")}
              {entry.durationMinutes === null ? "" : ` · ${entry.durationMinutes} phút`} · {entry.recordings} bản ghi
            </p>
            {entry.topics.length ? <p className="mt-1 break-words text-sm">{entry.topics.join(" · ")}</p> : null}
          </Card>
        </li>
      ))}
    </ul>
  );
}
