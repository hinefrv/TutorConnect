"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Icon } from "@/components/ui";
import type { PublicSubject } from "@/lib/discovery-api";

const field =
  "w-full min-w-0 cursor-pointer border-0 bg-transparent p-0 text-[15px] font-medium text-[var(--on-surface)] outline-none placeholder:font-normal placeholder:text-[var(--outline)]";

/** Plain GET form: the search page reads the same query parameters. */
export function QuickSearch({ subjects }: { subjects: PublicSubject[] }) {
  const [ready, setReady] = useState(false);
  useEffect(() => queueMicrotask(() => setReady(true)), []);

  return (
    <div className="home-container relative z-10 -mt-10">
      <form
        action="/tutors"
        className="grid gap-1 rounded-[var(--home-radius)] border border-[var(--outline-variant)] bg-white p-2.5 shadow-[0_30px_60px_-30px_rgb(11_43_31/0.45)] sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr_auto] lg:items-center lg:gap-0"
        data-ready={ready}
        id="search"
        role="search"
      >
        <Field icon="search" label="Từ khóa">
          <input className={field} name="q" placeholder="Toán lớp 9, IELTS..." type="search" />
        </Field>
        <Field icon="menu_book" label="Môn học">
          <select className={`${field} min-h-6`} name="subjectId">
            <option value="">Tất cả môn</option>
            {subjects.map((subject) => (
              <option key={subject.id} value={subject.id}>
                {subject.name}
              </option>
            ))}
          </select>
        </Field>
        <Field icon="school" label="Cấp học">
          <select className={`${field} min-h-6`} name="level">
            <option value="">Tất cả cấp học</option>
            <option value="PRIMARY">Tiểu học</option>
            <option value="LOWER_SECONDARY">Cấp 2 (THCS)</option>
            <option value="HIGH_SCHOOL">Cấp 3 (THPT)</option>
            <option value="UNIVERSITY">Đại học</option>
            <option value="EXAM_PREP">Luyện thi</option>
          </select>
        </Field>
        <Field icon="videocam" label="Hình thức">
          <select className={`${field} min-h-6`} name="teachingMode">
            <option value="">Tất cả hình thức</option>
            <option value="ONLINE">Online</option>
            <option value="OFFLINE">Trực tiếp</option>
          </select>
        </Field>
        <button className="home-btn home-btn-solid sm:col-span-2 lg:col-span-1 lg:ml-2" type="submit">
          Tìm gia sư
          <Icon className="!text-[20px]" name="arrow_forward" />
        </button>
      </form>
    </div>
  );
}

function Field({ children, icon, label }: { children: ReactNode; icon: string; label: string }) {
  return (
    <label className="flex min-w-0 items-center gap-3 rounded-2xl px-3.5 py-2.5 transition-colors focus-within:bg-[var(--surface-container)] hover:bg-[var(--surface-container)] lg:rounded-xl">
      <Icon className="!text-[22px] text-[var(--primary)] lg:max-xl:!hidden" name={icon} />
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-[var(--on-surface-variant)]">{label}</span>
        {children}
      </span>
    </label>
  );
}
