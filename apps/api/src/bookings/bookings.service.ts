import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AdminAuditAction,
  BookingStatus,
  PaymentStatus,
  Prisma,
  TeachingMode,
  NotificationType,
  TutorVerificationStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { learnerCapabilities } from '../access/access-policy';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { calculateBookingGrossAmount } from '../payments/payment-policy';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateBookingDto } from './dto/create-booking.dto';
import { isLate, lockKey, readProgramPolicy } from '../programs/program-policy';
import { cancelSession, releasePayout } from './settle-session';

const bookingInclude = {
  student: true,
  tutorProfile: {
    include: {
      user: true,
      subjects: {
        include: { subject: true },
      },
    },
  },
  availabilitySlot: true,
  payment: true,
  review: true,
  subject: true,
  cancelledBy: { select: { role: true } },
  learner: { include: { grants: true } },
} satisfies Prisma.BookingInclude;

type BookingWithRelations = Prisma.BookingGetPayload<{
  include: typeof bookingInclude;
}>;

@Injectable()
export class BookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async create(user: AuthenticatedUser, dto: CreateBookingDto) {
    if (user.role !== UserRole.STUDENT) {
      throw new ForbiddenException('only students can create bookings');
    }

    try {
      const booking = await this.prisma.$transaction(async (tx) => {
        const slot = await tx.availabilitySlot.findUnique({
          where: { id: dto.availabilitySlotId },
          include: {
            tutorProfile: {
              include: {
                user: true,
                subjects: true,
              },
            },
          },
        });

        const student = await tx.user.findUnique({ where: { id: user.id } });
        if (!student || student.status !== UserStatus.ACTIVE) {
          throw new ForbiddenException(
            'verify your email before booking a lesson',
          );
        }

        if (!slot || slot.deletedAt) {
          throw new NotFoundException('availability slot not found');
        }

        if (slot.isBooked) {
          throw new BadRequestException('availability slot is already booked');
        }

        if (
          slot.tutorProfile.verificationStatus !==
            TutorVerificationStatus.APPROVED ||
          slot.tutorProfile.deletedAt ||
          slot.tutorProfile.user.status !== UserStatus.ACTIVE ||
          slot.tutorProfile.user.deletedAt
        ) {
          throw new BadRequestException('tutor is not available for booking');
        }

        if (slot.startsAt <= new Date()) {
          throw new BadRequestException('cannot book a past slot');
        }

        if (
          dto.subjectId &&
          !slot.tutorProfile.subjects.some(
            (item) => item.subjectId === dto.subjectId,
          )
        ) {
          throw new BadRequestException('tutor does not teach this subject');
        }

        // Serialize tutor and learner calendars in canonical order so neither can double-book.
        await lockKey(tx, `tutor:${slot.tutorProfileId}`);
        await lockKey(tx, `learner:${user.id}`);
        const overlappingBooking = await tx.booking.findFirst({
          where: {
            deletedAt: null,
            status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
            OR: [
              { studentId: user.id },
              { tutorProfileId: slot.tutorProfileId },
            ],
            startsAt: { lt: slot.endsAt },
            endsAt: { gt: slot.startsAt },
          },
          select: { id: true, studentId: true },
        });

        if (overlappingBooking) {
          throw new BadRequestException(
            overlappingBooking.studentId === user.id
              ? 'Bạn đã có lịch học khác trong khung giờ này. Vui lòng chọn khung giờ khác.'
              : 'Gia sư đã có lịch dạy khác trong khung giờ này. Vui lòng chọn khung giờ khác.',
          );
        }

        const hourlyRateSnapshot =
          slot.tutorProfile.hourlyRate ?? new Prisma.Decimal(0);
        const teachingMode = this.resolveBookingTeachingMode(
          slot.tutorProfile.teachingMode,
          dto.teachingMode,
        );

        const reserved = await tx.availabilitySlot.updateMany({
          where: { id: slot.id, isBooked: false, deletedAt: null },
          data: { isBooked: true },
        });

        if (reserved.count !== 1) {
          throw new BadRequestException('availability slot is already booked');
        }

        const learner = await tx.learnerProfile.upsert({
          where: { userId: user.id },
          create: {
            managerId: user.id,
            userId: user.id,
            fullName: student.fullName,
          },
          update: { fullName: student.fullName },
        });
        const enrollment = await tx.enrollment.upsert({
          where: {
            learnerId_tutorProfileId: {
              learnerId: learner.id,
              tutorProfileId: slot.tutorProfileId,
            },
          },
          create: {
            learnerId: learner.id,
            tutorProfileId: slot.tutorProfileId,
          },
          update: {},
        });

        const created = await tx.booking.create({
          data: {
            studentId: user.id,
            learnerId: learner.id,
            enrollmentId: enrollment.id,
            subjectId: dto.subjectId,
            tutorProfileId: slot.tutorProfileId,
            availabilitySlotId: slot.id,
            startsAt: slot.startsAt,
            endsAt: slot.endsAt,
            hourlyRateSnapshot,
            grossAmountSnapshot: calculateBookingGrossAmount(
              hourlyRateSnapshot,
              slot.startsAt,
              slot.endsAt,
            ),
            teachingMode,
            studentNote: dto.studentNote,
          },
          include: bookingInclude,
        });

        await this.notifications.create(tx, {
          userId: slot.tutorProfile.userId,
          type: NotificationType.BOOKING_REQUESTED,
          title: 'Có yêu cầu đặt lịch mới',
          body: `${created.student.fullName} đã đặt lịch ${created.startsAt.toLocaleString('vi-VN')}.`,
          actionUrl: `/bookings/${created.id}`,
        });

        return created;
      });

      return this.serializeBooking(booking);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new BadRequestException('availability slot is already booked');
      }

