import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AdminAuditAction,
  BookingStatus,
  NotificationType,
  PaymentStatus,
  PayoutStatus,
  Prisma,
  TutorVerificationStatus,
  UserRole,
  UserStatus,
  WithdrawalStatus,
} from '@prisma/client';
import { AuthenticatedUser } from '../auth/types/auth.types';
import {
  idMatches,
  pageArgs,
  paged,
  personMatches,
} from '../common/pagination';
import {
  AuditListQueryDto,
  BookingListQueryDto,
  PaymentListQueryDto,
  UserListQueryDto,
  WithdrawalListQueryDto,
} from './dto/admin-list-query.dto';
import {
  enrollmentStatus,
  isExpired,
  lifecycleStage,
  LifecycleStage,
} from '../learning/lifecycle';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

const lifecycleBookingInclude = {
  payment: true,
  cancelledBy: { select: { role: true } },
} satisfies Prisma.BookingInclude;

const adminBookingInclude = {
  subject: true,
  cancelledBy: { select: { role: true } },
  student: true,
  tutorProfile: {
    include: {
      user: true,
      subjects: {
        include: { subject: true },
      },
    },
  },
  payment: true,
} satisfies Prisma.BookingInclude;

const adminPaymentInclude = {
  payer: true,
  booking: {
    include: {
      student: true,
      tutorProfile: {
        include: {
          user: true,
          subjects: {
            include: { subject: true },
          },
        },
      },
    },
  },
} satisfies Prisma.PaymentInclude;

type AdminBooking = Prisma.BookingGetPayload<{
  include: typeof adminBookingInclude;
}>;
type AdminPayment = Prisma.PaymentGetPayload<{
  include: typeof adminPaymentInclude;
}>;

const adminWithdrawalInclude = {
  wallet: true,
  tutorProfile: {
    include: {
      user: true,
    },
  },
} satisfies Prisma.WithdrawalInclude;

type AdminWithdrawal = Prisma.WithdrawalGetPayload<{
  include: typeof adminWithdrawalInclude;
}>;

