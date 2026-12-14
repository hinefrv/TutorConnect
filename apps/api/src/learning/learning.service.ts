import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { BookingStatus, Prisma, UserRole } from '@prisma/client';
import { learnerCapabilities } from '../access/access-policy';
import { AuthenticatedUser } from '../auth/types/auth.types';
import type { ReportContent } from '../intelligence/report';
import { PrismaService } from '../prisma/prisma.service';
import { enrollmentStatus, isExpired, lifecycleStage } from './lifecycle';
import { buildReport, periodRange, ReportPeriod } from './study-report';

const bookingInclude = {
  payment: true,
  subject: true,
  cancelledBy: { select: { role: true } },
} satisfies Prisma.BookingInclude;

const enrollmentInclude = {
  learner: true,
  tutorProfile: { include: { user: true } },
  bookings: {
    where: { deletedAt: null },
    include: bookingInclude,
    orderBy: { startsAt: 'asc' },
  },
} satisfies Prisma.EnrollmentInclude;

type Enrollment = Prisma.EnrollmentGetPayload<{
  include: typeof enrollmentInclude;
}>;

@Injectable()
export class LearningService {
  constructor(private readonly prisma: PrismaService) {}

  /** Where the account is in the customer lifecycle, and whose data it sees. */
  async me(user: AuthenticatedUser) {
    const learners = await this.accessibleLearners(user.id);
    const own = await this.prisma.enrollment.findMany({
      where: { learner: { OR: [{ userId: user.id }, { managerId: user.id }] } },
      include: enrollmentInclude,
    });
    const shared = learners.some((learner) => !learner.isSelf);

    return {
      stage: lifecycleStage(own.map((item) => enrollmentStatus(item.bookings))),
      workspaceUnlocked: own.length > 0 || shared,
      learners,
    };
  }

  async overview(user: AuthenticatedUser, learnerId?: string) {
    const summary = await this.me(user);
    const learner = learnerId
      ? summary.learners.find((item) => item.id === learnerId)
      : summary.learners[0];

    if (learnerId && !learner) {
      throw new ForbiddenException('learner access denied');
    }

    const enrollments = learner
      ? await this.prisma.enrollment.findMany({
          where: { learnerId: learner.id },
          include: enrollmentInclude,
          orderBy: { createdAt: 'desc' },
        })
      : [];
    const seesPayments =
      learner?.capabilities.includes('payments:view') ?? false;

    return {
      ...summary,
      learner: learner ?? null,
      capabilities: learner?.capabilities ?? [],
      enrollments: enrollments.map((item) => this.serializeEnrollment(item)),
      bookings: enrollments
        .flatMap((enrollment) =>
          enrollment.bookings.map((booking) => ({
            id: booking.id,
            status: booking.status,
            expired: isExpired(booking, new Date()),
            startsAt: booking.startsAt.toISOString(),
            endsAt: booking.endsAt.toISOString(),
            teachingMode: booking.teachingMode,
            subject: booking.subject?.name ?? null,
            cancelledBy: booking.cancelledBy?.role ?? null,
            tutor: this.serializeTutor(enrollment),
            payment:
              seesPayments && booking.payment
                ? {
                    id: booking.payment.id,
                    status: booking.payment.status,
                    amount: booking.payment.amount.toString(),
                  }
                : null,
          })),
        )
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    };
  }

