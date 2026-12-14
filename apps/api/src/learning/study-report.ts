import { BookingStatus, PaymentStatus } from '@prisma/client';
import type { ReportContent, Section } from '../intelligence/report';

export type ReportPeriod = 'week' | 'month';

/** Lessons are planned and read in Vietnam time, whatever the server uses. */
const OFFSET_MS = 7 * 3_600_000;

/** The Monday-to-Sunday week or calendar month that contains a date. */
export function periodRange(
  period: ReportPeriod,
  date?: string,
  now = new Date(),
) {
  const local = date
    ? new Date(`${date}T00:00:00Z`)
    : new Date(now.getTime() + OFFSET_MS);
  if (Number.isNaN(local.getTime())) return null;
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth();
  const monday = local.getUTCDate() - ((local.getUTCDay() + 6) % 7);
  const [from, to] =
    period === 'week'
      ? [Date.UTC(year, month, monday), Date.UTC(year, month, monday + 7)]
      : [Date.UTC(year, month, 1), Date.UTC(year, month + 1, 1)];
  return { from: new Date(from - OFFSET_MS), to: new Date(to - OFFSET_MS) };
}

export type ReportLesson = {
  id: string;
  status: BookingStatus;
  startsAt: Date;
  subject: string | null;
  tutorName: string;
  startedAt: Date | null;
  endedAt: Date | null;
  joinedAt: Date | null;
  /** Only what the tutor has published. */
  published: ReportContent | null;
  payment: { status: PaymentStatus; amount: number } | null;
};

const minutes = (lesson: ReportLesson) =>
  lesson.startedAt && lesson.endedAt
    ? Math.round(
        (lesson.endedAt.getTime() - lesson.startedAt.getTime()) / 60_000,
      )
    : 0;

export function buildReport(lessons: ReportLesson[], withPayments: boolean) {
  const held = lessons.filter((item) => item.startedAt);
  const written = lessons.filter((item) => item.published);
  const items = (section: Section) =>
    written.flatMap((lesson) =>
      lesson.published![section].map((item) => ({
        bookingId: lesson.id,
        subject: lesson.subject,
        text: item.text,
      })),
    );
  const notes = (field: 'tutorComment' | 'homework' | 'nextPlan') =>
    written
      .filter((lesson) => lesson.published![field])
      .map((lesson) => ({
        bookingId: lesson.id,
        subject: lesson.subject,
        date: lesson.startsAt.toISOString(),
        tutorName: lesson.tutorName,
        text: lesson.published![field],
      }));
  const bySubject = new Map<string, { lessons: number; minutes: number }>();
  for (const lesson of held) {
    const name = lesson.subject ?? 'Chưa rõ môn';
    const total = bySubject.get(name) ?? { lessons: 0, minutes: 0 };
    total.lessons += 1;
    total.minutes += minutes(lesson);
    bySubject.set(name, total);
  }
  const paid = (status: PaymentStatus) =>
    lessons.reduce(
      (sum, item) =>
        sum + (item.payment?.status === status ? item.payment.amount : 0),
      0,
    );

  return {
    totals: {
      scheduled: lessons.filter(
        (item) => item.status !== BookingStatus.CANCELLED,
      ).length,
      held: held.length,
      completed: lessons.filter(
        (item) => item.status === BookingStatus.COMPLETED,
      ).length,
      cancelled: lessons.filter(
        (item) => item.status === BookingStatus.CANCELLED,
      ).length,
      // Attendance is what the learner's side checked in to.
      checkedIn: held.filter((item) => item.joinedAt).length,
      minutes: held.reduce((sum, item) => sum + minutes(item), 0),
      published: written.length,
    },
    bySubject: [...bySubject].map(([name, total]) => ({ name, ...total })),
    sessions: lessons.map((item) => ({
      bookingId: item.id,
      startsAt: item.startsAt.toISOString(),
      subject: item.subject,
      tutorName: item.tutorName,
      status: item.status,
      held: !!item.startedAt,
      checkedIn: !!item.joinedAt,
      minutes: minutes(item),
      published: !!item.published,
    })),
    topics: items('topics'),
    keyKnowledge: items('keyKnowledge'),
    review: items('review'),
    exercises: items('exercises'),
    tutorComments: notes('tutorComment'),
    homework: notes('homework'),
    nextPlan: notes('nextPlan'),
    tuition: withPayments
      ? {
          paid: paid(PaymentStatus.PAID),
          pending: paid(PaymentStatus.PENDING),
          refunded: paid(PaymentStatus.REFUNDED),
        }
      : null,
  };
}
