/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
import { BadRequestException } from '@nestjs/common';
import {
  AdminAuditAction,
  BookingStatus,
  PaymentProvider,
  PaymentStatus,
  PayoutStatus,
  Prisma,
  UserRole,
  UserStatus,
  WithdrawalStatus,
} from '@prisma/client';
import { AdminOperationsService } from './admin-operations.service';

const admin = {
  id: '00000000-0000-0000-0000-000000000001',
  email: 'admin@example.com',
  role: UserRole.ADMIN,
  status: UserStatus.ACTIVE,
};

function createPayment(overrides: Partial<any> = {}) {
  const booking = {
    id: 'booking-1',
    availabilitySlotId: 'slot-1',
    status: BookingStatus.CONFIRMED,
    startsAt: new Date('2026-06-01T03:00:00.000Z'),
    endsAt: new Date('2026-06-01T04:00:00.000Z'),
    tutorProfileId: 'tutor-profile-1',
    student: {
      id: 'student-1',
      fullName: 'Student',
      email: 'student@example.com',
    },
    tutorProfile: {
      id: 'tutor-profile-1',
      userId: 'tutor-user-1',
      headline: 'Math',
      user: {
        id: 'tutor-user-1',
        fullName: 'Tutor',
        email: 'tutor@example.com',
      },
      subjects: [],
    },
  };

  return {
    id: 'payment-1',
    bookingId: booking.id,
    payerId: 'student-1',
    amount: new Prisma.Decimal(200000),
    platformFeeAmount: new Prisma.Decimal(30000),
    tutorPayoutAmount: new Prisma.Decimal(170000),
    currency: 'VND',
    provider: PaymentProvider.MOCK,
    status: PaymentStatus.PAID,
    payoutStatus: PayoutStatus.HELD,
    providerTxnRef: 'MOCK-1',
    checkoutUrl: null,
    paidAt: new Date('2026-06-01T02:55:00.000Z'),
    refundedAt: null,
    refundReason: null,
    revenueReleasedAt: null,
    createdAt: new Date('2026-06-01T02:50:00.000Z'),
    updatedAt: new Date('2026-06-01T02:50:00.000Z'),
    payer: {
      id: 'student-1',
      fullName: 'Student',
      email: 'student@example.com',
    },
    booking,
    ...overrides,
  };
}

