import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BookingStatus,
  PaymentStatus,
  PayoutStatus,
  TopicStatus,
} from '@prisma/client';
import { AuthenticatedUser } from '../auth/types/auth.types';
import type { ReportContent } from '../intelligence/report';
import { PrismaService } from '../prisma/prisma.service';
import { topicResults } from './grading';
import { ProgramAccess } from './program-access';
import { readProgramPolicy } from './program-policy';
import { summarise } from './program-summary';

/** One page of a course, the same for tutor, learner and follower. */
@Injectable()
export class ProgramViewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ProgramAccess,
  ) {}

  async detail(user: AuthenticatedUser, id: string) {
    const { enrollment, role, seesMoney } = await this.access.enrollment(
      user,
      id,
    );
    const [bookings, topics, changes, assignments, files, disputes, policy] =
      await Promise.all([
        this.prisma.booking.findMany({
          where: { programEnrollmentId: id, deletedAt: null },
          include: {
            payment: true,
            lesson: { include: { report: true } },
            topics: true,
          },
          orderBy: { startsAt: 'asc' },
        }),
        this.prisma.programTopic.findMany({
          where: { enrollmentId: id },
          orderBy: { position: 'asc' },
        }),
        this.prisma.planChange.findMany({
          where: { enrollmentId: id },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
        this.prisma.assignment.findMany({
          where: { enrollmentId: id },
          include: { submission: true },
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.learningFileLink.findMany({
          where: {
            enrollmentId: id,
            assignmentId: null,
            // A lesson plan is the tutor's working note.
            kind:
              role === 'TUTOR' ? undefined : { not: 'LESSON_PLAN' as const },
          },
          include: { file: true },
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.programDispute.findMany({
          where: { enrollmentId: id, userId: user.id },
          orderBy: { createdAt: 'desc' },
        }),
        readProgramPolicy(this.prisma),
      ]);

    const names = new Map(
      (
        await this.prisma.user.findMany({
          where: { id: { in: changes.map((item) => item.actorId) } },
          select: { id: true, fullName: true },
        })
      ).map((item) => [item.id, item.fullName]),
    );
    const summary = summarise(enrollment.status, bookings);
    const results = topicResults(
      assignments.map((item) => ({
        topicId: item.topicId,
        score: item.submission?.score ?? null,
        maxScore: item.submission?.maxScore ?? null,
        gradedAt: item.submission?.gradedAt ?? null,
      })),
    );
    const covered = topics.filter(
      (item) => item.status === TopicStatus.COVERED,
    ).length;
    const minutes = bookings.reduce((sum, item) => {
      const { startedAt, endedAt } = item.lesson ?? {};
      return startedAt && endedAt
        ? sum + Math.round((endedAt.getTime() - startedAt.getTime()) / 60_000)
        : sum;
    }, 0);
    const released = bookings.reduce(
      (sum, item) =>
        sum +
        (item.payment?.payoutStatus === PayoutStatus.RELEASED
          ? Number(item.payment.tutorPayoutAmount)
          : 0),
      0,
    );
    const fees = bookings.reduce(
      (sum, item) =>
        sum +
        (item.payment?.status === PaymentStatus.PAID
          ? Number(item.payment.platformFeeAmount)
          : 0),
      0,
    );
    const marked = assignments.filter((item) => item.submission?.gradedAt);

    return {
      id,
      role,
      state: summary.state,
      program: {
        title: enrollment.program.title,
        description: enrollment.program.description,
        objectives: enrollment.program.objectives,
        subject: enrollment.program.subject?.name ?? null,
        tutorName: enrollment.program.tutorProfile.user.fullName,
        learnerName: enrollment.learner.fullName,
        sessionMinutes: enrollment.program.sessionMinutes,
        weekdays: enrollment.program.weekdays,
        startTime: enrollment.program.startTime,
        startDate: enrollment.program.startDate.toISOString().slice(0, 10),
      },
      sessionCount: enrollment.sessionCount,
      cancelNoticeHours: policy.cancelNoticeHours,
      cancelReason: enrollment.cancelReason,
      canPay:
        role === 'LEARNER' &&
        enrollment.status === 'REGISTERED' &&
        enrollment.payerId === user.id,
      money: seesMoney
        ? {
            price: Number(enrollment.price),
            paid: summary.paid,
            refunded: summary.refunded,
            // What the platform keeps and the tutor earns is not the family's.
            released: role === 'TUTOR' ? released : null,
            platformFee: role === 'TUTOR' ? fees : null,
          }
        : null,
      stats: {
        total: enrollment.sessionCount,
        completed: summary.completed,
        upcoming: summary.upcoming,
        forfeited: summary.forfeited,
        refunded: summary.refundedSessions,
        studyMinutes: minutes,
        topicsTotal: topics.length,
        topicsCovered: covered,
        assignments: assignments.length,
        submitted: assignments.filter((item) => item.submission?.submittedAt)
          .length,
        graded: marked.length,
        averagePercent: marked.length
          ? Math.round(
              (marked.reduce(
                (sum, item) =>
                  sum +
                  (item.submission!.score ?? 0) /
                    (item.submission!.maxScore || 1),
                0,
              ) /
                marked.length) *
                100,
            )
          : null,
      },
      assessment: enrollment.assessment,
      goals: enrollment.goals,
      topics: topics.map((topic) => ({
        id: topic.id,
        stage: topic.stage,
        title: topic.title,
        status: topic.status,
        // Being taught a topic says nothing about having learnt it.
        result: results.get(topic.id) ?? null,
      })),
      sessions: bookings.map((booking) => ({
        bookingId: booking.id,
        startsAt: booking.startsAt.toISOString(),
        endsAt: booking.endsAt.toISOString(),
        status: booking.status,
        rescheduled: !!booking.rescheduledAt,
        charged:
          booking.status === BookingStatus.CANCELLED &&
          booking.payment?.status === PaymentStatus.PAID,
        started: !!booking.lesson?.startedAt,
        published: !!booking.lesson?.report?.published,
        topicIds: booking.topics.map((item) => item.topicId),
      })),
      comments: bookings.flatMap((booking) => {
        const published = booking.lesson?.report
          ?.published as unknown as ReportContent | null;
        return published?.tutorComment
          ? [
              {
                bookingId: booking.id,
                date: booking.startsAt.toISOString(),
                text: published.tutorComment,
              },
            ]
          : [];
      }),
      changes: changes.map((item) => ({
        id: item.id,
        actor: names.get(item.actorId) ?? null,
        summary: item.summary,
        at: item.createdAt.toISOString(),
      })),
      assignments: assignments.map((item) => ({
        id: item.id,
        kind: item.kind,
        title: item.title,
        topicId: item.topicId,
        dueAt: item.dueAt?.toISOString() ?? null,
        submittedAt: item.submission?.submittedAt?.toISOString() ?? null,
        gradedAt: item.submission?.gradedAt?.toISOString() ?? null,
        score: item.submission?.gradedAt ? item.submission.score : null,
        maxScore: item.submission?.gradedAt ? item.submission.maxScore : null,
        late:
          !!item.dueAt &&
          !!item.submission?.submittedAt &&
          item.submission.submittedAt > item.dueAt,
      })),
      files: files.map((item) => ({
        linkId: item.id,
        fileId: item.fileId,
        kind: item.kind,
        bookingId: item.bookingId,
        name: item.file.name,
        sizeBytes: item.file.sizeBytes,
      })),
      disputes: disputes.map((item) => ({
        id: item.id,
        message: item.message,
        status: item.status,
        resolution: item.resolution,
      })),
    };
  }

  async updatePlan(
    user: AuthenticatedUser,
    id: string,
    input: { assessment?: string; goals?: string },
  ) {
    const { role } = await this.access.enrollment(user, id);
    // The learner may set goals; only the tutor assesses.
    if (
      role === 'FOLLOWER' ||
      (role === 'LEARNER' && input.assessment !== undefined)
    ) {
      throw new ForbiddenException('you may not change this');
    }
    const changed = [
      input.assessment !== undefined ? 'đánh giá đầu vào' : null,
      input.goals !== undefined ? 'mục tiêu' : null,
    ].filter(Boolean);
    await this.prisma.$transaction([
      this.prisma.programEnrollment.update({
        where: { id },
        data: { assessment: input.assessment, goals: input.goals },
      }),
      this.change(id, user.id, `Cập nhật ${changed.join(' và ')}`),
    ]);
    return this.detail(user, id);
  }

  async addTopic(
    user: AuthenticatedUser,
    id: string,
    input: { stage: string; title: string },
  ) {
    await this.asTutor(user, id);
    const last = await this.prisma.programTopic.aggregate({
      where: { enrollmentId: id },
      _max: { position: true },
    });
    await this.prisma.$transaction([
      this.prisma.programTopic.create({
        data: {
          enrollmentId: id,
          stage: input.stage.trim(),
          title: input.title.trim(),
          position: (last._max.position ?? -1) + 1,
        },
      }),
      this.change(id, user.id, `Thêm chủ đề “${input.title.trim()}”`),
    ]);
    return this.detail(user, id);
  }

  async updateTopic(
    user: AuthenticatedUser,
    id: string,
    topicId: string,
    input: { stage?: string; title?: string; status?: TopicStatus },
  ) {
    await this.asTutor(user, id);
    const topic = await this.topic(id, topicId);
    const labels: Record<TopicStatus, string> = {
      NOT_STARTED: 'chưa học',
      IN_PROGRESS: 'đang học',
      COVERED: 'đã dạy xong',
    };
    await this.prisma.$transaction([
      this.prisma.programTopic.update({
        where: { id: topicId },
        data: input,
      }),
      this.change(
        id,
        user.id,
        input.status
          ? `“${topic.title}”: ${labels[input.status]}`
          : `Sửa chủ đề “${topic.title}”`,
      ),
    ]);
    return this.detail(user, id);
  }

  async removeTopic(user: AuthenticatedUser, id: string, topicId: string) {
    await this.asTutor(user, id);
    const topic = await this.topic(id, topicId);
    await this.prisma.$transaction([
      this.prisma.programTopic.delete({ where: { id: topicId } }),
      this.change(id, user.id, `Bỏ chủ đề “${topic.title}”`),
    ]);
    return this.detail(user, id);
  }

  /** Which topics a lesson is about. */
  async linkSession(
    user: AuthenticatedUser,
    id: string,
    bookingId: string,
    topicIds: string[],
  ) {
    await this.asTutor(user, id);
    const booking = await this.prisma.booking.findFirst({
      where: { id: bookingId, programEnrollmentId: id },
    });
    if (!booking) throw new NotFoundException('session not found');
    const known = await this.prisma.programTopic.count({
      where: { enrollmentId: id, id: { in: topicIds } },
    });
    if (known !== topicIds.length) {
      throw new NotFoundException('topic not found');
    }
    await this.prisma.$transaction([
      this.prisma.bookingTopic.deleteMany({ where: { bookingId } }),
      this.prisma.bookingTopic.createMany({
        data: topicIds.map((topicId) => ({ bookingId, topicId })),
      }),
    ]);
    return this.detail(user, id);
  }

  private async asTutor(user: AuthenticatedUser, id: string) {
    const { role } = await this.access.enrollment(user, id);
    if (role !== 'TUTOR') {
      throw new ForbiddenException('only the tutor may change the plan');
    }
  }

  private async topic(enrollmentId: string, topicId: string) {
    const topic = await this.prisma.programTopic.findFirst({
      where: { id: topicId, enrollmentId },
    });
    if (!topic) throw new NotFoundException('topic not found');
    return topic;
  }

  private change(enrollmentId: string, actorId: string, summary: string) {
    return this.prisma.planChange.create({
      data: { enrollmentId, actorId, summary },
    });
  }
}
