/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  BookingStatus,
  NotificationType,
  PaymentStatus,
  PayoutStatus,
  Prisma,
  TeachingMode,
  TutorVerificationStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { BookingsService } from './bookings.service';

const student = {
  id: 'student-1',
  email: 'student@example.com',
  role: UserRole.STUDENT,
};
const tutor = {
  id: 'tutor-user-1',
  email: 'tutor@example.com',
  role: UserRole.TUTOR,
};

function createBooking(overrides: Partial<any> = {}) {
  return {
    id: 'booking-1',
    studentId: student.id,
    tutorProfileId: 'tutor-profile-1',
    availabilitySlotId: 'slot-1',
    status: BookingStatus.CONFIRMED,
    startsAt: new Date('2026-06-01T03:00:00.000Z'),
    endsAt: new Date('2026-06-01T04:00:00.000Z'),
    studentNote: null,
    cancellationReason: null,
    hourlyRateSnapshot: new Prisma.Decimal(200000),
    grossAmountSnapshot: new Prisma.Decimal(200000),
    teachingMode: TeachingMode.ONLINE,
    createdAt: new Date('2026-05-31T03:00:00.000Z'),
    student: { id: student.id, fullName: 'Student', email: student.email },
    tutorProfile: {
      id: 'tutor-profile-1',
      userId: tutor.id,
      headline: 'Math',
      avatarUrl: null,
      subjects: [],
      user: { id: tutor.id, fullName: 'Tutor', email: tutor.email },
    },
    availabilitySlot: { id: 'slot-1' },
    payment: null,
    ...overrides,
  };
}

function createPaidPayment(overrides: Partial<any> = {}) {
  return {
    id: 'payment-1',
    amount: new Prisma.Decimal(200000),
    platformFeeAmount: new Prisma.Decimal(30000),
    tutorPayoutAmount: new Prisma.Decimal(170000),
    currency: 'VND',
    status: PaymentStatus.PAID,
    payoutStatus: PayoutStatus.HELD,
    paidAt: new Date('2026-06-01T02:50:00.000Z'),
    refundedAt: null,
    refundReason: null,
    revenueReleasedAt: null,
    ...overrides,
  };
}

// The extra lookups create() makes besides the slot and the booking.
function lifecycleMocks() {
  return {
    $executeRaw: jest.fn(),
    user: {
      findUnique: jest.fn().mockResolvedValue({
        id: student.id,
        fullName: 'Student',
        status: UserStatus.ACTIVE,
      }),
    },
    learnerProfile: {
      upsert: jest.fn().mockResolvedValue({ id: 'learner-1' }),
    },
    enrollment: {
      upsert: jest.fn().mockResolvedValue({ id: 'enrollment-1' }),
    },
  };
}

function createNotificationsMock() {
  return {
    create: jest.fn(),
    createMany: jest.fn(),
  };
}

