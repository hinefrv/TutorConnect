import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BookingStatus,
  ConsentParty,
  JobStatus,
  PaymentStatus,
  Prisma,
  RecordingStatus,
} from '@prisma/client';
import { learnerCapabilities } from '../access/access-policy';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { readFamilyPolicy } from '../family/family-policy';
import { PrismaService } from '../prisma/prisma.service';
import {
  CONSENT_TERMS_VERSION,
  readSettings,
  RecordingSettings,
} from './recording-settings';

const MINUTE = 60_000;
/** A tutor who is running late may still open the lesson this long afterwards. */
const LATE_START_MS = 30 * MINUTE;

/** When each recording last sent audio; parts arrive every ten seconds. */
export const liveActivity = new Map<string, number>();
const LIVE_WINDOW_MS = 25_000;

const bookingInclude = {
  payment: true,
  subject: true,
  student: { select: { id: true, fullName: true } },
  tutorProfile: {
    select: { userId: true, user: { select: { fullName: true } } },
  },
  learner: { include: { grants: true } },
  lesson: {
    include: {
      consents: true,
      recordings: {
        where: { status: { not: RecordingStatus.DELETED } },
        include: { job: true, createdBy: { select: { fullName: true } } },
        orderBy: { createdAt: 'desc' as const },
      },
    },
  },
} satisfies Prisma.BookingInclude;

export type LessonBooking = Prisma.BookingGetPayload<{
  include: typeof bookingInclude;
}>;

/** TUTOR and LEARNER took part; a FOLLOWER may only see the schedule. */
export type LessonViewer = 'TUTOR' | 'LEARNER' | 'FOLLOWER';

export function viewerOf(
  userId: string,
  booking: LessonBooking,
): LessonViewer | null {
  if (booking.tutorProfile.userId === userId) return 'TUTOR';
  if (booking.studentId === userId) return 'LEARNER';
  if (!booking.learner) return null;
  const can = learnerCapabilities(userId, booking.learner);
  if (can.includes('lessons:manage')) return 'LEARNER';
  return can.includes('lessons:view') ? 'FOLLOWER' : null;
}

/** Recording needs a live yes from both sides of the lesson. */
export function consentState(
  consents: Array<{ party: ConsentParty; revokedAt: Date | null }>,
) {
  const has = (party: ConsentParty) =>
    consents.some((item) => item.party === party && !item.revokedAt);
  const tutor = has(ConsentParty.TUTOR);
  const learner = has(ConsentParty.LEARNER);
  return { tutor, learner, complete: tutor && learner };
}

/** Why a lesson cannot be opened right now, or null when it can. */
export function startBlockedReason(
  booking: {
    status: BookingStatus;
    startsAt: Date;
    endsAt: Date;
    payment: { status: PaymentStatus } | null;
  },
  settings: RecordingSettings,
  now = new Date(),
) {
  if (booking.status !== BookingStatus.CONFIRMED) {
    return 'Lịch học chưa được gia sư xác nhận hoặc đã đóng.';
  }
  if (booking.payment?.status !== PaymentStatus.PAID) {
    return 'Buổi học chưa được thanh toán.';
  }
  const opens =
    booking.startsAt.getTime() - settings.earlyStartMinutes * MINUTE;
  if (now.getTime() < opens) {
    return `Chỉ bắt đầu được từ ${settings.earlyStartMinutes} phút trước giờ học.`;
  }
  if (now.getTime() > booking.endsAt.getTime() + LATE_START_MS) {
    return 'Đã quá giờ của buổi học này.';
  }
  return null;
}

/** Why audio may not be added to a lesson, or null when it may. */
export function recordingBlockedReason(booking: LessonBooking) {
  const paid = booking.payment?.status === PaymentStatus.PAID;
  const open =
    booking.status === BookingStatus.CONFIRMED ||
    booking.status === BookingStatus.COMPLETED;
  if (!open || !paid) {
    return 'Chỉ ghi âm được buổi học đã xác nhận và thanh toán.';
  }
  if (!booking.lesson?.startedAt) return 'Buổi học chưa bắt đầu.';
  if (!consentState(booking.lesson.consents).complete) {
    return 'Cần cả gia sư và học viên đồng ý ghi âm.';
  }
  return null;
}

@Injectable()
export class LessonsService {
  constructor(private readonly prisma: PrismaService) {}

  /** The booking as this account may see it; anyone unrelated gets a 403. */
  async access(user: AuthenticatedUser, bookingId: string) {
    const booking = await this.prisma.booking.findFirst({
      where: { id: bookingId, deletedAt: null },
      include: bookingInclude,
    });
    if (!booking) throw new NotFoundException('booking not found');
    const viewer = viewerOf(user.id, booking);
    if (!viewer) throw new ForbiddenException('lesson access denied');
    return { booking, viewer };
  }