  /**
   * A weekly or monthly report, assembled from what is already stored: the
   * schedule and the reports tutors have published. No model is called.
   */
  async report(
    user: AuthenticatedUser,
    query: {
      learnerId?: string;
      period: ReportPeriod;
      date?: string;
      subject?: string;
    },
  ) {
    const learners = await this.accessibleLearners(user.id);
    const learner = query.learnerId
      ? learners.find((item) => item.id === query.learnerId)
      : learners[0];
    if (!learner) throw new ForbiddenException('learner access denied');

    const range = periodRange(query.period, query.date);
    if (!range) throw new BadRequestException('invalid date');
    const bookings = await this.prisma.booking.findMany({
      where: {
        learnerId: learner.id,
        deletedAt: null,
        startsAt: { gte: range.from, lt: range.to },
      },
      orderBy: { startsAt: 'asc' },
      include: {
        payment: true,
        subject: true,
        tutorProfile: { include: { user: { select: { fullName: true } } } },
        lesson: { include: { report: true } },
      },
    });
    // Homework and tests marked in the period.
    const marked = await this.prisma.assignment.findMany({
      where: {
        enrollment: { learnerId: learner.id },
        submission: { gradedAt: { gte: range.from, lt: range.to } },
      },
      include: {
        submission: true,
        enrollment: { include: { program: { include: { subject: true } } } },
      },
      orderBy: { createdAt: 'asc' },
    });
    const subjectOf = (item: (typeof bookings)[number]) =>
      item.subject?.name ?? null;

    return {
      learner: { id: learner.id, fullName: learner.fullName },
      period: query.period,
      from: range.from.toISOString(),
      to: range.to.toISOString(),
      subject: query.subject ?? null,
      subjects: [
        ...new Set(bookings.map(subjectOf).filter((name) => name !== null)),
      ],
      work: marked
        .filter(
          (item) =>
            !query.subject ||
            item.enrollment.program.subject?.name === query.subject,
        )
        .map((item) => ({
          assignmentId: item.id,
          kind: item.kind,
          title: item.title,
          program: item.enrollment.program.title,
          score: item.submission!.score,
          maxScore: item.submission!.maxScore,
          feedback: item.submission!.feedback,
        })),
      ...buildReport(
        bookings
          .filter((item) => !query.subject || subjectOf(item) === query.subject)
          .map((item) => ({
            id: item.id,
            status: item.status,
            startsAt: item.startsAt,
            subject: subjectOf(item),
            tutorName: item.tutorProfile.user.fullName,
            startedAt: item.lesson?.startedAt ?? null,
            endedAt: item.lesson?.endedAt ?? null,
            joinedAt: item.lesson?.learnerJoinedAt ?? null,
            published:
              (item.lesson?.report?.published as ReportContent | null) ?? null,
            payment: item.payment
              ? {
                  status: item.payment.status,
                  amount: Number(item.payment.amount),
                }
              : null,
          })),
        learner.capabilities.includes('payments:view'),
      ),
    };
  }

  async teachingStudents(user: AuthenticatedUser) {
    if (user.role !== UserRole.TUTOR) {
      throw new ForbiddenException('only tutors can view their students');
    }

    const enrollments = await this.prisma.enrollment.findMany({
      where: { tutorProfile: { userId: user.id } },
      include: enrollmentInclude,
      orderBy: { createdAt: 'desc' },
    });

    return enrollments.map((item) => ({
      ...this.serializeEnrollment(item),
      learner: { id: item.learner.id, fullName: item.learner.fullName },
    }));
  }

  private async accessibleLearners(userId: string) {
    const learners = await this.prisma.learnerProfile.findMany({
      where: {
        OR: [
          { userId },
          { managerId: userId },
          { grants: { some: { userId, revokedAt: null } } },
        ],
      },
      include: { grants: { where: { userId } } },
      orderBy: { createdAt: 'asc' },
    });

    return learners
      .map((learner) => ({
        id: learner.id,
        fullName: learner.fullName,
        isSelf: learner.userId === userId,
        capabilities: learnerCapabilities(userId, learner),
      }))
      .sort((a, b) => Number(b.isSelf) - Number(a.isSelf));
  }

  private serializeTutor(enrollment: Enrollment) {
    return {
      id: enrollment.tutorProfile.id,
      fullName: enrollment.tutorProfile.user.fullName,
      headline: enrollment.tutorProfile.headline,
      avatarUrl: enrollment.tutorProfile.avatarUrl,
    };
  }

  private serializeEnrollment(enrollment: Enrollment) {
    const now = new Date();
    const upcoming = enrollment.bookings.filter(
      (booking) =>
        (booking.status === BookingStatus.PENDING ||
          booking.status === BookingStatus.CONFIRMED) &&
        booking.startsAt > now,
    );
    const subjects = new Set(
      enrollment.bookings.flatMap((booking) =>
        booking.subject ? [booking.subject.name] : [],
      ),
    );

    return {
      id: enrollment.id,
      status: enrollmentStatus(enrollment.bookings, now),
      since: enrollment.createdAt.toISOString(),
      tutor: this.serializeTutor(enrollment),
      subjects: [...subjects],
      completedSessions: enrollment.bookings.filter(
        (booking) => booking.status === BookingStatus.COMPLETED,
      ).length,
      upcomingSessions: upcoming.length,
      nextBooking: upcoming[0]
        ? {
            id: upcoming[0].id,
            startsAt: upcoming[0].startsAt.toISOString(),
          }
        : null,
      latestBookingId: enrollment.bookings.at(-1)?.id ?? null,
    };
  }
}