      throw error;
    }
  }

  async listMine(user: AuthenticatedUser) {
    const where: Prisma.BookingWhereInput =
      user.role === UserRole.TUTOR
        ? { tutorProfile: { userId: user.id } }
        : user.role === UserRole.STUDENT
          ? { studentId: user.id }
          : {};

    if (user.role !== UserRole.STUDENT && user.role !== UserRole.TUTOR) {
      throw new ForbiddenException(
        'only students and tutors can view their bookings',
      );
    }

    const bookings = await this.prisma.booking.findMany({
      where: {
        ...where,
        deletedAt: null,
      },
      include: bookingInclude,
      orderBy: { startsAt: 'asc' },
    });

    return bookings.map((booking) => this.serializeBooking(booking));
  }

  async getOne(user: AuthenticatedUser, id: string) {
    const booking = await this.prisma.booking.findFirst({
      where: { id, deletedAt: null },
      include: bookingInclude,
    });

    if (!booking) {
      throw new NotFoundException('booking not found');
    }

    if (this.isParticipant(user, booking)) {
      return this.serializeBooking(booking);
    }

    const capabilities = booking.learner
      ? learnerCapabilities(user.id, booking.learner)
      : [];
    if (!capabilities.includes('lessons:view')) {
      throw new ForbiddenException('booking access denied');
    }

    // Someone following a learner: no private note, and money only if shared.
    const serialized = this.serializeBooking(booking);
    return {
      ...serialized,
      viewer: 'OBSERVER' as const,
      studentNote: null,
      payment: capabilities.includes('payments:view')
        ? serialized.payment
        : null,
    };
  }

  async cancel(user: AuthenticatedUser, id: string, reason?: string) {
    const booking = await this.prisma.booking.findFirst({
      where: { id, deletedAt: null },
      include: bookingInclude,
    });

    if (!booking) {
      throw new NotFoundException('booking not found');
    }

    if (!this.isParticipant(user, booking)) {
      throw new ForbiddenException('booking access denied');
    }

    return this.cancelBooking(booking, user.id, reason, user.role);
  }

  /** Support cancellation by an administrator; the reason is mandatory. */
  async cancelAsAdmin(admin: AuthenticatedUser, id: string, reason: string) {
    const booking = await this.prisma.booking.findFirst({
      where: { id, deletedAt: null },
      include: bookingInclude,
    });

    if (!booking) {
      throw new NotFoundException('booking not found');
    }

    return this.cancelBooking(booking, admin.id, reason, admin.role);
  }

  private async cancelBooking(
    booking: BookingWithRelations,
    actorId: string,
    reason: string | undefined,
    actorRole: UserRole,
  ) {
    const { id } = booking;

    if (
      booking.status === BookingStatus.CANCELLED ||
      booking.status === BookingStatus.COMPLETED
    ) {
      throw new BadRequestException('booking cannot be cancelled');
    }

    // An unanswered request can always be withdrawn.
    if (
      actorRole === UserRole.STUDENT &&
      booking.status === BookingStatus.CONFIRMED &&
      booking.startsAt <= new Date()
    ) {
      throw new BadRequestException(
        'cannot cancel a booking after it has started',
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      // A course lesson cancelled late by the learner is still paid for,
      // unless the tutor had moved it.
      const charge =
        actorRole === UserRole.STUDENT &&
        !!booking.programEnrollmentId &&
        !booking.rescheduledAt &&
        isLate(
          booking.startsAt,
          (await readProgramPolicy(tx)).cancelNoticeHours,
        );
      await cancelSession(tx, booking, { actorId, reason, charge });
      const updatedBooking = await tx.booking.findUniqueOrThrow({
        where: { id },
        include: bookingInclude,
      });

      if (actorRole === UserRole.ADMIN || actorRole === UserRole.SUPER_ADMIN) {
        await tx.adminAuditLog.create({
          data: {
            actorId,
            action: AdminAuditAction.BOOKING_CANCELLED_BY_ADMIN,
            resourceType: 'booking',
            resourceId: id,
            reason,
          },
        });
      }

      await this.notifications.createMany(tx, [
        {
          userId: booking.studentId,
          type: NotificationType.BOOKING_CANCELLED,
          title: 'Lịch học đã bị hủy',
          body: `Lịch học với ${booking.tutorProfile.user.fullName} đã bị hủy.`,
          actionUrl: `/bookings/${booking.id}`,
        },
        {
          userId: booking.tutorProfile.userId,
          type: NotificationType.BOOKING_CANCELLED,
          title: 'Lịch dạy đã bị hủy',
          body: `Lịch dạy với ${booking.student.fullName} đã bị hủy.`,
          actionUrl: `/bookings/${booking.id}`,
        },
      ]);

      return updatedBooking;
    });

    return this.serializeBooking(updated);
  }

  async confirm(user: AuthenticatedUser, id: string) {
    if (user.role !== UserRole.TUTOR) {
      throw new ForbiddenException('only tutors can confirm bookings');
    }

    const booking = await this.prisma.booking.findFirst({
      where: { id, deletedAt: null },
      include: bookingInclude,
    });

    if (!booking) {
      throw new NotFoundException('booking not found');
    }

    if (booking.tutorProfile.userId !== user.id) {
      throw new ForbiddenException('booking access denied');
    }

    if (booking.status !== BookingStatus.PENDING) {
      throw new BadRequestException('only pending bookings can be confirmed');
    }

    if (booking.startsAt <= new Date()) {
      throw new BadRequestException('cannot confirm a past booking');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const updatedBooking = await tx.booking.update({
        where: { id },
        data: { status: BookingStatus.CONFIRMED },
        include: bookingInclude,
      });

      await this.notifications.create(tx, {
        userId: booking.studentId,
        type: NotificationType.BOOKING_CONFIRMED,
        title: 'Gia sư đã xác nhận lịch',
        body: `${booking.tutorProfile.user.fullName} đã xác nhận lịch học. Bạn có thể thanh toán.`,
        actionUrl: `/bookings/${booking.id}`,
      });

      return updatedBooking;
    });

    return this.serializeBooking(updated);
  }

  async complete(user: AuthenticatedUser, id: string) {
    if (user.role !== UserRole.TUTOR) {
      throw new ForbiddenException('only tutors can complete bookings');
    }

    const booking = await this.prisma.booking.findFirst({
      where: { id, deletedAt: null },
      include: bookingInclude,
    });

    if (!booking) {
      throw new NotFoundException('booking not found');
    }

    if (booking.tutorProfile.userId !== user.id) {
      throw new ForbiddenException(
        'only the assigned tutor can complete bookings',
      );
    }

    if (booking.status !== BookingStatus.CONFIRMED) {
      throw new BadRequestException('only confirmed bookings can be completed');
    }

    if (booking.endsAt > new Date()) {
      throw new BadRequestException(
        'booking cannot be completed before it ends',
      );
    }

    if (!booking.payment || booking.payment.status !== PaymentStatus.PAID) {
      throw new BadRequestException('booking must be paid before completion');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      // Claim the status first: a second request finds nothing to complete.
      const claimed = await tx.booking.updateMany({
        where: { id, status: BookingStatus.CONFIRMED },
        data: { status: BookingStatus.COMPLETED },
      });
      if (!claimed.count) {
        throw new BadRequestException(
          'only confirmed bookings can be completed',
        );
      }
      await releasePayout(tx, booking);
      const updatedBooking = await tx.booking.findUniqueOrThrow({
        where: { id },
        include: bookingInclude,
      });

      const completedSessionsCount = await tx.booking.count({
        where: {
          tutorProfileId: booking.tutorProfileId,
          status: BookingStatus.COMPLETED,
          deletedAt: null,
        },
      });

      await tx.tutorProfile.update({
        where: { id: booking.tutorProfileId },
        data: { totalSessions: completedSessionsCount },
      });

      await this.notifications.createMany(tx, [
        {
          userId: booking.studentId,
          type: NotificationType.BOOKING_COMPLETED,
          title: 'Buổi học đã hoàn thành',
          body: `Buổi học với ${booking.tutorProfile.user.fullName} đã hoàn thành. Bạn có thể gửi đánh giá.`,
          actionUrl: `/bookings/${booking.id}`,
        },
        {
          userId: booking.tutorProfile.userId,
          type: NotificationType.BOOKING_COMPLETED,
          title: 'Doanh thu đã được ghi nhận',
          body: `Hệ thống đã mở khóa payout cho buổi học với ${booking.student.fullName}.`,
          actionUrl: '/payments',
        },
      ]);

      return updatedBooking;
    });

    return this.serializeBooking(updated);
  }

  private isParticipant(
    user: AuthenticatedUser,
    booking: BookingWithRelations,
  ) {
    return (
      booking.studentId === user.id || booking.tutorProfile.userId === user.id
    );
  }

  private serializeBooking(booking: BookingWithRelations) {
    return {
      id: booking.id,
      viewer: 'PARTICIPANT' as 'PARTICIPANT' | 'OBSERVER',
      status: booking.status,
      subject: booking.subject
        ? { id: booking.subject.id, name: booking.subject.name }
        : null,
      cancelledBy: booking.cancelledBy?.role ?? null,
      startsAt: booking.startsAt.toISOString(),
      endsAt: booking.endsAt.toISOString(),
      studentNote: booking.studentNote,
      cancellationReason: booking.cancellationReason,
      hourlyRateSnapshot: booking.hourlyRateSnapshot.toString(),
      grossAmountSnapshot: booking.grossAmountSnapshot.toString(),
      teachingMode: booking.teachingMode,
      student: {
        id: booking.student.id,
        fullName: booking.student.fullName,
        email: booking.student.email,
      },
      tutor: {
        id: booking.tutorProfile.id,
        fullName: booking.tutorProfile.user.fullName,
        email: booking.tutorProfile.user.email,
        headline: booking.tutorProfile.headline,
        avatarUrl: booking.tutorProfile.avatarUrl,
        subjects: booking.tutorProfile.subjects.map((item) => ({
          id: item.id,
          level: item.level,
          subject: item.subject,
        })),
      },
      availabilitySlotId: booking.availabilitySlotId,
      payment: booking.payment
        ? {
            id: booking.payment.id,
            amount: booking.payment.amount.toString(),
            platformFeeAmount: booking.payment.platformFeeAmount.toString(),
            tutorPayoutAmount: booking.payment.tutorPayoutAmount.toString(),
            currency: booking.payment.currency,
            status: booking.payment.status,
            payoutStatus: booking.payment.payoutStatus,
            paidAt: booking.payment.paidAt?.toISOString() ?? null,
            refundedAt: booking.payment.refundedAt?.toISOString() ?? null,
            refundReason: booking.payment.refundReason,
            revenueReleasedAt:
              booking.payment.revenueReleasedAt?.toISOString() ?? null,
          }
        : null,
      review: booking.review
        ? {
            id: booking.review.id,
            rating: booking.review.rating,
            comment: booking.review.comment,
            createdAt: booking.review.createdAt.toISOString(),
          }
        : null,
      createdAt: booking.createdAt.toISOString(),
    };
  }

  private resolveBookingTeachingMode(
    tutorMode: TeachingMode,
    requestedMode?: TeachingMode,
  ) {
    if (
      tutorMode === TeachingMode.ONLINE ||
      tutorMode === TeachingMode.OFFLINE
    ) {
      if (requestedMode && requestedMode !== tutorMode) {
        throw new BadRequestException(
          `tutor only supports ${tutorMode.toLowerCase()} lessons`,
        );
      }

      return tutorMode;
    }

    if (!requestedMode || requestedMode === TeachingMode.BOTH) {
      throw new BadRequestException(
        'please choose ONLINE or OFFLINE lesson mode',
      );
    }

    return requestedMode;
  }
}
