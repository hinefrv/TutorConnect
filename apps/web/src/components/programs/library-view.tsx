"use client";

import Link from "next/link";
import { useState } from "react";
import { Card } from "@/components/ui";
import { day, fileUrl, FILE_KINDS, type Library } from "@/lib/program-api";
import { input, link, Loaded, muted, useResource } from "./shared";

type Group = "program" | "tutorName" | "subject" | "session";

type Entry = { key: string; date: string; label: string; detail: string; href: string; external?: boolean } & Record<Group, string>;

const GROUPS: Record<Group, string> = { program: "Chương trình", tutorName: "Gia sư", subject: "Môn học", session: "Buổi học" };

/** Everything learnt, from where it already lives; nothing is copied here. */
function entries(library: Library): Entry[] {
  const sessions = new Map(library.lessons.map((item) => [item.bookingId, day(item.date)]));
  const none = "Không gắn";
  return [
    ...library.lessons.map((item) => ({
      key: item.bookingId,
      date: item.date,
      label: `Buổi học ${day(item.date)}`,
      detail: [item.recordings ? `${item.recordings} bản ghi và transcript` : null, item.journal ? "nhật ký, tóm tắt" : null].filter(Boolean).join(" · ") || "Chưa có bản ghi hay nhật ký",
      href: `/bookings/${item.bookingId}/record`,
      program: item.program ?? "Buổi lẻ",
      tutorName: item.tutorName,
      subject: item.subject ?? "Chưa rõ môn",
      session: day(item.date),
    })),
    ...library.files.map((item) => ({
      key: item.linkId,
      date: item.date,
      label: item.name,
      detail: FILE_KINDS[item.kind],
      href: fileUrl(item.linkId),
      external: true,
      program: item.program,
      tutorName: item.tutorName,
      subject: item.subject ?? "Chưa rõ môn",
      session: (item.bookingId && sessions.get(item.bookingId)) || none,
    })),
    ...library.results.map((item) => ({
      key: item.assignmentId,
      date: item.date,
      label: item.title,
      detail: `${item.kind === "TEST" ? "Kết quả kiểm tra" : "Kết quả bài tập"}: ${item.score}/${item.maxScore} · ${item.learnerName}`,
      href: `/assignments/${item.assignmentId}`,
      program: item.program,
      tutorName: none,
      subject: none,
      session: none,
    })),
  ];
}

export function LibraryView({ learnerId }: { learnerId?: string }) {
  const { data, error } = useResource<Library>(`/library${learnerId ? `?learnerId=${learnerId}` : ""}`);
  const [group, setGroup] = useState<Group>("program");
  const [query, setQuery] = useState("");

  return (
    <Loaded data={data} error={error}>
      {(library) => {
        const shown = entries(library).filter((item) => `${item.label} ${item.detail}`.toLowerCase().includes(query.trim().toLowerCase()));
        const groups = new Map<string, Entry[]>();
        for (const item of shown) groups.set(item[group], [...(groups.get(item[group]) ?? []), item]);
        return (
          <>
            <div className="flex flex-wrap gap-3 text-sm font-medium">
              <label>
                Sắp xếp theo
                <select className={input} onChange={(e) => setGroup(e.target.value as Group)} value={group}>
                  {Object.entries(GROUPS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label className="min-w-0 flex-1">
                Tìm
                <input className={input} onChange={(e) => setQuery(e.target.value)} type="search" value={query} />
              </label>
            </div>
            {[...groups].map(([name, items]) => (
              <Card key={name}>
                <h2 className="break-words text-lg font-semibold">{name}</h2>
                <ul className="mt-2 divide-y divide-[var(--outline-variant)] text-sm">
                  {items.sort((a, b) => b.date.localeCompare(a.date)).map((item) => (
                    <li className="flex flex-wrap items-center gap-x-3 py-2" key={item.key}>
                      {item.external ? (
                        <a className={`${link} min-w-0 flex-1 break-words`} href={item.href}>{item.label}</a>
                      ) : (
                        <Link className={`${link} min-w-0 flex-1 break-words`} href={item.href}>{item.label}</Link>
                      )}
                      <span className={muted}>{item.detail}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
            {shown.length ? null : <Card className={muted}>Chưa có gì trong thư viện.</Card>}
          </>
        );
      }}
    </Loaded>
  );
}