describe('BookingsService', () => {
  it('creates a student booking, books the slot, snapshots gross amount, and notifies tutor', async () => {
    const slot = {
      id: 'slot-1',
      tutorProfileId: 'tutor-profile-1',
      startsAt: new Date(Date.now() + 86_400_000),
      endsAt: new Date(Date.now() + 90_000_000),
      isBooked: false,
      deletedAt: null,
      tutorProfile: {
        id: 'tutor-profile-1',
        userId: tutor.id,
        hourlyRate: new Prisma.Decimal(200000),
        teachingMode: TeachingMode.BOTH,
        subjects: [],
        verificationStatus: TutorVerificationStatus.APPROVED,
        deletedAt: null,
        user: {
          id: tutor.id,
          fullName: 'Tutor',
          status: UserStatus.ACTIVE,
          deletedAt: null,
        },
      },
    };
    const created = createBooking({
      status: BookingStatus.PENDING,
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
      grossAmountSnapshot: new Prisma.Decimal(200000),
      teachingMode: TeachingMode.OFFLINE,
    });
    const tx = {
      ...lifecycleMocks(),
      availabilitySlot: {
        findUnique: jest.fn().mockResolvedValue(slot),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      booking: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue(created),
      },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const notifications = createNotificationsMock();
    const service = new BookingsService(prisma as any, notifications as any);

    const result = await service.create(student as any, {
      availabilitySlotId: slot.id,
      teachingMode: TeachingMode.OFFLINE,
    });

    expect(tx.availabilitySlot.updateMany).toHaveBeenCalledWith({
      where: { id: slot.id, isBooked: false, deletedAt: null },
      data: { isBooked: true },
    });
    expect(tx.booking.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          studentId: student.id,
          learnerId: 'learner-1',
          enrollmentId: 'enrollment-1',
          teachingMode: TeachingMode.OFFLINE,
        }),
      }),
    );
    expect(notifications.create).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        userId: tutor.id,
        type: NotificationType.BOOKING_REQUESTED,
      }),
    );
    expect(result.teachingMode).toBe(TeachingMode.OFFLINE);
  });

  it('blocks a concurrent booking when the slot cannot be reserved', async () => {
    const slot = {
      id: 'slot-1',
      tutorProfileId: 'tutor-profile-1',
      startsAt: new Date(Date.now() + 86_400_000),
      endsAt: new Date(Date.now() + 90_000_000),
      isBooked: false,
      deletedAt: null,
      tutorProfile: {
        id: 'tutor-profile-1',
        userId: tutor.id,
        hourlyRate: new Prisma.Decimal(200000),
        teachingMode: TeachingMode.ONLINE,
        verificationStatus: TutorVerificationStatus.APPROVED,
        deletedAt: null,
        user: {
          id: tutor.id,
          fullName: 'Tutor',
          status: UserStatus.ACTIVE,
          deletedAt: null,
        },
      },
    };
    const tx = {
      ...lifecycleMocks(),
      availabilitySlot: {
        findUnique: jest.fn().mockResolvedValue(slot),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      booking: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };
    const service = new BookingsService(
      { $transaction: jest.fn((callback) => callback(tx)) } as any,
      createNotificationsMock() as any,
    );

    await expect(
      service.create(student as any, { availabilitySlotId: slot.id }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('maps a unique slot booking collision to a booking conflict message', async () => {
    const slot = {
      id: 'slot-1',
      tutorProfileId: 'tutor-profile-1',
      startsAt: new Date(Date.now() + 86_400_000),
      endsAt: new Date(Date.now() + 90_000_000),
      isBooked: false,
      deletedAt: null,
      tutorProfile: {
        id: 'tutor-profile-1',
        userId: tutor.id,
        hourlyRate: new Prisma.Decimal(200000),
        teachingMode: TeachingMode.ONLINE,
        verificationStatus: TutorVerificationStatus.APPROVED,
        deletedAt: null,
        user: {
          id: tutor.id,
          fullName: 'Tutor',
          status: UserStatus.ACTIVE,
          deletedAt: null,
        },
      },
    };
    const collision = new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed',
      {
        code: 'P2002',
        clientVersion: 'test',
        meta: { target: ['availabilitySlotId'] },
      },
    );
    const tx = {
      ...lifecycleMocks(),
      availabilitySlot: {
        findUnique: jest.fn().mockResolvedValue(slot),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      booking: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockRejectedValue(collision),
      },
    };
    const service = new BookingsService(
      { $transaction: jest.fn((callback) => callback(tx)) } as any,
      createNotificationsMock() as any,
    );

    await expect(
      service.create(student as any, { availabilitySlotId: slot.id }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('blocks booking without choosing online/offline when tutor supports both', async () => {
    const slot = {
      id: 'slot-1',
      isBooked: false,
      deletedAt: null,
      startsAt: new Date(Date.now() + 86_400_000),
      endsAt: new Date(Date.now() + 90_000_000),
      tutorProfile: {
        verificationStatus: TutorVerificationStatus.APPROVED,
        deletedAt: null,
        teachingMode: TeachingMode.BOTH,
        subjects: [],
        hourlyRate: new Prisma.Decimal(200000),
        user: { status: UserStatus.ACTIVE, deletedAt: null },
      },
    };
    const tx = {
      ...lifecycleMocks(),
      availabilitySlot: { findUnique: jest.fn().mockResolvedValue(slot) },
      booking: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const service = new BookingsService(
      { $transaction: jest.fn((callback) => callback(tx)) } as any,
      createNotificationsMock() as any,
    );

    await expect(
      service.create(student as any, { availabilitySlotId: slot.id }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lets the assigned tutor confirm a pending booking and notifies the student', async () => {
    const booking = createBooking({
      status: BookingStatus.PENDING,
      startsAt: new Date(Date.now() + 86_400_000),
    });
    const confirmed = createBooking({
      ...booking,
      status: BookingStatus.CONFIRMED,
    });
    const tx = { booking: { update: jest.fn().mockResolvedValue(confirmed) } };
    const prisma = {
      booking: { findFirst: jest.fn().mockResolvedValue(booking) },
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const notifications = createNotificationsMock();
    const service = new BookingsService(prisma as any, notifications as any);

    const result = await service.confirm(tutor as any, booking.id);

    expect(result.status).toBe(BookingStatus.CONFIRMED);
    expect(notifications.create).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        userId: student.id,
        type: NotificationType.BOOKING_CONFIRMED,
      }),
    );
  });

  it('completes a paid booking after endsAt, releases payout, and updates totalSessions', async () => {
    const payment = createPaidPayment();
    const booking = createBooking({
      startsAt: new Date(Date.now() - 3_660_000),
      endsAt: new Date(Date.now() - 60_000),
      payment,
    });
    const completed = createBooking({
      ...booking,
      status: BookingStatus.COMPLETED,
    });
    const tx = {
      payment: {
        findUnique: jest.fn().mockResolvedValue(payment),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      tutorWallet: { upsert: jest.fn() },
      booking: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(completed),
        count: jest.fn().mockResolvedValue(5),
      },
      tutorProfile: { update: jest.fn() },
    };
    const prisma = {
      booking: { findFirst: jest.fn().mockResolvedValue(booking) },
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const notifications = createNotificationsMock();
    const service = new BookingsService(prisma as any, notifications as any);

    const result = await service.complete(tutor as any, booking.id);

    expect(tx.payment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ payoutStatus: PayoutStatus.RELEASED }),
      }),
    );
    expect(tx.tutorWallet.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: {
          availableBalance: { increment: payment.tutorPayoutAmount },
        },
      }),
    );
    expect(tx.tutorProfile.update).toHaveBeenCalledWith({
      where: { id: booking.tutorProfileId },
      data: { totalSessions: 5 },
    });
    expect(result.status).toBe(BookingStatus.COMPLETED);
  });

  it('blocks completing a booking before it ends', async () => {
    const booking = createBooking({
      startsAt: new Date(Date.now() - 60_000),
      endsAt: new Date(Date.now() + 3_540_000),
      payment: createPaidPayment(),
    });
    const service = new BookingsService(
      { booking: { findFirst: jest.fn().mockResolvedValue(booking) } } as any,
      createNotificationsMock() as any,
    );

    await expect(
      service.complete(tutor as any, booking.id),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('blocks students from completing tutor bookings', async () => {
    const booking = createBooking({ payment: createPaidPayment() });
    const service = new BookingsService(
      { booking: { findFirst: jest.fn().mockResolvedValue(booking) } } as any,
      createNotificationsMock() as any,
    );

    await expect(
      service.complete(student as any, booking.id),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('releases availability slot and refunds paid payment when cancelling a booking', async () => {
    const payment = createPaidPayment();
    const booking = createBooking({
      status: BookingStatus.CONFIRMED,
      startsAt: new Date(Date.now() + 86_400_000),
      endsAt: new Date(Date.now() + 90_000_000),
      payment,
    });
    const cancelled = createBooking({
      ...booking,
      status: BookingStatus.CANCELLED,
      cancellationReason: 'Bận đột xuất',
    });
    const tx = {
      availabilitySlot: { update: jest.fn() },
      payment: {
        findUnique: jest.fn().mockResolvedValue(payment),
        update: jest.fn(),
      },
      booking: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(cancelled),
      },
    };
    const prisma = {
      booking: { findFirst: jest.fn().mockResolvedValue(booking) },
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const notifications = createNotificationsMock();
    const service = new BookingsService(prisma as any, notifications as any);

    const result = await service.cancel(
      student as any,
      booking.id,
      'Bận đột xuất',
    );

    expect(tx.availabilitySlot.update).toHaveBeenCalledWith({
      where: { id: booking.availabilitySlotId },
      data: { isBooked: false },
    });
    expect(tx.payment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: payment.id },
        data: expect.objectContaining({
          status: PaymentStatus.REFUNDED,
          payoutStatus: PayoutStatus.REFUNDED,
        }),
      }),
    );
    expect(result.status).toBe(BookingStatus.CANCELLED);
  });

  it('blocks student from creating an overlapping booking', async () => {
    const slot = {
      id: 'slot-1',
      tutorProfileId: 'tutor-profile-1',
      startsAt: new Date(Date.now() + 86_400_000),
      endsAt: new Date(Date.now() + 90_000_000),
      isBooked: false,
      deletedAt: null,
      tutorProfile: {
        id: 'tutor-profile-1',
        userId: tutor.id,
        hourlyRate: new Prisma.Decimal(200000),
        teachingMode: TeachingMode.ONLINE,
        verificationStatus: TutorVerificationStatus.APPROVED,
        deletedAt: null,
        user: {
          id: tutor.id,
          fullName: 'Tutor',
          status: UserStatus.ACTIVE,
          deletedAt: null,
        },
      },
    };
    const tx = {
      ...lifecycleMocks(),
      availabilitySlot: { findUnique: jest.fn().mockResolvedValue(slot) },
      booking: { findFirst: jest.fn().mockResolvedValue({ id: 'existing-1' }) },
    };
    const service = new BookingsService(
      { $transaction: jest.fn((callback) => callback(tx)) } as any,
      createNotificationsMock() as any,
    );

    await expect(
      service.create(student as any, { availabilitySlotId: slot.id }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('blocks booking when tutor already has an overlapping booking', async () => {
    const slot = {
      id: 'slot-overlap-tutor',
      tutorProfileId: 'tutor-profile-1',
      startsAt: new Date(Date.now() + 86_400_000),
      endsAt: new Date(Date.now() + 90_000_000),
      isBooked: false,
      deletedAt: null,
      tutorProfile: {
        id: 'tutor-profile-1',
        userId: tutor.id,
        hourlyRate: new Prisma.Decimal(200000),
        teachingMode: TeachingMode.ONLINE,
        verificationStatus: TutorVerificationStatus.APPROVED,
        deletedAt: null,
        user: {
          id: tutor.id,
          fullName: 'Tutor',
          status: UserStatus.ACTIVE,
          deletedAt: null,
        },
      },
    };
    const tx = {
      ...lifecycleMocks(),
      availabilitySlot: { findUnique: jest.fn().mockResolvedValue(slot) },
      booking: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'existing-tutor-1', studentId: 'other-student' }),
      },
    };
    const service = new BookingsService(
      { $transaction: jest.fn((callback) => callback(tx)) } as any,
      createNotificationsMock() as any,
    );

    await expect(
      service.create(student as any, { availabilitySlotId: slot.id }),
    ).rejects.toThrow('tutor already has another booking during this time slot');
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
  });

  it('blocks student from cancelling a booking after it has started', async () => {
    const booking = createBooking({
      status: BookingStatus.CONFIRMED,
      startsAt: new Date(Date.now() - 60_000),
      endsAt: new Date(Date.now() + 3_540_000),
    });
    const service = new BookingsService(
      { booking: { findFirst: jest.fn().mockResolvedValue(booking) } } as any,
      createNotificationsMock() as any,
    );

    await expect(
      service.cancel(student as any, booking.id, 'Quá giờ'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lets a student withdraw a request the tutor never answered', async () => {
    const booking = createBooking({
      status: BookingStatus.PENDING,
      startsAt: new Date(Date.now() - 60_000),
    });
    const tx = {
      availabilitySlot: { update: jest.fn() },
      payment: { findUnique: jest.fn().mockResolvedValue(null) },
      booking: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest
          .fn()
          .mockResolvedValue({ ...booking, status: BookingStatus.CANCELLED }),
      },
    };
    const service = new BookingsService(
      {
        booking: { findFirst: jest.fn().mockResolvedValue(booking) },
        $transaction: jest.fn((callback) => callback(tx)),
      } as any,
      createNotificationsMock() as any,
    );

    await service.cancel(student as any, booking.id);

    expect(tx.booking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ cancelledById: student.id }),
      }),
    );
  });

  it('refunds a paid booking and writes an audit log when an admin cancels it', async () => {
    const booking = createBooking({ payment: createPaidPayment() });
    const tx = {
      availabilitySlot: { update: jest.fn() },
      payment: {
        findUnique: jest.fn().mockResolvedValue(booking.payment),
        update: jest.fn(),
      },
      booking: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(booking),
      },
      adminAuditLog: { create: jest.fn() },
    };
    const service = new BookingsService(
      {
        booking: { findFirst: jest.fn().mockResolvedValue(booking) },
        $transaction: jest.fn((callback) => callback(tx)),
      } as any,
      createNotificationsMock() as any,
    );

    await service.cancelAsAdmin(
      { id: 'admin-1', role: UserRole.ADMIN } as any,
      booking.id,
      'Gia sư nghỉ',
    );

    expect(tx.payment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: PaymentStatus.REFUNDED }),
      }),
    );
    expect(tx.adminAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: 'admin-1',
        action: 'BOOKING_CANCELLED_BY_ADMIN',
        reason: 'Gia sư nghỉ',
      }),
    });
  });

  it.each([
    ['a follower', 'VIEW', false],
    ['a guardian', 'MANAGE', true],
  ])('shows %s the lesson, money only if allowed', async (_, level, pays) => {
    const booking = createBooking({
      studentNote: 'private',
      payment: createPaidPayment(),
      learner: {
        userId: student.id,
        managerId: student.id,
        grants: [{ userId: 'parent-1', level, revokedAt: null }],
      },
    });
    const service = new BookingsService(
      { booking: { findFirst: jest.fn().mockResolvedValue(booking) } } as any,
      createNotificationsMock() as any,
    );
    const parent = { id: 'parent-1', role: UserRole.STUDENT } as any;

    const result = await service.getOne(parent, booking.id);

    expect(result.viewer).toBe('OBSERVER');
    expect(result.studentNote).toBeNull();
    expect(result.payment !== null).toBe(pays);
    await expect(service.cancel(parent, booking.id)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
