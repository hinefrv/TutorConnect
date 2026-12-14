import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BookingStatus,
  NotificationType,
  PaymentStatus,
  Prisma,
  UserRole,
  AdminAuditAction,
} from '@prisma/client';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { NotificationsService } from '../notifications/notifications.service';
import { pageArgs, paged, personMatches } from '../common/pagination';
import { AdminReviewQueryDto } from './dto/admin-review.dto';
import { PrismaService } from '../prisma/prisma.service';
import { CreateReviewDto } from './dto/create-review.dto';

const reviewInclude = {
  student: true,
  booking: true,
} satisfies Prisma.ReviewInclude;

type ReviewWithRelations = Prisma.ReviewGetPayload<{
  include: typeof reviewInclude;
}>;

@Injectable()
export class ReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async create(user: AuthenticatedUser, dto: CreateReviewDto) {
    if (user.role !== UserRole.STUDENT) {
      throw new ForbiddenException('only students can review tutors');
    }

    if (dto.rating < 1 || dto.rating > 5) {
      throw new BadRequestException('rating must be between 1 and 5');
    }

    const booking = await this.prisma.booking.findFirst({
      where: {
        id: dto.bookingId,
        studentId: user.id,
        deletedAt: null,
      },
      include: {
        payment: true,
        tutorProfile: true,
      },
    });

    if (!booking) {
      throw new NotFoundException('booking not found');
    }

    if (booking.status !== BookingStatus.COMPLETED) {
      throw new BadRequestException('booking must be completed before review');
    }

    if (!booking.payment || booking.payment.status !== PaymentStatus.PAID) {
      throw new BadRequestException('booking must be paid before review');
    }

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const review = await tx.review.create({
          data: {
            bookingId: booking.id,
            studentId: user.id,
            tutorProfileId: booking.tutorProfileId,
            rating: dto.rating,
            comment: dto.comment?.trim() || null,
          },
          include: reviewInclude,
        });

        await this.recalculateTutorRating(tx, booking.tutorProfileId);

        await this.notifications.create(tx, {
          userId: booking.tutorProfile.userId,
          type: NotificationType.REVIEW_CREATED,
          title: 'Bạn nhận được đánh giá mới',
          body: `${review.student.fullName} đã đánh giá ${review.rating} sao cho buổi học.`,
          actionUrl: '/tutor/reviews',
        });

        return review;
      });

      return this.serializeReview(created);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new BadRequestException('booking has already been reviewed');
      }

      throw error;
    }
  }

  async listForTutor(tutorProfileId: string) {
    const reviews = await this.prisma.review.findMany({
      where: {
        tutorProfileId,
        deletedAt: null,
      },
      include: reviewInclude,
      orderBy: { createdAt: 'desc' },
      take: 20,
    });

    return reviews.map((review) => this.serializeReview(review));
  }

  async listEligibleBookings(user: AuthenticatedUser, tutorProfileId: string) {
    if (user.role !== UserRole.STUDENT) {
      throw new ForbiddenException('only students can review tutors');
    }

    if (!tutorProfileId) {
      throw new BadRequestException('tutorId is required');
    }

    const bookings = await this.prisma.booking.findMany({
      where: {
        studentId: user.id,
        tutorProfileId,
        status: BookingStatus.COMPLETED,
        deletedAt: null,
        payment: {
          status: PaymentStatus.PAID,
        },
        review: null,
      },
      orderBy: { startsAt: 'desc' },
    });

    return bookings.map((booking) => ({
      id: booking.id,
      startsAt: booking.startsAt.toISOString(),
      endsAt: booking.endsAt.toISOString(),
    }));
  }

  /** Administrators see hidden reviews too, so that a decision can be undone. */
  async listForModeration(query: AdminReviewQueryDto) {
    const page = pageArgs(query);
    const where: Prisma.ReviewWhereInput = {
      ...(query.visibility
        ? { deletedAt: query.visibility === 'HIDDEN' ? { not: null } : null }
        : {}),
      ...(query.rating ? { rating: query.rating } : {}),
      ...(query.q
        ? {
            OR: [
              { comment: { contains: query.q, mode: 'insensitive' } },
              { student: personMatches(query.q) },
              { tutorProfile: { user: personMatches(query.q) } },
            ],
          }
        : {}),
    };
    const [reviews, total] = await Promise.all([
      this.prisma.review.findMany({
        where,
        include: {
          student: { select: { fullName: true } },
          tutorProfile: { select: { user: { select: { fullName: true } } } },
        },
        orderBy: { createdAt: 'desc' },
        skip: page.skip,
        take: page.take,
      }),
      this.prisma.review.count({ where }),
    ]);
    return paged(
      reviews.map((review) => ({
        id: review.id,
        rating: review.rating,
        comment: review.comment,
        studentName: review.student.fullName,
        tutorName: review.tutorProfile.user.fullName,
        hidden: review.deletedAt !== null,
        createdAt: review.createdAt.toISOString(),
      })),
      total,
      page,
    );
  }

  /** Hiding takes a review off the public profile and out of the average. */
  async setHidden(
    actorId: string,
    id: string,
    hidden: boolean,
    reason?: string,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.review.updateMany({
        where: { id, deletedAt: hidden ? null : { not: null } },
        data: { deletedAt: hidden ? new Date() : null },
      });
      if (!changed.count) {
        throw new BadRequestException(
          hidden ? 'review is not visible' : 'review is not hidden',
        );
      }
      const review = await tx.review.findUniqueOrThrow({ where: { id } });
      await this.recalculateTutorRating(tx, review.tutorProfileId);
      await tx.adminAuditLog.create({
        data: {
          actorId,
          action: hidden
            ? AdminAuditAction.REVIEW_HIDDEN
            : AdminAuditAction.REVIEW_RESTORED,
          resourceType: 'review',
          resourceId: id,
          reason,
        },
      });
    });
    return { id, hidden };
  }

  private async recalculateTutorRating(
    tx: Prisma.TransactionClient,
    tutorProfileId: string,
  ) {
    const aggregate = await tx.review.aggregate({
      where: {
        tutorProfileId,
        deletedAt: null,
      },
      _avg: { rating: true },
    });

    await tx.tutorProfile.update({
      where: { id: tutorProfileId },
      data: {
        ratingAvg: new Prisma.Decimal(aggregate._avg.rating ?? 0),
      },
    });
  }

  private serializeReview(review: ReviewWithRelations) {
    return {
      id: review.id,
      bookingId: review.bookingId,
      tutorProfileId: review.tutorProfileId,
      rating: review.rating,
      comment: review.comment,
      createdAt: review.createdAt.toISOString(),
      student: {
        id: review.student.id,
        fullName: review.student.fullName,
      },
      booking: {
        id: review.booking.id,
        startsAt: review.booking.startsAt.toISOString(),
        endsAt: review.booking.endsAt.toISOString(),
      },
    };
  }
}