  async participant(user: AuthenticatedUser, bookingId: string) {
    const result = await this.access(user, bookingId);
    if (result.viewer === 'FOLLOWER') {
      throw new ForbiddenException('only the people in the lesson may do this');
    }
    return { booking: result.booking, viewer: result.viewer };
  }

  /**
   * Whether this account may open recordings and transcripts. A follower needs
   * the learner's permission, asked again on every request so that taking it
   * back works at once.
   */
  async readsRecords(
    user: AuthenticatedUser,
    booking: LessonBooking,
    viewer: LessonViewer,
  ) {
    if (viewer !== 'FOLLOWER') return true;
    if (!booking.learner) return false;
    const can = learnerCapabilities(user.id, booking.learner);
    if (!can.includes('records:view')) return false;
    return (await readFamilyPolicy(this.prisma)).followerRecordings;
  }

  /** The learner can see that a follower opened their lesson material. */
  async logFollowerRead(user: AuthenticatedUser, learnerId: string) {
    const recent = await this.prisma.familyEvent.findFirst({
      where: {
        learnerId,
        actorId: user.id,
        action: 'RECORDS_OPENED',
        createdAt: { gt: new Date(Date.now() - 60 * MINUTE) },
      },
    });
    if (recent) return;
    await this.prisma.familyEvent.create({
      data: { learnerId, actorId: user.id, action: 'RECORDS_OPENED' },
    });
  }

  async view(user: AuthenticatedUser, bookingId: string) {
    const { booking, viewer } = await this.access(user, bookingId);
    const settings = await readSettings(this.prisma);
    const lesson = booking.lesson;
    const consent = consentState(lesson?.consents ?? []);
    const inside = viewer !== 'FOLLOWER';
    const blocked = recordingBlockedReason(booking);
    const startReason = startBlockedReason(booking, settings);

    return {
      bookingId: booking.id,
      viewer,
      booking: {
        status: booking.status,
        startsAt: booking.startsAt.toISOString(),
        endsAt: booking.endsAt.toISOString(),
        teachingMode: booking.teachingMode,
        subject: booking.subject?.name ?? null,
        tutorName: booking.tutorProfile.user.fullName,
        learnerName: booking.learner?.fullName ?? booking.student.fullName,
        paymentStatus: inside ? (booking.payment?.status ?? null) : null,
      },
      session: {
        state: lesson?.endedAt
          ? 'ENDED'
          : lesson?.startedAt
            ? 'IN_PROGRESS'
            : 'NOT_STARTED',
        startedAt: lesson?.startedAt?.toISOString() ?? null,
        endedAt: lesson?.endedAt?.toISOString() ?? null,
        learnerJoinedAt: lesson?.learnerJoinedAt?.toISOString() ?? null,
        canStart: viewer === 'TUTOR' && !lesson?.startedAt && !startReason,
        startBlockedReason: lesson?.startedAt ? null : startReason,
        canEnd: viewer === 'TUTOR' && !!lesson?.startedAt && !lesson.endedAt,
        canJoin:
          viewer === 'LEARNER' &&
          !!lesson?.startedAt &&
          !lesson.endedAt &&
          !lesson.learnerJoinedAt,
      },
      consent: {
        termsVersion: CONSENT_TERMS_VERSION,
        tutor: consent.tutor,
        learner: consent.learner,
        mine: !!lesson?.consents.some(
          (item) => item.userId === user.id && !item.revokedAt,
        ),
      },
      recording: {
        canRecordLive: inside && !blocked && !lesson?.endedAt,
        canUpload: inside && !blocked,
        blockedReason: inside ? blocked : null,
        maxMinutes: settings.maxMinutes,
        maxUploadMb: settings.maxUploadMb,
        retentionDays: settings.retentionDays,
        liveNow: !!lesson?.recordings.some(
          (item) =>
            item.status === RecordingStatus.UPLOADING &&
            Date.now() - (liveActivity.get(item.id) ?? 0) < LIVE_WINDOW_MS,
        ),
      },
      recordings: inside
        ? (lesson?.recordings ?? []).map((item) => ({
            id: item.id,
            source: item.source,
            status: item.status,
            fileName: item.fileName,
            createdByName: item.createdBy.fullName,
            mine: item.createdById === user.id,
            createdAt: item.createdAt.toISOString(),
            sizeBytes: item.sizeBytes,
            durationSeconds: item.durationSeconds,
            markers: item.markers as number[],
            audioAvailable:
              item.status === RecordingStatus.UPLOADED && !item.audioDeletedAt,
            job: item.job
              ? {
                  status: item.job.status,
                  progressSeconds: item.job.progressSeconds,
                  errorCode: item.job.errorCode,
                }
              : null,
          }))
        : [],
    };
  }

