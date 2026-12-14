import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  JobStatus,
  NotificationType,
  Prisma,
  RecordingStatus,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { learnerCapabilities } from '../access/access-policy';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { readFamilyPolicy } from '../family/family-policy';
import { LessonsService } from '../lessons/lessons.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  applyEdit,
  emptyContent,
  ReportContent,
  SECTIONS,
  withoutSources,
} from './report';
import {
  aiConsent,
  onLessonReady,
  queueSummary,
  readAiSettings,
} from './summary-queue';

const content = (value: Prisma.JsonValue | undefined | null) =>
  value ? (value as unknown as ReportContent) : null;

@Injectable()
export class RecordsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lessons: LessonsService,
  ) {}

  /** One record, shaped by who is asking. */
  async view(user: AuthenticatedUser, bookingId: string) {
    const { booking, viewer } = await this.lessons.access(user, bookingId);
    const lesson = booking.lesson;
    const tutor = viewer === 'TUTOR';
    const inside = viewer !== 'FOLLOWER';
    const reads = await this.lessons.readsRecords(user, booking, viewer);

    const [report, job, note, recordings, settings] = await Promise.all([
      lesson
        ? this.prisma.lessonReport.findUnique({
            where: { lessonId: lesson.id },
          })
        : null,
      lesson
        ? this.prisma.summaryJob.findUnique({ where: { lessonId: lesson.id } })
        : null,
      lesson && inside
        ? this.prisma.lessonNote.findUnique({
            where: {
              lessonId_userId: { lessonId: lesson.id, userId: user.id },
            },
          })
        : null,
      this.prisma.recording.findMany({
        where:
          lesson && reads
            ? { lessonId: lesson.id, status: RecordingStatus.UPLOADED }
            : { id: { in: [] } },
        orderBy: { createdAt: 'asc' },
        include: {
          job: true,
          segments: {
            orderBy: { startMs: 'asc' },
            include: { _count: { select: { edits: true } } },
          },
        },
      }),
      readAiSettings(this.prisma),
    ]);

    if (!inside && recordings.length) {
      await this.lessons.logFollowerRead(user, booking.learner!.id);
    }
    const draft = content(report?.draft);
    const published = content(report?.published);
    const consent = aiConsent(lesson?.consents ?? []);
    const mine = lesson?.consents.find(
      (item) => item.userId === user.id && !item.revokedAt,
    );

    return {
      bookingId,
      viewer,
      canReadRecords: reads,
      lesson: {
        subject: booking.subject?.name ?? null,
        tutorName: booking.tutorProfile.user.fullName,
        learnerName: booking.learner?.fullName ?? booking.student.fullName,
        startsAt: booking.startsAt.toISOString(),
        startedAt: lesson?.startedAt?.toISOString() ?? null,
        durationMinutes:
          lesson?.startedAt && lesson.endedAt
            ? Math.round(
                (lesson.endedAt.getTime() - lesson.startedAt.getTime()) / 60000,
              )
            : null,
      },
      recordings: recordings.map((recording) => ({
        id: recording.id,
        createdAt: recording.createdAt.toISOString(),
        durationSeconds: recording.durationSeconds,
        audioAvailable: !recording.audioDeletedAt,
        markers: recording.markers as number[],
        status: recording.job?.status ?? null,
        segments: recording.segments.map((segment) => ({
          id: segment.id,
          startMs: segment.startMs,
          text: segment.editedText ?? segment.text,
          // How the transcript was corrected stays with the lesson's people.
          original: inside && segment.editedText ? segment.text : null,
          edits: inside ? segment._count.edits : 0,
          highlighted: !!segment.highlightedBy,
        })),
      })),
      note: inside ? (note?.content ?? '') : null,
      report: {
        // Learners and followers see nothing until the tutor publishes.
        draft: tutor ? (draft ?? emptyContent()) : null,
        published: published
          ? reads
            ? published
            : withoutSources(published)
          : null,
        publishedAt: report?.publishedAt?.toISOString() ?? null,
        unpublishedChanges:
          tutor &&
          !!published &&
          JSON.stringify(draft) !== JSON.stringify(published),
        aiGenerated: !!report?.aiDraft,
        generatedAt: report?.generatedAt?.toISOString() ?? null,
      },
      ai: inside
        ? {
            enabled: settings.enabled,
            tutorAgreed: consent.tutor,
            learnerAgreed: consent.learner,
            mine: !!mine?.aiGrantedAt,
            canAgree: !!mine && !mine.aiGrantedAt,
            needsRecordingConsent: !mine,
            job: job ? { status: job.status, errorCode: job.errorCode } : null,
          }
        : null,
    };
  }

  async setAiConsent(
    user: AuthenticatedUser,
    bookingId: string,
    agree: boolean,
  ) {
    const { booking } = await this.lessons.participant(user, bookingId);
    const lesson = booking.lesson;
    if (agree) {
      const { count } = await this.prisma.recordingConsent.updateMany({
        where: { lessonId: lesson?.id ?? '', userId: user.id, revokedAt: null },
        data: { aiGrantedAt: new Date() },
      });
      if (!count) {
        throw new ConflictException('Bạn cần đồng ý ghi âm trước.');
      }
      await onLessonReady(this.prisma, lesson!.id);
    } else if (lesson) {
      const mine = await this.prisma.recordingConsent.findUnique({
        where: { lessonId_userId: { lessonId: lesson.id, userId: user.id } },
      });
      if (mine) {
        await this.prisma.$transaction([
          this.prisma.recordingConsent.updateMany({
            where: { lessonId: lesson.id, party: mine.party },
            data: { aiGrantedAt: null },
          }),
          this.prisma.summaryJob.updateMany({
            where: {
              lessonId: lesson.id,
              status: { in: [JobStatus.QUEUED, JobStatus.PROCESSING] },
            },
            data: {
              status: JobStatus.CANCELLED,
              errorCode: 'consent',
              lockToken: null,
              lockedUntil: null,
              finishedAt: new Date(),
            },
          }),
        ]);
      }
    }
    return this.view(user, bookingId);
  }

  async requestSummary(user: AuthenticatedUser, bookingId: string) {
    const lesson = await this.tutorLesson(user, bookingId);
    const settings = await readAiSettings(this.prisma);
    if (!settings.enabled) {
      throw new ConflictException('Quản trị viên đang tắt tính năng tóm tắt.');
    }
    if (!aiConsent(lesson.consents).complete) {
      throw new ForbiddenException(
        'Cần cả gia sư và học viên đồng ý gửi bản chép lời cho dịch vụ AI.',
      );
    }
    const job = await this.prisma.summaryJob.findUnique({
      where: { lessonId: lesson.id },
    });
    if (
      job?.status === JobStatus.QUEUED ||
      job?.status === JobStatus.PROCESSING
    ) {
      throw new ConflictException('Đang tổng hợp, bạn chờ một chút.');
    }
    const segments = await this.prisma.transcriptSegment.count({
      where: { recording: { lessonId: lesson.id } },
    });
    if (!segments)
      throw new ConflictException('Buổi học chưa có bản chép lời.');
    await queueSummary(this.prisma, lesson.id, user.id);
    return this.view(user, bookingId);
  }

  async saveReport(
    user: AuthenticatedUser,
    bookingId: string,
    edit: Parameters<typeof applyEdit>[1],
  ) {
    const lesson = await this.tutorLesson(user, bookingId);
    const report = await this.prisma.lessonReport.findUnique({
      where: { lessonId: lesson.id },
    });
    const next = applyEdit(
      content(report?.draft) ?? emptyContent(),
      edit,
      randomUUID,
    );
    await this.prisma.lessonReport.upsert({
      where: { lessonId: lesson.id },
      create: { lessonId: lesson.id, draft: next },
      update: { draft: next },
    });
    return this.view(user, bookingId);
  }

  /** The tutor's confirmation: only now does anyone else see the content. */
  async publish(user: AuthenticatedUser, bookingId: string) {
    const lesson = await this.tutorLesson(user, bookingId);
    const report = await this.prisma.lessonReport.findUnique({
      where: { lessonId: lesson.id },
    });
    const draft = content(report?.draft);
    const empty =
      !draft ||
      (SECTIONS.every((section) => !draft[section].length) &&
        !draft.tutorComment &&
        !draft.homework &&
        !draft.nextPlan);
    if (empty) throw new BadRequestException('Báo cáo đang trống.');

    const booking = await this.prisma.booking.findUniqueOrThrow({
      where: { id: bookingId },
      include: {
        learner: { include: { grants: { where: { revokedAt: null } } } },
      },
    });
    const readers = new Set(
      [
        booking.studentId,
        booking.learner?.userId,
        ...(booking.learner?.grants.map((item) => item.userId) ?? []),
      ].filter((id): id is string => !!id && id !== user.id),
    );
    await this.prisma.$transaction([
      this.prisma.lessonReport.update({
        where: { lessonId: lesson.id },
        data: {
          published: draft,
          publishedAt: new Date(),
          publishedById: user.id,
        },
      }),
      this.prisma.notification.createMany({
        data: [...readers].map((userId) => ({
          userId,
          type: NotificationType.LESSON_REPORT_PUBLISHED,
          title: 'Nhật ký buổi học đã sẵn sàng',
          body: 'Gia sư đã công bố nội dung và tài liệu của buổi học.',
          actionUrl: `/bookings/${bookingId}/record`,
        })),
      }),
    ]);
    return this.view(user, bookingId);
  }

  async saveNote(user: AuthenticatedUser, bookingId: string, text: string) {
    const { booking } = await this.lessons.participant(user, bookingId);
    if (!booking.lesson) {
      throw new ConflictException('Buổi học chưa bắt đầu.');
    }
    const key = { lessonId: booking.lesson.id, userId: user.id };
    await this.prisma.lessonNote.upsert({
      where: { lessonId_userId: key },
      create: { ...key, content: text },
      update: { content: text },
    });
    return { saved: true };
  }

  async editSegment(user: AuthenticatedUser, id: string, text: string) {
    const { segment, viewer } = await this.segment(user, id);
    if (viewer !== 'TUTOR') {
      throw new ForbiddenException('only the tutor corrects the transcript');
    }
    const next = text.trim();
    if (!next) throw new BadRequestException('empty text');
    const before = segment.editedText ?? segment.text;
    if (next !== before) {
      await this.prisma.$transaction([
        this.prisma.transcriptEdit.create({
          data: { segmentId: id, editorId: user.id, before, after: next },
        }),
        this.prisma.transcriptSegment.update({
          where: { id },
          // Returning to the machine's words clears the correction.
          data: { editedText: next === segment.text ? null : next },
        }),
      ]);
    }
    return { id, text: next };
  }

  async history(user: AuthenticatedUser, id: string) {
    const { segment } = await this.segment(user, id);
    const edits = await this.prisma.transcriptEdit.findMany({
      where: { segmentId: id },
      orderBy: { createdAt: 'asc' },
    });
    return {
      original: segment.text,
      edits: edits.map((item) => ({
        before: item.before,
        after: item.after,
        at: item.createdAt.toISOString(),
      })),
    };
  }

  async highlight(user: AuthenticatedUser, id: string, on: boolean) {
    await this.segment(user, id);
    await this.prisma.transcriptSegment.update({
      where: { id },
      data: { highlightedBy: on ? user.id : null },
    });
    return { id, highlighted: on };
  }

  /** The journal: one entry per lesson this account is connected to. */
  async journal(user: AuthenticatedUser, learnerId?: string) {
    if (learnerId) await this.assertKnows(user.id, learnerId);
    const lessons = await this.prisma.lessonRecord.findMany({
      where: {
        startedAt: { not: null },
        booking: {
          deletedAt: null,
          learnerId,
          OR: [
            { studentId: user.id },
            { tutorProfile: { userId: user.id } },
            {
              learner: {
                OR: [
                  { userId: user.id },
                  { managerId: user.id },
                  { grants: { some: { userId: user.id, revokedAt: null } } },
                ],
              },
            },
          ],
        },
      },
      orderBy: { startedAt: 'desc' },
      take: 100,
      include: {
        report: true,
        recordings: { where: { status: RecordingStatus.UPLOADED } },
        booking: {
          include: {
            subject: true,
            student: { select: { fullName: true } },
            learner: { include: { grants: true } },
            tutorProfile: {
              select: { userId: true, user: { select: { fullName: true } } },
            },
          },
        },
      },
    });

    const { followerRecordings } = await readFamilyPolicy(this.prisma);

    return lessons.map((lesson) => {
      const tutor = lesson.booking.tutorProfile.userId === user.id;
      const shown = content(
        tutor ? lesson.report?.draft : lesson.report?.published,
      );
      return {
        bookingId: lesson.bookingId,
        role: tutor ? 'TUTOR' : 'LEARNER',
        startedAt: lesson.startedAt!.toISOString(),
        durationMinutes: lesson.endedAt
          ? Math.round(
              (lesson.endedAt.getTime() - lesson.startedAt!.getTime()) / 60000,
            )
          : null,
        subject: lesson.booking.subject?.name ?? null,
        tutorName: lesson.booking.tutorProfile.user.fullName,
        learnerName:
          lesson.booking.learner?.fullName ?? lesson.booking.student.fullName,
        recordings:
          tutor ||
          lesson.booking.studentId === user.id ||
          this.countsRecordings(user.id, lesson.booking, followerRecordings)
            ? lesson.recordings.length
            : 0,
        status: lesson.report?.publishedAt
          ? 'PUBLISHED'
          : lesson.report
            ? 'DRAFT'
            : 'NONE',
        topics: shown?.topics.map((item) => item.text).slice(0, 4) ?? [],
      };
    });
  }

  private countsRecordings(
    userId: string,
    booking: {
      learner: Parameters<typeof learnerCapabilities>[1] | null;
    },
    followerRecordings: boolean,
  ) {
    if (!booking.learner) return false;
    const can = learnerCapabilities(userId, booking.learner);
    if (can.includes('lessons:manage')) return true;
    return followerRecordings && can.includes('records:view');
  }

  private async assertKnows(userId: string, learnerId: string) {
    const learner = await this.prisma.learnerProfile.findUnique({
      where: { id: learnerId },
      include: { grants: true },
    });
    if (!learner || !learnerCapabilities(userId, learner).length) {
      throw new ForbiddenException('learner access denied');
    }
  }

  private async tutorLesson(user: AuthenticatedUser, bookingId: string) {
    const { booking, viewer } = await this.lessons.access(user, bookingId);
    if (viewer !== 'TUTOR') {
      throw new ForbiddenException('only the tutor may change the report');
    }
    if (!booking.lesson?.startedAt) {
      throw new ConflictException('Buổi học chưa bắt đầu.');
    }
    return booking.lesson;
  }

  private async segment(user: AuthenticatedUser, id: string) {
    const segment = await this.prisma.transcriptSegment.findUnique({
      where: { id },
      include: {
        recording: { include: { lesson: { select: { bookingId: true } } } },
      },
    });
    if (!segment) throw new NotFoundException('segment not found');
    const { viewer } = await this.lessons.participant(
      user,
      segment.recording.lesson.bookingId,
    );
    return { segment, viewer };
  }
}
