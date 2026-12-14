"use client";

import { useEffect, useState, type FormEvent } from "react";
import { RoleDashboardShell } from "@/components/layouts/role-dashboard-shell";
import { CourseList } from "@/components/programs/course-list";
import { input, Loaded, muted, useResource } from "@/components/programs/shared";
import { Badge, Button, Card, PageHeader } from "@/components/ui";
import { money, scheduleText, send, WEEKDAYS, type MyPrograms, type Program, type ProgramInput } from "@/lib/program-api";
import { getSubjects, type Subject } from "@/lib/tutor-api";

const STATUS = { DRAFT: "Bản nháp", PUBLISHED: "Đang mở đăng ký", ARCHIVED: "Đã đóng" };

/** One topic per line, "Giai đoạn | Chủ đề". */
const parseOutline = (value: string) =>
  value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [first, ...rest] = line.split("|");
      return rest.length ? { stage: first.trim(), title: rest.join("|").trim() } : { stage: "", title: first.trim() };
    });

function ProgramForm({ program, students, busy, onSave, onCancel }: { program?: Program; students: MyPrograms["students"]; busy: boolean; onSave: (input: ProgramInput) => Promise<boolean>; onCancel?: () => void }) {
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [weekdays, setWeekdays] = useState<number[]>(program?.weekdays ?? [2, 5]);
  useEffect(() => {
    getSubjects().then(setSubjects).catch(() => undefined);
  }, []);

  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const value = (name: string) => String(new FormData(form).get(name) ?? "").trim();
    const saved = await onSave({
      title: value("title"),
      description: value("description"),
      objectives: value("objectives"),
      subjectId: value("subjectId") || undefined,
      sessionCount: Number(value("sessionCount")),
      sessionMinutes: Number(value("sessionMinutes")),
      price: Number(value("price")),
      weekdays,
      startTime: value("startTime"),
      startDate: value("startDate"),
      teachingMode: value("teachingMode") as "ONLINE" | "OFFLINE",
      outline: parseOutline(value("outline")),
      proposedLearnerId: value("proposedLearnerId") || undefined,
    });
    if (saved && !program) form.reset();
  }

  return (
    // The key makes the fields refill once the subject list has arrived.
    <form className="space-y-3 text-sm font-medium" key={subjects.length} onSubmit={handle}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Tên chương trình<input className={input} defaultValue={program?.title} maxLength={150} minLength={5} name="title" required /></label>
        <label>Môn học<select className={input} defaultValue={program?.subjectId ?? ""} name="subjectId"><option value="">Chưa chọn</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label>Số buổi<input className={input} defaultValue={program?.sessionCount ?? 24} max={100} min={1} name="sessionCount" required type="number" /></label>
        <label>Phút mỗi buổi<input className={input} defaultValue={program?.sessionMinutes ?? 90} max={240} min={30} name="sessionMinutes" required type="number" /></label>
        <label>Học phí cả gói (đ)<input className={input} defaultValue={program?.price} min={1000} name="price" required step={1000} type="number" /></label>
        <label>Hình thức<select className={input} defaultValue={program?.teachingMode === "OFFLINE" ? "OFFLINE" : "ONLINE"} name="teachingMode"><option value="ONLINE">Trực tuyến</option><option value="OFFLINE">Trực tiếp</option></select></label>
        <label>Giờ học<input className={input} defaultValue={program?.startTime ?? "19:00"} name="startTime" required type="time" /></label>
        <label>Ngày bắt đầu<input className={input} defaultValue={program?.startDate} name="startDate" required type="date" /></label>
      </div>
      <fieldset>
        <legend>Các ngày học trong tuần</legend>
        <div className="mt-1 flex flex-wrap gap-3 font-normal">
          {WEEKDAYS.map((label, index) => (
            <label className="flex items-center gap-1.5" key={label}>
              <input checked={weekdays.includes(index)} onChange={(e) => setWeekdays(e.target.checked ? [...weekdays, index] : weekdays.filter((d) => d !== index))} type="checkbox" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block">Mô tả<textarea className={`${input} min-h-20`} defaultValue={program?.description} maxLength={4000} name="description" required /></label>
      <label className="block">Mục tiêu<textarea className={`${input} min-h-16`} defaultValue={program?.objectives} maxLength={4000} name="objectives" required /></label>
      <label className="block">Lộ trình dự kiến (mỗi dòng: Giai đoạn | Chủ đề)<textarea className={`${input} min-h-24`} defaultValue={program?.outline.map((item) => (item.stage ? `${item.stage} | ${item.title}` : item.title)).join("\n")} name="outline" /></label>
      <label className="block">
        Đề xuất riêng cho học viên
        <select className={input} defaultValue={program?.proposedLearnerId ?? ""} name="proposedLearnerId">
          <option value="">Mở cho mọi người</option>
          {students.map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}
        </select>
      </label>
      {program ? <p className={`${muted} font-normal`}>Sửa chương trình sẽ huỷ các đăng ký chưa thanh toán. Gói đã thanh toán giữ nguyên giá và lịch.</p> : null}
      <div className="flex gap-2">
        <Button disabled={busy || !weekdays.length} type="submit">{program ? "Lưu thay đổi" : "Tạo bản nháp"}</Button>
        {onCancel ? <Button onClick={onCancel} variant="outline">Đóng</Button> : null}
      </div>
    </form>
  );
}

export default function TutorProgramsPage() {
  const { data, error, busy, act } = useResource<MyPrograms>("/programs/mine");
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <RoleDashboardShell active="programs" role="tutor">
      <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-6">
        <PageHeader description="Tạo gói học dài hạn và theo dõi học viên đã đăng ký." title="Chương trình học" />
        <Loaded data={data} error={error}>
          {(value) => (
            <>
              <section className="space-y-3">
                <h2 className="text-lg font-semibold">Học viên đã đăng ký</h2>
                <CourseList base="/tutor/programs" courses={value.enrollments} empty="Chưa có đăng ký nào." />
              </section>
              <section className="space-y-3">
                <h2 className="text-lg font-semibold">Chương trình của bạn</h2>
                {value.programs.map((program) => (
                  <Card className="space-y-2 text-sm" key={program.id}>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="min-w-0 flex-1 break-words text-base font-semibold">{program.title}</h3>
                      <Badge tone={program.status === "PUBLISHED" ? "success" : "neutral"}>{STATUS[program.status]}</Badge>
                    </div>
                    <p className={muted}>{program.sessionCount} buổi × {program.sessionMinutes} phút · {scheduleText(program.weekdays, program.startTime)} · {money(program.price)}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button disabled={busy} onClick={() => void act(() => send(`/programs/${program.id}/${program.status === "PUBLISHED" ? "archive" : "publish"}`, "POST"))} size="sm">
                        {program.status === "PUBLISHED" ? "Đóng đăng ký" : "Công bố"}
                      </Button>
                      <Button onClick={() => setEditing(editing === program.id ? null : program.id)} size="sm" variant="outline">Sửa</Button>
                    </div>
                    {editing === program.id ? (
                      <ProgramForm
                        busy={busy}
                        onCancel={() => setEditing(null)}
                        onSave={async (body) => {
                          const saved = await act(() => send(`/programs/${program.id}`, "PUT", body));
                          if (saved) setEditing(null);
                          return saved;
                        }}
                        program={program}
                        students={value.students}
                      />
                    ) : null}
                  </Card>
                ))}
                <Card>
                  <details open={!value.programs.length}>
                    <summary className="cursor-pointer font-semibold text-[var(--primary)]">Tạo chương trình mới</summary>
                    <div className="mt-3">
                      <ProgramForm busy={busy} onSave={(body) => act(() => send("/programs", "POST", body))} students={value.students} />
                    </div>
                  </details>
                </Card>
              </section>
            </>
          )}
        </Loaded>
      </div>
    </RoleDashboardShell>
  );
}
