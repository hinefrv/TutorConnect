import Link from "next/link";
import { Badge, Card } from "@/components/ui";
import { COURSE_STATE, money, type CourseSummary } from "@/lib/program-api";
import { link, muted } from "./shared";

export function CourseList({ base, courses, empty }: { base: string; courses: CourseSummary[]; empty: string }) {
  if (!courses.length) return <Card className={muted}>{empty}</Card>;
  return (
    <ul className="grid gap-4 md:grid-cols-2">
      {courses.map((course) => (
        <li className="min-w-0" key={course.id}>
          <Card className="flex h-full flex-col gap-2 text-sm">
            <div className="flex flex-wrap items-start gap-2">
              <Link className={`${link} min-w-0 flex-1 break-words text-base`} href={`${base}/${course.id}`}>
                {course.title}
              </Link>
              <Badge tone={COURSE_STATE[course.state].tone}>{COURSE_STATE[course.state].label}</Badge>
            </div>
            <p className={muted}>
              {course.subject ?? "Chưa rõ môn"} · Gia sư {course.tutorName} · Người học {course.learnerName}
            </p>
            <p>
              Đã học {course.completed}/{course.sessionCount} buổi · còn {course.upcoming}
              {course.price === null ? "" : ` · ${money(course.price)}`}
            </p>
          </Card>
        </li>
      ))}
    </ul>
  );
}
