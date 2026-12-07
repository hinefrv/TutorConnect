/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
import { BadRequestException } from '@nestjs/common';
import {
  BookingStatus,
  NotificationType,
  Prisma,
  TeachingMode,
  TutorDocumentStatus,
  TutorDocumentType,
  TutorVerificationStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { TutorsService } from './tutors.service';

const notificationsMock = () => ({
  create: jest.fn(),
  createMany: jest.fn(),
});

const tutorUser = {
  id: 'tutor-user-1',
  email: 'tutor@example.com',
  role: UserRole.TUTOR,
  status: UserStatus.ACTIVE,
};

function makeProfile(overrides: Partial<any> = {}) {
  return {
    id: 'tutor-profile-1',
    userId: tutorUser.id,
    headline: 'Gia sư Toán THPT',
    bio: 'Kinh nghiệm 5 năm luyện thi đại học',
    avatarUrl: null,
    introVideoUrl: null,
    experienceYears: 5,
    hourlyRate: new Prisma.Decimal(200000),
    teachingMode: TeachingMode.BOTH,
    locationCity: 'Hà Nội',
    locationDistrict: 'Cầu Giấy',
    verificationStatus: TutorVerificationStatus.DRAFT,
    verificationSubmittedAt: null,
    approvedAt: null,
    rejectedAt: null,
    rejectionReason: null,
    user: {
      id: tutorUser.id,
      fullName: 'Nguyễn Văn A',
      email: tutorUser.email,
      phone: '0901234567',
    },
    subjects: [
      {
        id: 'ts-1',
        level: 'HIGH_SCHOOL',
        subject: { id: 'sub-1', name: 'Toán', slug: 'toan' },
      },
    ],
    documents: [
      {
        id: 'doc-1',
        type: TutorDocumentType.NATIONAL_ID_FRONT,
        status: TutorDocumentStatus.PENDING,
        fileName: 'front.jpg',
        filePath: '/uploads/front.jpg',
        mimeType: 'image/jpeg',
        fileSizeBytes: 1024,
        rejectionReason: null,
        reviewedAt: null,
      },
      {
        id: 'doc-2',
        type: TutorDocumentType.NATIONAL_ID_BACK,
        status: TutorDocumentStatus.PENDING,
        fileName: 'back.jpg',
        filePath: '/uploads/back.jpg',
        mimeType: 'image/jpeg',
        fileSizeBytes: 1024,
        rejectionReason: null,
        reviewedAt: null,
      },
      {
        id: 'doc-3',
        type: TutorDocumentType.DEGREE,
        status: TutorDocumentStatus.PENDING,
        fileName: 'degree.pdf',
        filePath: '/uploads/degree.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 2048,
        rejectionReason: null,
        reviewedAt: null,
      },
    ],
    ...overrides,
  };
}

describe('TutorsService (Mục 2)', () => {
  it('preserves APPROVED verificationStatus when an approved tutor updates profile info', async () => {
    const approvedProfile = makeProfile({
      verificationStatus: TutorVerificationStatus.APPROVED,
      approvedAt: new Date('2026-06-01T00:00:00.000Z'),
    });
    const tx = {
      tutorProfile: {
        findUnique: jest.fn().mockResolvedValue({
          verificationStatus: TutorVerificationStatus.APPROVED,
        }),
        upsert: jest.fn().mockResolvedValue({ id: approvedProfile.id }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(approvedProfile),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const service = new TutorsService(
      prisma as any,
      notificationsMock() as any,
    );

    const result = await service.upsertMyProfile(tutorUser, {
      headline: 'Gia sư Toán luyện thi 9+',
      hourlyRate: '250000',
    });

    expect(tx.tutorProfile.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.not.objectContaining({
          verificationStatus: TutorVerificationStatus.DRAFT,
        }),
      }),
    );
    expect(result.verificationStatus).toBe(TutorVerificationStatus.APPROVED);
  });

  it('resets REJECTED profile back to DRAFT when tutor edits profile', async () => {
    const draftProfile = makeProfile({
      verificationStatus: TutorVerificationStatus.DRAFT,
    });
    const tx = {
      tutorProfile: {
        findUnique: jest.fn().mockResolvedValue({
          verificationStatus: TutorVerificationStatus.REJECTED,
        }),
        upsert: jest.fn().mockResolvedValue({ id: draftProfile.id }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(draftProfile),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const service = new TutorsService(
      prisma as any,
      notificationsMock() as any,
    );

    const result = await service.upsertMyProfile(tutorUser, {
      bio: 'Cập nhật lại mô tả',
    });

    expect(tx.tutorProfile.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          verificationStatus: TutorVerificationStatus.DRAFT,
          rejectionReason: null,
          rejectedAt: null,
        }),
      }),
    );
    expect(result.verificationStatus).toBe(TutorVerificationStatus.DRAFT);
  });

  it('rejects hourlyRate below 50,000 VND or above 5,000,000 VND', async () => {
    const service = new TutorsService({} as any, notificationsMock() as any);

    await expect(
      service.upsertMyProfile(tutorUser as any, { hourlyRate: '0' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.upsertMyProfile(tutorUser as any, { hourlyRate: '49999' }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.upsertMyProfile(tutorUser as any, { hourlyRate: '5000001' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('blocks submitMyVerification when hourlyRate is below 50,000 VND', async () => {
    const lowRateProfile = makeProfile({
      hourlyRate: new Prisma.Decimal(10000),
    });
    const prisma = {
      tutorProfile: {
        findUnique: jest.fn().mockResolvedValue(lowRateProfile),
      },
    };
    const service = new TutorsService(
      prisma as any,
      notificationsMock() as any,
    );

    await expect(
      service.submitMyVerification(tutorUser as any),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('blocks deleting an availability slot with a PENDING or CONFIRMED booking', async () => {
    const prisma = {
      tutorProfile: {
        findUnique: jest.fn().mockResolvedValue({ id: 'tutor-profile-1' }),
      },
      availabilitySlot: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'slot-1',
          isBooked: true,
          bookings: [{ id: 'booking-1', status: BookingStatus.CONFIRMED }],
        }),
      },
    };
    const service = new TutorsService(
      prisma as any,
      notificationsMock() as any,
    );

    await expect(
      service.deleteAvailabilitySlot(tutorUser as any, 'slot-1'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('allows deleting an availability slot when only cancelled bookings exist', async () => {
    const startsAt = new Date('2026-07-01T08:00:00.000Z');
    const endsAt = new Date('2026-07-01T09:00:00.000Z');
    const prisma = {
      tutorProfile: {
        findUnique: jest.fn().mockResolvedValue({ id: 'tutor-profile-1' }),
      },
      availabilitySlot: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'slot-1',
          isBooked: false,
          bookings: [{ id: 'booking-1', status: BookingStatus.CANCELLED }],
        }),
        update: jest.fn().mockResolvedValue({
          id: 'slot-1',
          startsAt,
          endsAt,
          isBooked: false,
        }),
      },
    };
    const service = new TutorsService(
      prisma as any,
      notificationsMock() as any,
    );

    const result = await service.deleteAvailabilitySlot(tutorUser, 'slot-1');

    expect(prisma.availabilitySlot.update).toHaveBeenCalledWith({
      where: { id: 'slot-1' },
      data: {
        isBooked: false,
        deletedAt: expect.any(Date),
      },
    });
    expect(result.id).toBe('slot-1');
  });

  it('notifies tutor when admin approves profile', async () => {
    const approvedProfile = makeProfile({
      verificationStatus: TutorVerificationStatus.APPROVED,
    });
    const tx = {
      tutorProfile: {
        update: jest.fn().mockResolvedValue(approvedProfile),
        findUniqueOrThrow: jest.fn().mockResolvedValue(approvedProfile),
      },
      tutorDocument: { updateMany: jest.fn() },
      adminAuditLog: { create: jest.fn() },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const notifications = notificationsMock();
    const service = new TutorsService(prisma as any, notifications as any);

    await service.approveTutor(
      {
        id: 'admin-1',
        email: 'admin@example.com',
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
      },
      approvedProfile.id,
    );

    expect(notifications.create).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        userId: approvedProfile.userId,
        type: NotificationType.TUTOR_VERIFICATION_UPDATED,
      }),
    );
  });
});