  async start(user: AuthenticatedUser, bookingId: string) {
    const { booking, viewer } = await this.access(user, bookingId);
    if (viewer !== 'TUTOR') {
      throw new ForbiddenException('only the tutor can start the lesson');
    }
    if (!booking.lesson?.startedAt) {
      const reason = startBlockedReason(
        booking,
        await readSettings(this.prisma),
      );
      if (reason) throw new BadRequestException(reason);
      await this.lessonFor(bookingId);
      await this.prisma.lessonRecord.updateMany({
        where: { bookingId, startedAt: null },
        data: { startedAt: new Date() },
      });
    }
    return this.view(user, bookingId);
  }

  async end(user: AuthenticatedUser, bookingId: string) {
    const { booking, viewer } = await this.access(user, bookingId);
    if (viewer !== 'TUTOR') {
      throw new ForbiddenException('only the tutor can end the lesson');
    }
    if (!booking.lesson?.startedAt) {
      throw new ConflictException('Buổi học chưa bắt đầu.');
    }
    await this.prisma.lessonRecord.updateMany({
      where: { bookingId, endedAt: null },
      data: { endedAt: new Date() },
    });
    return this.view(user, bookingId);
  }

  /** The learner's side of attendance. */
  async join(user: AuthenticatedUser, bookingId: string) {
    const { booking, viewer } = await this.participant(user, bookingId);
    if (viewer !== 'LEARNER') {
      throw new ForbiddenException('only the learner side checks in');
    }
    if (!booking.lesson?.startedAt || booking.lesson.endedAt) {
      throw new ConflictException('Buổi học không đang diễn ra.');
    }
    await this.prisma.lessonRecord.updateMany({
      where: { bookingId, learnerJoinedAt: null },
      data: { learnerJoinedAt: new Date() },
    });
    return this.view(user, bookingId);
  }

  async grantConsent(
    user: AuthenticatedUser,
    bookingId: string,
    termsVersion: string,
  ) {
    const { booking, viewer } = await this.participant(user, bookingId);
    if (termsVersion !== CONSENT_TERMS_VERSION) {
      throw new ConflictException(
        'Điều khoản đã thay đổi. Bạn tải lại trang để đọc bản mới.',
      );
    }
    if (booking.status === BookingStatus.CANCELLED) {
      throw new ConflictException('Lịch học đã huỷ.');
    }
    const lesson = await this.lessonFor(bookingId);
    const party =
      viewer === 'TUTOR' ? ConsentParty.TUTOR : ConsentParty.LEARNER;
    const data = {
      party,
      termsVersion,
      grantedAt: new Date(),
      revokedAt: null,
    };
    await this.prisma.recordingConsent.upsert({
      where: { lessonId_userId: { lessonId: lesson.id, userId: user.id } },
      create: { lessonId: lesson.id, userId: user.id, ...data },
      update: data,
    });
    return this.view(user, bookingId);
  }

  /**
   * Withdrawing stops further uploads and processing at once. Audio already
   * saved stays until someone in the lesson deletes it or it expires.
   */
  async revokeConsent(user: AuthenticatedUser, bookingId: string) {
    const { booking, viewer } = await this.participant(user, bookingId);
    const lesson = booking.lesson;
    if (lesson) {
      const party =
        viewer === 'TUTOR' ? ConsentParty.TUTOR : ConsentParty.LEARNER;
      await this.prisma.$transaction([
        // Every consent for this side: one parent cannot be outvoted by another.
        this.prisma.recordingConsent.updateMany({
          where: { lessonId: lesson.id, party, revokedAt: null },
          data: { revokedAt: new Date(), aiGrantedAt: null },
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
        this.prisma.transcriptionJob.updateMany({
          where: {
            recording: { lessonId: lesson.id },
            status: { in: [JobStatus.QUEUED, JobStatus.PROCESSING] },
          },
          data: {
            status: JobStatus.CANCELLED,
            errorCode: 'consent_revoked',
            lockToken: null,
            lockedUntil: null,
            finishedAt: new Date(),
          },
        }),
      ]);
    }
    return this.view(user, bookingId);
  }

  private lessonFor(bookingId: string) {
    return this.prisma.lessonRecord.upsert({
      where: { bookingId },
      create: { bookingId },
      update: {},
    });
  }
}
