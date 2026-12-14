"use client";

import { useRouter } from "next/navigation";
import { LearningPage } from "@/components/learning/learning-page";
import { CourseList } from "@/components/programs/course-list";
import { Loaded, muted, useResource } from "@/components/programs/shared";
import { Button, Card } from "@/components/ui";
import { lessonRequest } from "@/lib/lesson-api";
import type { LearningOverview } from "@/lib/learning-api";
import { day, money, scheduleText, send, type MyPrograms, type Program } from "@/lib/program-api";

function Programs({ overview }: { overview: LearningOverview }) {
  const router = useRouter();
  const learnerId = overview.learner?.id;
  const mine = useResource<MyPrograms>(`/programs/mine${learnerId ? `?learnerId=${learnerId}` : ""}`);
  const offers = useResource<Program[]>("/programs/offers");
  // A new member has no learner record yet; someone only following may not register.
  const canRegister = !learnerId || overview.capabilities.includes("lessons:manage");

  return (
    <>
      <Loaded data={mine.data} error={mine.error}>
        {(value) => <CourseList base="/programs" courses={value.enrollments} empty="Chưa đăng ký chương trình nào." />}
      </Loaded>

      {canRegister ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Chương trình đang mở đăng ký</h2>
          <Loaded data={offers.data} error={offers.error}>
            {(value) =>
              value.length ? (
                <ul className="grid gap-4 md:grid-cols-2">
                  {value.map((program) => (
                    <li className="min-w-0" key={program.id}>
                      <Card className="flex h-full flex-col gap-2 text-sm">
                        <h3 className="break-words text-base font-semibold">{program.title}</h3>
                        <p className={muted}>
                          {program.subject ?? "Chưa rõ môn"} · {program.tutorName}
                          {program.proposedLearnerId ? " · đề xuất riêng cho bạn" : ""}
                        </p>
                        <p className="break-words">{program.description}</p>
                        <p className="break-words"><span className="font-medium">Mục tiêu:</span> {program.objectives}</p>
                        <p>
                          {program.sessionCount} buổi × {program.sessionMinutes} phút · {scheduleText(program.weekdays, program.startTime)} · từ {day(program.startDate)}
                        </p>
                        <p className="font-semibold">{money(program.price)}</p>
                        <Button
                          className="mt-auto"
                          disabled={offers.busy}
                          onClick={() =>
                            void offers.act(async () => {
                              const { id } = await send<{ id: string }>(`/programs/${program.id}/register`, "POST", { learnerId });
                              await lessonRequest(`/enrollments/${id}`);
                              router.push(`/programs/${id}`);
                            })
                          }
                        >
                          Đăng ký
                        </Button>
                      </Card>
                    </li>
                  ))}
                </ul>
              ) : (
                <Card className={muted}>Hiện chưa có chương trình nào.</Card>
              )
            }
          </Loaded>
        </section>
      ) : null}
    </>
  );
}

export default function ProgramsPage() {
  return (
    <LearningPage active="programs" description="Chương trình nhiều buổi, lộ trình và bài tập." title="Chương trình học">
      {(overview) => <Programs key={overview.learner?.id} overview={overview} />}
    </LearningPage>
  );
}
