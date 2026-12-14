/** Study figures and a plan, computed from stored results only. */

export type TopicFigure = {
  id: string;
  title: string;
  course: string;
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COVERED';
  /** From marked work; null when nothing on this topic was marked. */
  percent: number | null;
  marked: number;
};

export type AnalyticsInput = {
  now: Date;
  topics: TopicFigure[];
  assignments: Array<{
    id: string;
    title: string;
    dueAt: Date | null;
    submittedAt: Date | null;
    gradedAt: Date | null;
  }>;
  quizzes: Array<{ setId: string; title: string; score: number; max: number }>;
  cardsDue: Array<{ setId: string; title: string; due: number }>;
  sessions: Array<{ bookingId: string; startsAt: Date; subject: string }>;
};

/** Below this share of the marks a topic is worth going over again. */
export const WEAK_PERCENT = 65;
const DAY = 86_400_000;

export type Priority = {
  kind: 'OVERDUE' | 'DUE_SOON' | 'WEAK_TOPIC' | 'QUIZ' | 'CARDS';
  title: string;
  reason: string;
  link: string;
};

export function analyse(input: AnalyticsInput) {
  const open = input.assignments.filter((item) => !item.submittedAt);
  const overdue = open.filter((item) => item.dueAt && item.dueAt < input.now);
  const dueSoon = open.filter(
    (item) =>
      item.dueAt &&
      item.dueAt >= input.now &&
      item.dueAt.getTime() - input.now.getTime() < 3 * DAY,
  );
  const weak = input.topics
    .filter((item) => item.percent !== null && item.percent < WEAK_PERCENT)
    .sort((a, b) => a.percent! - b.percent!);
  const answered = input.quizzes.filter((item) => item.max > 0);
  const quizMax = answered.reduce((sum, item) => sum + item.max, 0);

  const priorities: Priority[] = [
    ...overdue.map((item) => ({
      kind: 'OVERDUE' as const,
      title: item.title,
      reason: 'Bài đã quá hạn, chưa nộp',
      link: `/assignments/${item.id}`,
    })),
    ...dueSoon.map((item) => ({
      kind: 'DUE_SOON' as const,
      title: item.title,
      reason: 'Đến hạn trong 3 ngày',
      link: `/assignments/${item.id}`,
    })),
    ...weak.map((item) => ({
      kind: 'WEAK_TOPIC' as const,
      title: item.title,
      reason: `Đạt ${item.percent}% trên ${item.marked} bài đã chấm`,
      link: `/study?topic=${item.id}`,
    })),
    ...answered
      .filter((item) => (item.score / item.max) * 100 < WEAK_PERCENT)
      .map((item) => ({
        kind: 'QUIZ' as const,
        title: item.title,
        reason: `Lần làm gần nhất đúng ${item.score}/${item.max} câu`,
        link: `/study/${item.setId}`,
      })),
    ...input.cardsDue
      .filter((item) => item.due > 0)
      .map((item) => ({
        kind: 'CARDS' as const,
        title: item.title,
        reason: `${item.due} thẻ đến lịch ôn`,
        link: `/study/${item.setId}`,
      })),
  ];

  // At most two things a day keeps a week's plan one that can be followed.
  const plan = Array.from({ length: 7 }, (_, offset) => ({
    date: new Date(input.now.getTime() + offset * DAY),
    tasks: priorities.slice(offset * 2, offset * 2 + 2),
  })).filter((day) => day.tasks.length);

  return {
    topics: input.topics,
    weakTopics: weak,
    quizAccuracy: quizMax
      ? Math.round(
          (answered.reduce((sum, item) => sum + item.score, 0) / quizMax) * 100,
        )
      : null,
    quizzesAnswered: answered.length,
    cardsDue: input.cardsDue.reduce((sum, item) => sum + item.due, 0),
    assignments: {
      total: input.assignments.length,
      overdue: overdue.length,
      waiting: input.assignments.filter(
        (item) => item.submittedAt && !item.gradedAt,
      ).length,
      graded: input.assignments.filter((item) => item.gradedAt).length,
    },
    upcomingSessions: input.sessions,
    priorities,
    plan,
  };
}

export type Analytics = ReturnType<typeof analyse>;