function createWithdrawal(overrides: Partial<any> = {}) {
  return {
    id: 'withdrawal-1',
    walletId: 'wallet-1',
    tutorProfileId: 'tutor-profile-1',
    amount: new Prisma.Decimal(170000),
    currency: 'VND',
    status: WithdrawalStatus.PENDING,
    bankName: 'VCB',
    bankAccountNumber: '123',
    bankAccountName: 'Tutor',
    requestedAt: new Date('2026-06-01T05:00:00.000Z'),
    processedAt: null,
    rejectionReason: null,
    wallet: {
      id: 'wallet-1',
      tutorProfileId: 'tutor-profile-1',
      availableBalance: new Prisma.Decimal(0),
      withdrawnBalance: new Prisma.Decimal(170000),
      currency: 'VND',
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    tutorProfile: {
      id: 'tutor-profile-1',
      userId: 'tutor-user-1',
      user: {
        id: 'tutor-user-1',
        fullName: 'Tutor',
        email: 'tutor@example.com',
        status: UserStatus.ACTIVE,
      },
    },
    ...overrides,
  };
}

describe('AdminOperationsService', () => {
  it('audits admin booking list reads', async () => {
    const prisma = {
      booking: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      adminAuditLog: { create: jest.fn() },
    };
    const service = new AdminOperationsService(
      prisma as any,
      {
        create: jest.fn(),
      } as any,
    );

    const result = await service.listBookings(admin);

    expect(result).toEqual({ items: [], total: 0, page: 1, pageSize: 20 });
    expect(prisma.adminAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: admin.id,
        action: AdminAuditAction.BOOKINGS_VIEWED,
        resourceType: 'booking',
        resourceId: null,
        metadata: expect.objectContaining({
          endpoint: 'GET /admin/bookings',
          page: 1,
          resultCount: 0,
          viewedAt: expect.any(String),
        }),
      }),
    });
  });

  it('audits admin user list reads with filters', async () => {
    const prisma = {
      user: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      learnerProfile: { findMany: jest.fn().mockResolvedValue([]) },
      adminAuditLog: { create: jest.fn() },
    };
    const service = new AdminOperationsService(
      prisma as any,
      {
        create: jest.fn(),
      } as any,
    );

    const result = await service.listUsers(admin, { role: UserRole.STUDENT });

    expect(result).toEqual({ items: [], total: 0, page: 1, pageSize: 20 });
    expect(prisma.adminAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: admin.id,
        action: AdminAuditAction.USERS_VIEWED,
        resourceType: 'user',
        resourceId: null,
        metadata: expect.objectContaining({
          endpoint: 'GET /admin/users',
          filters: { role: UserRole.STUDENT, segment: null },
          page: 1,
          resultCount: 0,
        }),
      }),
    });
  });

  it('audits admin summary reads', async () => {
    const prisma = {
      user: { count: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
      learnerProfile: { findMany: jest.fn().mockResolvedValue([]) },
      tutorProfile: { count: jest.fn() },
      booking: { count: jest.fn() },
      payment: { groupBy: jest.fn().mockResolvedValue([]) },
      adminAuditLog: { create: jest.fn() },
      $transaction: jest
        .fn()
        .mockResolvedValue([
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          [],
          [],
          [],
        ]),
    };
    const service = new AdminOperationsService(
      prisma as any,
      {
        create: jest.fn(),
      } as any,
    );

    const result = await service.getSummary(admin);

    expect(result.users.total).toBe(0);
    expect(prisma.adminAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: admin.id,
        action: AdminAuditAction.SUMMARY_VIEWED,
        resourceType: 'summary',
        resourceId: null,
        metadata: expect.objectContaining({
          endpoint: 'GET /admin/summary',
        }),
      }),
    });
  });

  it('refunds a held paid payment and cancels the active booking', async () => {
    const payment = createPayment();
    const prisma = {
      payment: {
        findUnique: jest.fn().mockResolvedValue(payment),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          ...payment,
          status: PaymentStatus.REFUNDED,
          payoutStatus: PayoutStatus.REFUNDED,
          refundedAt: new Date(),
          refundReason: 'student cancellation',
          booking: {
            ...payment.booking,
            status: BookingStatus.CANCELLED,
          },
        }),
      },
      booking: { update: jest.fn() },
      availabilitySlot: { update: jest.fn() },
      tutorWallet: { findUnique: jest.fn(), update: jest.fn() },
      adminAuditLog: { create: jest.fn() },
      $transaction: jest.fn((callback) => callback(prisma)),
    };
    const service = new AdminOperationsService(prisma, {
      create: jest.fn(),
      createMany: jest.fn(),
    } as any);

    const result = await service.refundPayment(
      admin,
      payment.id,
      'student cancellation',
    );

    expect(prisma.payment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: payment.id }),
        data: expect.objectContaining({
          status: PaymentStatus.REFUNDED,
          payoutStatus: PayoutStatus.REFUNDED,
          refundReason: 'student cancellation',
        }),
      }),
    );
    expect(prisma.booking.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: BookingStatus.CANCELLED }),
      }),
    );
    expect(prisma.availabilitySlot.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { isBooked: false } }),
    );
    expect(result.status).toBe(PaymentStatus.REFUNDED);
  });

  it('refunds a released payout when the tutor wallet can cover it', async () => {
    const payment = createPayment({ payoutStatus: PayoutStatus.RELEASED });
    const refundedPayment = {
      ...payment,
      status: PaymentStatus.REFUNDED,
      payoutStatus: PayoutStatus.REFUNDED,
      refundedAt: new Date(),
      refundReason: 'admin refund',
    };
    const prisma = {
      payment: {
        findUnique: jest.fn().mockResolvedValue(payment),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(refundedPayment),
      },
      booking: { update: jest.fn() },
      availabilitySlot: { update: jest.fn() },
      tutorWallet: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'wallet-1',
          availableBalance: new Prisma.Decimal(200000),
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      adminAuditLog: { create: jest.fn() },
      $transaction: jest.fn((callback) => callback(prisma)),
    };
    const service = new AdminOperationsService(prisma, {
      create: jest.fn(),
      createMany: jest.fn(),
    } as any);

    const result = await service.refundPayment(
      admin,
      payment.id,
      'admin refund',
    );

    expect(prisma.tutorWallet.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'wallet-1',
        availableBalance: { gte: payment.tutorPayoutAmount },
      },
      data: {
        availableBalance: { decrement: payment.tutorPayoutAmount },
      },
    });
    expect(prisma.adminAuditLog.create).toHaveBeenCalledWith({
      data: {
        actorId: admin.id,
        action: AdminAuditAction.PAYMENT_REFUNDED,
        resourceType: 'payment',
        resourceId: payment.id,
        reason: 'admin refund',
      },
    });
    expect(result.status).toBe(PaymentStatus.REFUNDED);
  });

  it('marks a withdrawal paid and increments tutor withdrawnBalance', async () => {
    const withdrawal = createWithdrawal();
    const paidWithdrawal = {
      ...withdrawal,
      status: WithdrawalStatus.PAID,
      processedAt: new Date(),
    };
    const prisma = {
      withdrawal: {
        findUnique: jest.fn().mockResolvedValue(withdrawal),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(paidWithdrawal),
      },
      tutorWallet: { update: jest.fn() },
      adminAuditLog: { create: jest.fn() },
      $transaction: jest.fn((callback) => callback(prisma)),
    };
    const service = new AdminOperationsService(prisma, {
      create: jest.fn(),
      createMany: jest.fn(),
    } as any);

    const result = await service.markWithdrawalPaid(admin, withdrawal.id);

    expect(prisma.tutorWallet.update).toHaveBeenCalledWith({
      where: { id: withdrawal.walletId },
      data: {
        withdrawnBalance: { increment: withdrawal.amount },
      },
    });
    expect(result.status).toBe(WithdrawalStatus.PAID);
  });

  it('rejects a withdrawal and returns the held amount to tutor wallet', async () => {
    const withdrawal = createWithdrawal();
    const rejectedWithdrawal = {
      ...withdrawal,
      status: WithdrawalStatus.REJECTED,
      rejectionReason: 'invalid bank account',
      processedAt: new Date(),
    };
    const prisma = {
      withdrawal: {
        findUnique: jest.fn().mockResolvedValue(withdrawal),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(rejectedWithdrawal),
      },
      tutorWallet: { update: jest.fn() },
      adminAuditLog: { create: jest.fn() },
      $transaction: jest.fn((callback) => callback(prisma)),
    };
    const service = new AdminOperationsService(prisma, {
      create: jest.fn(),
      createMany: jest.fn(),
    } as any);

    const result = await service.rejectWithdrawal(
      admin,
      withdrawal.id,
      'invalid bank account',
    );

    expect(prisma.tutorWallet.update).toHaveBeenCalledWith({
      where: { id: withdrawal.walletId },
      data: {
        availableBalance: { increment: withdrawal.amount },
      },
    });
    expect(result.status).toBe(WithdrawalStatus.REJECTED);
    expect(result.rejectionReason).toBe('invalid bank account');
  });

  it('blocks refund after released payout when tutor wallet cannot cover it', async () => {
    const payment = createPayment({ payoutStatus: PayoutStatus.RELEASED });
    const prisma = {
      payment: { findUnique: jest.fn().mockResolvedValue(payment) },
      tutorWallet: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'wallet-1',
          availableBalance: new Prisma.Decimal(1000),
        }),
      },
      $transaction: jest.fn((callback) => callback(prisma)),
    };
    const service = new AdminOperationsService(prisma, {
      create: jest.fn(),
      createMany: jest.fn(),
    } as any);

    await expect(
      service.refundPayment(admin, payment.id, 'late refund'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('suspends a user, revokes refresh tokens, and logs audit', async () => {
    const targetUser = {
      id: 'student-1',
      email: 'student@example.com',
      fullName: 'Student',
      phone: null,
      role: UserRole.STUDENT,
      status: UserStatus.ACTIVE,
      emailVerifiedAt: new Date('2026-06-01T00:00:00.000Z'),
      createdAt: new Date('2026-06-01T00:00:00.000Z'),
    };
    const prisma = {
      user: {
        findFirst: jest.fn().mockResolvedValue(targetUser),
        update: jest
          .fn()
          .mockResolvedValue({ ...targetUser, status: UserStatus.SUSPENDED }),
      },
      refreshToken: { updateMany: jest.fn() },
      adminAuditLog: { create: jest.fn() },
      $transaction: jest.fn((callback) => callback(prisma)),
    };
    const service = new AdminOperationsService(prisma, {
      create: jest.fn(),
      createMany: jest.fn(),
    } as any);

    const result = await service.suspendUser(
      admin,
      targetUser.id,
      'policy violation',
    );

    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: targetUser.id, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(prisma.adminAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: admin.id,
        action: AdminAuditAction.USER_SUSPENDED,
        resourceId: targetUser.id,
        reason: 'policy violation',
      }),
    });
    expect(result.status).toBe(UserStatus.SUSPENDED);
  });

  it('unsuspends a verified user back to ACTIVE and logs audit', async () => {
    const targetUser = {
      id: 'student-1',
      email: 'student@example.com',
      fullName: 'Student',
      phone: null,
      role: UserRole.STUDENT,
      status: UserStatus.SUSPENDED,
      emailVerifiedAt: new Date('2026-06-01T00:00:00.000Z'),
      createdAt: new Date('2026-06-01T00:00:00.000Z'),
    };
    const prisma = {
      user: {
        findFirst: jest.fn().mockResolvedValue(targetUser),
        update: jest
          .fn()
          .mockResolvedValue({ ...targetUser, status: UserStatus.ACTIVE }),
      },
      adminAuditLog: { create: jest.fn() },
      $transaction: jest.fn((callback) => callback(prisma)),
    };
    const service = new AdminOperationsService(prisma, {
      create: jest.fn(),
      createMany: jest.fn(),
    } as any);

    const result = await service.unsuspendUser(admin, targetUser.id);

    expect(prisma.adminAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: admin.id,
        action: AdminAuditAction.USER_UNSUSPENDED,
        resourceId: targetUser.id,
      }),
    });
    expect(result.status).toBe(UserStatus.ACTIVE);
  });
});
