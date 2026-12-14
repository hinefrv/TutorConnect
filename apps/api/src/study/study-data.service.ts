import { Injectable } from '@nestjs/common';
import { BookingStatus, Prisma, StudyKind } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { topicResults } from '../programs/grading';
import { analyse, AnalyticsInput } from './analytics';
import type { StudyContext } from './study-identity';

/** The business figures of one learner or one tutor, read with code. */
@Injectable()
export class StudyDataService {
  constructor(private readonly prisma: PrismaService) {}

  private courses(context: StudyContext): Prisma.ProgramEnrollmentWhereInput {
    return context.scope.kind === 'LEARNER'
      ? { learnerId: context.scope.learnerId }
      : { program: { tutorProfileId: context.scope.tutorProfileId } };
  }

  private bookings(context: StudyContext): Prisma.BookingWhereInput {
    return context.scope.kind === 'LEARNER'
      ? { learnerId: context.scope.learnerId, deletedAt: null }
      : { tutorProfileId: context.scope.tutorProfileId, deletedAt: null };
  }

  async schedule(context: StudyContext, days = 14) {
    const now = new Date();
    const rows = await this.prisma.booking.findMany({
      where: {
        ...this.bookings(context),
        status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
        startsAt: {
          gte: now,
          lte: new Date(now.getTime() + days * 86_400_000),
        },
      },
      include: {
        subject: true,
        learner: { select: { fullName: true } },
        tutorProfile: { include: { user: { select: { fullName: true } } } },
      },
      orderBy: { startsAt: 'asc' },
      take: 50,
    });
    return rows.map((row) => ({
      bookingId: row.id,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      status: row.status,
      subject: row.subject?.name ?? 'Buổi học',
      tutor: row.tutorProfile.user.fullName,
      learner: row.learner?.fullName ?? null,
    }));
  }

  /** Courses with their topics and how marked work on each has gone. */
  async courseProgress(context: StudyContext) {
    const rows = await this.prisma.programEnrollment.findMany({
      where: this.courses(context),
      include: {
        program: { select: { title: true } },
        learner: { select: { fullName: true } },
        topics: { orderBy: { position: 'asc' } },
        assignments: { include: { submission: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    return rows.map((row) => {
      const results = topicResults(
        row.assignments.map((item) => ({
          topicId: item.topicId,
          score: item.submission?.score ?? null,
          maxScore: item.submission?.maxScore ?? null,
          gradedAt: item.submission?.gradedAt ?? null,
        })),
      );
      return {
        enrollmentId: row.id,
        course: row.program.title,
        learner: row.learner.fullName,
        status: row.status,
        topics: row.topics.map((topic) => ({
          id: topic.id,
          title: topic.title,
          course: row.program.title,
          status: topic.status,
          percent: results.get(topic.id)?.percent ?? null,
          marked: results.get(topic.id)?.count ?? 0,
        })),
        assignments: row.assignments.map((item) => ({
          id: item.id,
          title: item.title,
          kind: item.kind,
          dueAt: item.dueAt,
          submittedAt: item.submission?.submittedAt ?? null,
          gradedAt: item.submission?.gradedAt ?? null,
          score: item.submission?.gradedAt ? item.submission.score : null,
          maxScore: item.submission?.gradedAt ? item.submission.maxScore : null,
        })),
      };
    });
  }

  /** The learner's study figures, with the plan made from them. */
  async analytics(context: StudyContext, userId: string) {
    const now = new Date();
    const [courses, sessions, sets] = await Promise.all([
      this.courseProgress(context),
      this.schedule(context, 7),
      this.prisma.studySet.findMany({
        where: {
          ownerId: userId,
          learnerId: context.learner?.id ?? null,
          kind: { in: [StudyKind.QUIZ, StudyKind.FLASHCARDS] },
        },
        include: {
          attempts: { orderBy: { createdAt: 'desc' }, take: 1 },
          reviews: true,
        },
      }),
    ]);
    const input: AnalyticsInput = {
      now,
      topics: courses.flatMap((course) => course.topics),
      assignments: courses.flatMap((course) => course.assignments),
      quizzes: sets.flatMap((set) =>
        set.attempts[0]
          ? [
              {
                setId: set.id,
                title: set.title,
                score: set.attempts[0].score,
                max: set.attempts[0].maxScore,
              },
            ]
          : [],
      ),
      cardsDue: sets
        .filter((set) => set.kind === StudyKind.FLASHCARDS)
        .map((set) => {
          const cards =
            (set.content as { cards?: unknown[] }).cards?.length ?? 0;
          const later = set.reviews.filter((item) => item.dueAt > now).length;
          return { setId: set.id, title: set.title, due: cards - later };
        }),
      sessions,
    };
    return analyse(input);
  }
}
