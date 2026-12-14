"use client";

import { RoleDashboardShell } from "@/components/layouts/role-dashboard-shell";
import { CourseList } from "@/components/programs/course-list";
import { Loaded, muted, useResource } from "@/components/programs/shared";
import { Badge, Button, Card, PageHeader } from "@/components/ui";
import { money, scheduleText, send, type MyPrograms } from "@/lib/program-api";

const STATUS = { DRAFT: "Bản nháp", PUBLISHED: "Đang mở đăng ký", ARCHIVED: "Đã đóng" };

export default function TutorProgramsPage() {
  const { data, error, busy, act } = useResource<MyPrograms>("/programs/mine");

  return (
    <RoleDashboardShell active="programs" role="tutor">
      <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-6">
        <PageHeader description="Theo dõi gói học và học viên đã đăng ký." title="Chương trình học" />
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
                    </div>
                  </Card>
                ))}
              </section>
            </>
          )}
        </Loaded>
      </div>
    </RoleDashboardShell>
  );
}