@Injectable()
export class AdminOperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async listBookings(
    admin: AuthenticatedUser,
    query: BookingListQueryDto = {},
  ) {
    const page = pageArgs(query);
    const where: Prisma.BookingWhereInput = {
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.q
        ? {
            OR: [
              ...idMatches(query.q),
              { student: personMatches(query.q) },
              { tutorProfile: { user: personMatches(query.q) } },
            ],
          }
        : {}),
    };
    const [bookings, total] = await Promise.all([
      this.prisma.booking.findMany({
        where,
        include: adminBookingInclude,
        orderBy: { startsAt: 'desc' },
        skip: page.skip,
        take: page.take,
      }),
      this.prisma.booking.count({ where }),
    ]);

    await this.auditRead(admin, AdminAuditAction.BOOKINGS_VIEWED, 'booking', {
      endpoint: 'GET /admin/bookings',
      page: page.page,
      resultCount: bookings.length,
    });

    return paged(
      bookings.map((booking) => this.serializeBooking(booking)),
      total,
      page,
    );
  }

  async getBooking(admin: AuthenticatedUser, id: string) {
    const booking = await this.prisma.booking.findFirst({
      where: { id, deletedAt: null },
      include: adminBookingInclude,
    });
    if (!booking) {
      throw new NotFoundException('booking not found');
    }
    await this.auditRead(admin, AdminAuditAction.BOOKINGS_VIEWED, 'booking', {
      endpoint: 'GET /admin/bookings/:id',
      bookingId: id,
    });
    return this.serializeBooking(booking);
  }

  async listPayments(
    admin: AuthenticatedUser,
    query: PaymentListQueryDto = {},
  ) {
    const page = pageArgs(query);
    const where: Prisma.PaymentWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.payoutStatus ? { payoutStatus: query.payoutStatus } : {}),
      ...(query.q
        ? {
            OR: [
              ...idMatches(query.q),
              { payer: personMatches(query.q) },
              { booking: { tutorProfile: { user: personMatches(query.q) } } },
              { providerTxnRef: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [payments, total] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        include: adminPaymentInclude,
        orderBy: { createdAt: 'desc' },
        skip: page.skip,
        take: page.take,
      }),
      this.prisma.payment.count({ where }),
    ]);

    await this.auditRead(admin, AdminAuditAction.PAYMENTS_VIEWED, 'payment', {
      endpoint: 'GET /admin/payments',
      page: page.page,
      resultCount: payments.length,
    });

    return paged(
      payments.map((payment) => this.serializePayment(payment)),
      total,
      page,
    );
  }

  async refundPayment(
    _admin: AuthenticatedUser,
    id: string,
    reason = 'admin refund',
  ) {
    const payment = await this.prisma.payment.findUnique({
      where: { id },
      include: adminPaymentInclude,
    });

    if (!payment) {
      throw new NotFoundException('payment not found');
    }

    if (payment.status !== PaymentStatus.PAID) {
      throw new BadRequestException('only paid payments can be refunded');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (payment.payoutStatus === PayoutStatus.RELEASED) {
        const wallet = await tx.tutorWallet.findUnique({
          where: { tutorProfileId: payment.booking.tutorProfileId },
        });

        if (!wallet || wallet.availableBalance.lt(payment.tutorPayoutAmount)) {
          throw new BadRequestException(
            'released payout cannot be refunded because tutor wallet balance is insufficient',
          );
        }

        // Conditional, so a refund or withdrawal running alongside cannot overdraw.
        const debited = await tx.tutorWallet.updateMany({
          where: {
            id: wallet.id,
            availableBalance: { gte: payment.tutorPayoutAmount },
          },
          data: {
            availableBalance: { decrement: payment.tutorPayoutAmount },
          },
        });
        if (!debited.count) {
          throw new BadRequestException(
            'released payout cannot be refunded because tutor wallet balance is insufficient',
          );
        }
      } else if (payment.payoutStatus !== PayoutStatus.HELD) {
        throw new BadRequestException('payment payout cannot be refunded');
      }

      // Guards against two refunds taking the wallet down twice.
      const refunded = await tx.payment.updateMany({
        where: {
          id: payment.id,
          status: PaymentStatus.PAID,
          payoutStatus: payment.payoutStatus,
        },
        data: {
          status: PaymentStatus.REFUNDED,
          payoutStatus: PayoutStatus.REFUNDED,
          refundedAt: new Date(),
          refundReason: reason,
        },
      });
      if (!refunded.count) {
        throw new BadRequestException('payment was changed, please reload');
      }

      if (payment.booking.status !== BookingStatus.COMPLETED) {
        await tx.booking.update({
          where: { id: payment.bookingId },
          data: {
            status: BookingStatus.CANCELLED,
            cancellationReason: reason,
          },
        });

        await tx.availabilitySlot.update({
          where: { id: payment.booking.availabilitySlotId },
          data: { isBooked: false },
        });
      }

      await tx.adminAuditLog.create({
        data: {
          actorId: _admin.id,
          action: AdminAuditAction.PAYMENT_REFUNDED,
          resourceType: 'payment',
          resourceId: payment.id,
          reason,
        },
      });

      await this.notifications.createMany(tx, [
        {
          userId: payment.booking.studentId,
          type: NotificationType.PAYMENT_REFUNDED,
          title: 'Giao dịch đã được hoàn tiền',
          body: `Khoản thanh toán ${payment.amount.toString()} ${payment.currency} đã được hoàn lại (${reason}).`,
          actionUrl: `/payments/${payment.id}`,
        },
        {
          userId: payment.booking.tutorProfile.userId,
          type: NotificationType.PAYMENT_REFUNDED,
          title: 'Giao dịch đã bị hoàn tiền',
          body: `Thanh toán cho buổi học với ${payment.booking.student.fullName} đã được admin hoàn tiền.`,
          actionUrl: `/bookings/${payment.bookingId}`,
        },
      ]);

      return tx.payment.findUniqueOrThrow({
        where: { id: payment.id },
        include: adminPaymentInclude,
      });
    });

    return this.serializePayment(updated);
  }

  async listWithdrawals(query: WithdrawalListQueryDto = {}) {
    const page = pageArgs(query);
    const where: Prisma.WithdrawalWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.q ? { tutorProfile: { user: personMatches(query.q) } } : {}),
    };
    const [withdrawals, total] = await Promise.all([
      this.prisma.withdrawal.findMany({
        where,
        include: adminWithdrawalInclude,
        orderBy: { requestedAt: 'desc' },
        skip: page.skip,
        take: page.take,
      }),
      this.prisma.withdrawal.count({ where }),
    ]);

    return paged(
      withdrawals.map((withdrawal) => this.serializeWithdrawal(withdrawal)),
      total,
      page,
    );
  }

  async markWithdrawalProcessing(_admin: AuthenticatedUser, id: string) {
    const withdrawal = await this.prisma.withdrawal.findUnique({
      where: { id },
      include: adminWithdrawalInclude,
    });

    if (!withdrawal) {
      throw new NotFoundException('withdrawal not found');
    }

    if (withdrawal.status !== WithdrawalStatus.PENDING) {
      throw new BadRequestException(
        'only pending withdrawals can be processed',
      );
    }

    const updated = await this.prisma.withdrawal.update({
      where: { id },
      data: { status: WithdrawalStatus.PROCESSING },
      include: adminWithdrawalInclude,
    });

    await this.notifications.create(this.prisma, {
      userId: withdrawal.tutorProfile.userId,
      type: NotificationType.WITHDRAWAL_UPDATED,
      title: 'Yêu cầu rút tiền đang được xử lý',
      body: `Yêu cầu rút ${withdrawal.amount.toString()} ${withdrawal.currency} đang được admin xử lý.`,
      actionUrl: '/payments',
    });

    await this.prisma.adminAuditLog.create({
      data: {
        actorId: _admin.id,
        action: AdminAuditAction.WITHDRAWAL_PROCESSING,
        resourceType: 'withdrawal',
        resourceId: id,
      },
    });

    return this.serializeWithdrawal(updated);
  }

  async markWithdrawalPaid(_admin: AuthenticatedUser, id: string) {
    const withdrawal = await this.prisma.withdrawal.findUnique({
      where: { id },
      include: adminWithdrawalInclude,
    });

    if (!withdrawal) {
      throw new NotFoundException('withdrawal not found');
    }

    if (
      withdrawal.status !== WithdrawalStatus.PENDING &&
      withdrawal.status !== WithdrawalStatus.PROCESSING
    ) {
      throw new BadRequestException('withdrawal cannot be marked paid');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const transitioned = await tx.withdrawal.updateMany({
        where: {
          id,
          status: {
            in: [WithdrawalStatus.PENDING, WithdrawalStatus.PROCESSING],
          },
        },
        data: {
          status: WithdrawalStatus.PAID,
          processedAt: new Date(),
        },
      });

      if (transitioned.count !== 1) {
        throw new BadRequestException('withdrawal cannot be marked paid');
      }

      await tx.tutorWallet.update({
        where: { id: withdrawal.walletId },
        data: {
          withdrawnBalance: { increment: withdrawal.amount },
        },
      });

      return tx.withdrawal.findUniqueOrThrow({
        where: { id },
        include: adminWithdrawalInclude,
      });
    });

    await this.notifications.create(this.prisma, {
      userId: withdrawal.tutorProfile.userId,
      type: NotificationType.WITHDRAWAL_UPDATED,
      title: 'Yêu cầu rút tiền đã được thanh toán',
      body: `Admin đã xác nhận chuyển ${withdrawal.amount.toString()} ${withdrawal.currency}.`,
      actionUrl: '/payments',
    });

    await this.prisma.adminAuditLog.create({
      data: {
        actorId: _admin.id,
        action: AdminAuditAction.WITHDRAWAL_PAID,
        resourceType: 'withdrawal',
        resourceId: id,
      },
    });

    return this.serializeWithdrawal(updated);
  }

  async rejectWithdrawal(
    _admin: AuthenticatedUser,
    id: string,
    reason: string,
  ) {
    const withdrawal = await this.prisma.withdrawal.findUnique({
      where: { id },
      include: adminWithdrawalInclude,
    });

    if (!withdrawal) {
      throw new NotFoundException('withdrawal not found');
    }

    if (
      withdrawal.status !== WithdrawalStatus.PENDING &&
      withdrawal.status !== WithdrawalStatus.PROCESSING
    ) {
      throw new BadRequestException('withdrawal cannot be rejected');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const transitioned = await tx.withdrawal.updateMany({
        where: {
          id,
          status: {
            in: [WithdrawalStatus.PENDING, WithdrawalStatus.PROCESSING],
          },
        },
        data: {
          status: WithdrawalStatus.REJECTED,
          processedAt: new Date(),
          rejectionReason: reason,
        },
      });

      if (transitioned.count !== 1) {
        throw new BadRequestException('withdrawal cannot be rejected');
      }

      await tx.tutorWallet.update({
        where: { id: withdrawal.walletId },
        data: {
          availableBalance: { increment: withdrawal.amount },
        },
      });

      return tx.withdrawal.findUniqueOrThrow({
        where: { id },
        include: adminWithdrawalInclude,
      });
    });

    await this.notifications.create(this.prisma, {
      userId: withdrawal.tutorProfile.userId,
      type: NotificationType.WITHDRAWAL_UPDATED,
      title: 'Yêu cầu rút tiền bị từ chối',
      body: reason,
      actionUrl: '/payments',
    });

    await this.prisma.adminAuditLog.create({
      data: {
        actorId: _admin.id,
        action: AdminAuditAction.WITHDRAWAL_REJECTED,
        resourceType: 'withdrawal',
        resourceId: id,
        reason,
      },
    });

    return this.serializeWithdrawal(updated);
  }

  async listAuditLogs(query: AuditListQueryDto = {}) {
    const page = pageArgs(query);
    const where: Prisma.AdminAuditLogWhereInput = {
      ...(query.action
        ? { action: query.action }
        : query.changesOnly === 'true'
          ? {
              action: {
                notIn: Object.values(AdminAuditAction).filter((action) =>
                  action.endsWith('_VIEWED'),
                ),
              },
            }
          : {}),
      ...(query.q
        ? {
            OR: [
              { actor: personMatches(query.q) },
              { resourceType: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [logs, total] = await Promise.all([
      this.prisma.adminAuditLog.findMany({
        where,
        include: { actor: true },
        orderBy: { createdAt: 'desc' },
        skip: page.skip,
        take: page.take,
      }),
      this.prisma.adminAuditLog.count({ where }),
    ]);

    return paged(
      logs.map((log) => ({
        id: log.id,
        action: log.action,
        resourceType: log.resourceType,
        resourceId: log.resourceId,
        reason: log.reason,
        metadata: log.metadata,
        createdAt: log.createdAt.toISOString(),
        actor: {
          id: log.actor.id,
          fullName: log.actor.fullName,
          email: log.actor.email,
        },
      })),
      total,
      page,
    );
  }

  async listUsers(admin: AuthenticatedUser, query: UserListQueryDto = {}) {
    const page = pageArgs(query);
    const stages = await this.lifecycleStages();
    const filters: Prisma.UserWhereInput[] = [{ deletedAt: null }];

    if (query.role) filters.push({ role: query.role });
    if (query.status) filters.push({ status: query.status });
    if (query.q) {
      filters.push({
        OR: [...personMatches(query.q).OR, { phone: { contains: query.q } }],
      });
    }
    if (query.segment === 'PARENT') {
      // Someone who manages a child's profile or holds a live grant to one.
      filters.push({
        OR: [
          { accessGrants: { some: { revokedAt: null } } },
          { managedLearners: { some: { userId: null } } },
        ],
      });
    } else if (query.segment) {
      // Members are every learner account without a later stage.
      const ids = [...stages]
        .filter(([, stage]) =>
          query.segment === 'MEMBER'
            ? stage !== 'MEMBER'
            : stage === query.segment,
        )
        .map(([userId]) => userId);
      filters.push({
        role: UserRole.STUDENT,
        id: query.segment === 'MEMBER' ? { notIn: ids } : { in: ids },
      });
    }

    const where = { AND: filters };
    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        include: {
          _count: { select: { studentBookings: true, payerPayments: true } },
          tutorProfile: { select: { wallet: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: page.skip,
        take: page.take,
      }),
      this.prisma.user.count({ where }),
    ]);

    await this.auditRead(admin, AdminAuditAction.USERS_VIEWED, 'user', {
      endpoint: 'GET /admin/users',
      filters: { role: query.role ?? null, segment: query.segment ?? null },
      page: page.page,
      resultCount: users.length,
    });

    return paged(
      users.map((user) => ({
        lifecycleStage:
          user.role === UserRole.STUDENT
            ? (stages.get(user.id) ?? ('MEMBER' as const))
            : null,
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        phone: user.phone,
        role: user.role,
        status: user.status,
        emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
        createdAt: user.createdAt.toISOString(),
        bookingCount: user._count.studentBookings,
        paymentCount: user._count.payerPayments,
        wallet: user.tutorProfile?.wallet
          ? {
              available: user.tutorProfile.wallet.availableBalance.toString(),
              withdrawn: user.tutorProfile.wallet.withdrawnBalance.toString(),
              currency: user.tutorProfile.wallet.currency,
            }
          : null,
      })),
      total,
      page,
    );
  }

  async listEnrollments(admin: AuthenticatedUser) {
    const take = 500;
    const now = new Date();
    const enrollments = await this.prisma.enrollment.findMany({
      include: {
        learner: { include: { manager: true } },
        tutorProfile: { include: { user: true } },
        bookings: {
          where: { deletedAt: null },
          include: lifecycleBookingInclude,
          orderBy: { startsAt: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
      take,
    });

    await this.auditRead(
      admin,
      AdminAuditAction.ENROLLMENTS_VIEWED,
      'enrollment',
      {
        endpoint: 'GET /admin/enrollments',
        take,
        resultCount: enrollments.length,
      },
    );

    return enrollments.map((item) => ({
      id: item.id,
      status: enrollmentStatus(item.bookings, now),
      since: item.createdAt.toISOString(),
      learner: {
        id: item.learner.id,
        fullName: item.learner.fullName,
        email: item.learner.manager.email,
      },
      tutor: {
        id: item.tutorProfile.id,
        fullName: item.tutorProfile.user.fullName,
        email: item.tutorProfile.user.email,
      },
      totalSessions: item.bookings.length,
      completedSessions: item.bookings.filter(
        (booking) => booking.status === BookingStatus.COMPLETED,
      ).length,
      overdueBookingIds: item.bookings
        .filter((booking) => isExpired(booking, now))
        .map((booking) => booking.id),
      latestBookingId: item.bookings.at(-1)?.id ?? null,
    }));
  }

  /** Lifecycle stage of every account that has ever asked for a lesson. */
  private async lifecycleStages() {
    const learners = await this.prisma.learnerProfile.findMany({
      include: {
        enrollments: {
          include: {
            bookings: {
              where: { deletedAt: null },
              include: lifecycleBookingInclude,
            },
          },
        },
      },
    });
    const statuses = new Map<string, ReturnType<typeof enrollmentStatus>[]>();

    for (const learner of learners) {
      const own = statuses.get(learner.managerId) ?? [];
      own.push(
        ...learner.enrollments.map((item) => enrollmentStatus(item.bookings)),
      );
      statuses.set(learner.managerId, own);
    }

    return new Map<string, LifecycleStage>(
      [...statuses].map(([userId, list]) => [userId, lifecycleStage(list)]),
    );
  }

  async suspendUser(admin: AuthenticatedUser, id: string, reason?: string) {
    if (id === admin.id) {
      throw new BadRequestException('cannot suspend your own account');
    }

    const target = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
    });

    if (!target) {
      throw new NotFoundException('user not found');
    }

    if (
      target.role === UserRole.SUPER_ADMIN ||
      (target.role === UserRole.ADMIN && admin.role !== UserRole.SUPER_ADMIN)
    ) {
      throw new ForbiddenException('cannot suspend this admin account');
    }

    if (target.status === UserStatus.SUSPENDED) {
      throw new BadRequestException('user is already suspended');
    }

    const cleanReason = reason?.trim() || 'suspended by admin';

    const updated = await this.prisma.$transaction(async (tx) => {
      const savedUser = await tx.user.update({
        where: { id },
        data: { status: UserStatus.SUSPENDED },
      });

      await tx.refreshToken.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      await tx.adminAuditLog.create({
        data: {
          actorId: admin.id,
          action: AdminAuditAction.USER_SUSPENDED,
          resourceType: 'user',
          resourceId: id,
          reason: cleanReason,
        },
      });

      return savedUser;
    });

    return {
      id: updated.id,
      email: updated.email,
      fullName: updated.fullName,
      phone: updated.phone,
      role: updated.role,
      status: updated.status,
      emailVerifiedAt: updated.emailVerifiedAt?.toISOString() ?? null,
      createdAt: updated.createdAt.toISOString(),
    };
  }

  async unsuspendUser(admin: AuthenticatedUser, id: string) {
    const target = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
    });

    if (!target) {
      throw new NotFoundException('user not found');
    }

    if (target.status !== UserStatus.SUSPENDED) {
      throw new BadRequestException('user is not suspended');
    }

    const restoredStatus = target.emailVerifiedAt
      ? UserStatus.ACTIVE
      : UserStatus.PENDING_EMAIL_VERIFICATION;

    const updated = await this.prisma.$transaction(async (tx) => {
      const savedUser = await tx.user.update({
        where: { id },
        data: { status: restoredStatus },
      });

      await tx.adminAuditLog.create({
        data: {
          actorId: admin.id,
          action: AdminAuditAction.USER_UNSUSPENDED,
          resourceType: 'user',
          resourceId: id,
        },
      });

      return savedUser;
    });

    return {
      id: updated.id,
      email: updated.email,
      fullName: updated.fullName,
      phone: updated.phone,
      role: updated.role,
      status: updated.status,
      emailVerifiedAt: updated.emailVerifiedAt?.toISOString() ?? null,
      createdAt: updated.createdAt.toISOString(),
    };
  }

  async getSummary(admin: AuthenticatedUser) {
    const [
      totalUsers,
      students,
      tutors,
      admins,
      activeUsers,
      suspendedUsers,
      totalProfiles,
      approvedProfiles,
      pendingProfiles,
      rejectedProfiles,
      draftProfiles,
      totalBookings,
      pendingBookings,
      confirmedBookings,
      completedBookings,
      cancelledBookings,
    ] = await this.prisma.$transaction([
      this.prisma.user.count({ where: { deletedAt: null } }),
      this.prisma.user.count({
        where: { deletedAt: null, role: UserRole.STUDENT },
      }),
      this.prisma.user.count({
        where: { deletedAt: null, role: UserRole.TUTOR },
      }),
      this.prisma.user.count({
        where: {
          deletedAt: null,
          role: { in: [UserRole.ADMIN, UserRole.SUPER_ADMIN] },
        },
      }),
      this.prisma.user.count({
        where: { deletedAt: null, status: UserStatus.ACTIVE },
      }),
      this.prisma.user.count({
        where: { deletedAt: null, status: UserStatus.SUSPENDED },
      }),
      this.prisma.tutorProfile.count({ where: { deletedAt: null } }),
      this.prisma.tutorProfile.count({
        where: {
          deletedAt: null,
          verificationStatus: TutorVerificationStatus.APPROVED,
        },
      }),
      this.prisma.tutorProfile.count({
        where: {
          deletedAt: null,
          verificationStatus: TutorVerificationStatus.PENDING_REVIEW,
        },
      }),
      this.prisma.tutorProfile.count({
        where: {
          deletedAt: null,
          verificationStatus: TutorVerificationStatus.REJECTED,
        },
      }),
      this.prisma.tutorProfile.count({
        where: {
          deletedAt: null,
          verificationStatus: TutorVerificationStatus.DRAFT,
        },
      }),
      this.prisma.booking.count({ where: { deletedAt: null } }),
      this.prisma.booking.count({
        where: { deletedAt: null, status: BookingStatus.PENDING },
      }),
      this.prisma.booking.count({
        where: { deletedAt: null, status: BookingStatus.CONFIRMED },
      }),
      this.prisma.booking.count({
        where: { deletedAt: null, status: BookingStatus.COMPLETED },
      }),
      this.prisma.booking.count({
        where: { deletedAt: null, status: BookingStatus.CANCELLED },
      }),
    ]);

    const money = await this.prisma.payment.groupBy({
      by: ['status', 'payoutStatus'],
      _count: { _all: true },
      _sum: {
        amount: true,
        platformFeeAmount: true,
        tutorPayoutAmount: true,
      },
    });
    const sum = (
      status: PaymentStatus,
      field: 'amount' | 'platformFeeAmount' | 'tutorPayoutAmount',
      payoutStatus?: PayoutStatus,
    ) =>
      money
        .filter(
          (row) =>
            row.status === status &&
            (!payoutStatus || row.payoutStatus === payoutStatus),
        )
        .reduce(
          (total, row) => total.plus(row._sum[field] ?? 0),
          new Prisma.Decimal(0),
        )
        .toString();
    const count = (status: PaymentStatus) =>
      money
        .filter((row) => row.status === status)
        .reduce((total, row) => total + row._count._all, 0);

    const stages = await this.lifecycleStages();
    const studentAccounts = await this.prisma.user.findMany({
      where: { deletedAt: null, role: UserRole.STUDENT },
      select: { id: true },
    });
    const lifecycle = { MEMBER: 0, ENROLLING: 0, STUDENT: 0, ALUMNI: 0 };
    for (const { id } of studentAccounts) {
      lifecycle[stages.get(id) ?? 'MEMBER'] += 1;
    }

    const summary = {
      lifecycle,
      users: {
        total: totalUsers,
        students,
        tutors,
        admins,
        active: activeUsers,
        suspended: suspendedUsers,
      },
      tutors: {
        totalProfiles,
        approved: approvedProfiles,
        pendingReview: pendingProfiles,
        rejected: rejectedProfiles,
        draft: draftProfiles,
      },
      bookings: {
        total: totalBookings,
        pending: pendingBookings,
        confirmed: confirmedBookings,
        completed: completedBookings,
        cancelled: cancelledBookings,
      },
      payments: {
        grossPaid: sum(PaymentStatus.PAID, 'amount'),
        platformFees: sum(PaymentStatus.PAID, 'platformFeeAmount'),
        tutorPayouts: sum(PaymentStatus.PAID, 'tutorPayoutAmount'),
        heldPayouts: sum(
          PaymentStatus.PAID,
          'tutorPayoutAmount',
          PayoutStatus.HELD,
        ),
        releasedPayouts: sum(
          PaymentStatus.PAID,
          'tutorPayoutAmount',
          PayoutStatus.RELEASED,
        ),
        pendingAmount: sum(PaymentStatus.PENDING, 'amount'),
        refundedAmount: sum(PaymentStatus.REFUNDED, 'amount'),
        paidCount: count(PaymentStatus.PAID),
        pendingCount: count(PaymentStatus.PENDING),
        refundedCount: count(PaymentStatus.REFUNDED),
      },
    };

    await this.auditRead(admin, AdminAuditAction.SUMMARY_VIEWED, 'summary', {
      endpoint: 'GET /admin/summary',
    });

    return summary;
  }

  private async auditRead(
    actor: AuthenticatedUser,
    action: AdminAuditAction,
    resourceType: string,
    metadata: Prisma.InputJsonObject,
  ) {
    await this.prisma.adminAuditLog.create({
      data: {
        actorId: actor.id,
        action,
        resourceType,
        resourceId: null,
        metadata: {
          ...metadata,
          viewedAt: new Date().toISOString(),
        },
      },
    });
  }

  private serializeBooking(booking: AdminBooking) {
    return {
      id: booking.id,
      status: booking.status,
      startsAt: booking.startsAt.toISOString(),
      endsAt: booking.endsAt.toISOString(),
      studentNote: booking.studentNote,
      cancellationReason: booking.cancellationReason,
      teachingMode: booking.teachingMode,
      subject: booking.subject?.name ?? null,
      cancelledBy: booking.cancelledBy?.role ?? null,
      overdue: isExpired(booking, new Date()),
      createdAt: booking.createdAt.toISOString(),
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
        subjects: booking.tutorProfile.subjects.map((item) => ({
          id: item.id,
          level: item.level,
          subject: item.subject,
        })),
      },
      payment: booking.payment
        ? {
            id: booking.payment.id,
            amount: booking.payment.amount.toString(),
            platformFeeAmount: booking.payment.platformFeeAmount.toString(),
            tutorPayoutAmount: booking.payment.tutorPayoutAmount.toString(),
            currency: booking.payment.currency,
            provider: booking.payment.provider,
            status: booking.payment.status,
            payoutStatus: booking.payment.payoutStatus,
            paidAt: booking.payment.paidAt?.toISOString() ?? null,
            refundedAt: booking.payment.refundedAt?.toISOString() ?? null,
            revenueReleasedAt:
              booking.payment.revenueReleasedAt?.toISOString() ?? null,
            createdAt: booking.payment.createdAt.toISOString(),
          }
        : null,
    };
  }

  private serializePayment(payment: AdminPayment) {
    return {
      id: payment.id,
      bookingId: payment.bookingId,
      amount: payment.amount.toString(),
      platformFeeAmount: payment.platformFeeAmount.toString(),
      tutorPayoutAmount: payment.tutorPayoutAmount.toString(),
      currency: payment.currency,
      provider: payment.provider,
      status: payment.status,
      payoutStatus: payment.payoutStatus,
      providerTxnRef: payment.providerTxnRef,
      paidAt: payment.paidAt?.toISOString() ?? null,
      refundedAt: payment.refundedAt?.toISOString() ?? null,
      refundReason: payment.refundReason,
      revenueReleasedAt: payment.revenueReleasedAt?.toISOString() ?? null,
      createdAt: payment.createdAt.toISOString(),
      payer: {
        id: payment.payer.id,
        fullName: payment.payer.fullName,
        email: payment.payer.email,
      },
      student: {
        id: payment.booking.student.id,
        fullName: payment.booking.student.fullName,
        email: payment.booking.student.email,
      },
      tutor: {
        id: payment.booking.tutorProfile.id,
        fullName: payment.booking.tutorProfile.user.fullName,
        email: payment.booking.tutorProfile.user.email,
        headline: payment.booking.tutorProfile.headline,
      },
      booking: {
        id: payment.booking.id,
        status: payment.booking.status,
        startsAt: payment.booking.startsAt.toISOString(),
        endsAt: payment.booking.endsAt.toISOString(),
      },
    };
  }

  private serializeWithdrawal(withdrawal: AdminWithdrawal) {
    return {
      id: withdrawal.id,
      walletId: withdrawal.walletId,
      tutorProfileId: withdrawal.tutorProfileId,
      amount: withdrawal.amount.toString(),
      currency: withdrawal.currency,
      status: withdrawal.status,
      bankName: withdrawal.bankName,
      bankAccountNumber: withdrawal.bankAccountNumber,
      bankAccountName: withdrawal.bankAccountName,
      requestedAt: withdrawal.requestedAt.toISOString(),
      processedAt: withdrawal.processedAt?.toISOString() ?? null,
      rejectionReason: withdrawal.rejectionReason,
      tutor: {
        id: withdrawal.tutorProfile.id,
        fullName: withdrawal.tutorProfile.user.fullName,
        email: withdrawal.tutorProfile.user.email,
      },
    };
  }
}
