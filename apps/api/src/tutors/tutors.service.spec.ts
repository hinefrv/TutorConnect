/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
import { BadRequestException, NotFoundException } from '@nestjs/common';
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
import { buildSeedKycPdfBuffer } from '../common/kyc-document-file';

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

  it('aligns availability week boundaries to Vietnam GMT+7 (Monday 00:00+07 = Sunday 17:00Z)', async () => {
    const mondayEarlySlot = {
      id: 'slot-mon-3am-vn',
      startsAt: new Date('2026-12-13T20:00:00.000Z'), // Mon Dec 14 03:00 GMT+7
      endsAt: new Date('2026-12-13T22:00:00.000Z'),
      isBooked: false,
    };
    const prisma = {
      tutorProfile: {
        findFirst: jest.fn().mockResolvedValue({ id: 'tutor-profile-1' }),
      },
      availabilitySlot: {
        findMany: jest.fn().mockResolvedValue([mondayEarlySlot]),
      },
    };
    const service = new TutorsService(
      prisma as any,
      notificationsMock() as any,
    );

    const resDateOnly = await service.getPublicTutorAvailability(
      'tutor-profile-1',
      '2026-12-14',
    );
    expect(resDateOnly.weekStart).toBe('2026-12-13T17:00:00.000Z');
    expect(resDateOnly.weekEnd).toBe('2026-12-20T17:00:00.000Z');
    expect(resDateOnly.slots).toHaveLength(1);

    const resIsoUtc = await service.getPublicTutorAvailability(
      'tutor-profile-1',
      '2026-12-14T00:00:00.000Z',
    );
    expect(resIsoUtc.weekStart).toBe('2026-12-13T17:00:00.000Z');
    expect(resIsoUtc.weekEnd).toBe('2026-12-20T17:00:00.000Z');

    const resPrevSundayNightVn = await service.getPublicTutorAvailability(
      'tutor-profile-1',
      '2026-12-13T15:00:00.000Z', // Sun Dec 13 22:00 GMT+7
    );
    expect(resPrevSundayNightVn.weekStart).toBe('2026-12-06T17:00:00.000Z');
    expect(resPrevSundayNightVn.weekEnd).toBe('2026-12-13T17:00:00.000Z');
  });

  it('matches TP.HCM city filter and keyword aliases against TP. Hồ Chí Minh profiles', async () => {
    const hcmProfile = makeProfile({
      id: 'tutor-hcm',
      verificationStatus: TutorVerificationStatus.APPROVED,
      locationCity: 'TP. Hồ Chí Minh',
      locationDistrict: 'Quận 1',
      ratingAvg: new Prisma.Decimal('5.0'),
      totalSessions: 50,
    });
    const hnProfile = makeProfile({
      id: 'tutor-hn',
      verificationStatus: TutorVerificationStatus.APPROVED,
      locationCity: 'Hà Nội',
      locationDistrict: 'Cầu Giấy',
      ratingAvg: new Prisma.Decimal('4.9'),
      totalSessions: 40,
    });
    const prisma = {
      tutorProfile: {
        findMany: jest.fn().mockResolvedValue([hcmProfile, hnProfile]),
      },
    };
    const service = new TutorsService(
      prisma as any,
      notificationsMock() as any,
    );

    const byAbbr = await service.searchPublicTutors({ city: 'TP.HCM' });
    expect(byAbbr.total).toBe(1);
    expect(byAbbr.items[0].id).toBe('tutor-hcm');

    const byCompact = await service.searchPublicTutors({
      city: 'TPHCM',
    });
    expect(byCompact.total).toBe(1);
    expect(byCompact.items[0].id).toBe('tutor-hcm');

    const byKeyword = await service.searchPublicTutors({ q: 'TP.HCM' });
    expect(byKeyword.total).toBe(1);
    expect(byKeyword.items[0].id).toBe('tutor-hcm');
  });

  it('serializes KYC documents to protected /api/v1/tutors/documents/:id/file URLs, audits admin views, and restricts access to admin or owner', async () => {
    const seededProfile = makeProfile({
      documents: [
        {
          id: 'doc-seed-1',
          type: TutorDocumentType.NATIONAL_ID_FRONT,
          status: TutorDocumentStatus.PENDING,
          fileName: 'tutor.pending@test.local-NATIONAL_ID_FRONT.pdf',
          filePath: 'seed/tutor.pending@test.local/NATIONAL_ID_FRONT.pdf',
          mimeType: 'application/pdf',
          fileSizeBytes: 1024,
          rejectionReason: null,
          reviewedAt: null,
        },
      ],
    });
    const documentRow = {
      id: 'doc-seed-1',
      type: TutorDocumentType.NATIONAL_ID_FRONT,
      fileName: 'tutor.pending@test.local-NATIONAL_ID_FRONT.pdf',
      filePath: 'seed/tutor.pending@test.local/NATIONAL_ID_FRONT.pdf',
      mimeType: 'application/pdf',
      tutorProfile: { userId: tutorUser.id },
    };
    const prisma = {
      tutorProfile: {
        findUnique: jest.fn().mockResolvedValue(seededProfile),
      },
      tutorDocument: {
        findFirst: jest.fn().mockResolvedValue(documentRow),
      },
      adminAuditLog: {
        create: jest.fn().mockResolvedValue({ id: 'audit-1' }),
      },
    };
    const service = new TutorsService(
      prisma as any,
      notificationsMock() as any,
    );

    const detail = await service.getAdminTutor(seededProfile.id);
    expect(detail.documents[0].filePath).toMatch(
      /^https?:\/\/[^/]+\/api\/v1\/tutors\/documents\/doc-seed-1\/file$/,
    );

    // Admin can open KYC document and an audit log entry is recorded
    const adminFile = await service.openDocument(
      {
        id: 'admin-1',
        email: 'admin@example.com',
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
      },
      'doc-seed-1',
    );
    expect(adminFile.mimeType).toBe('application/pdf');
    expect(adminFile.path).toMatch(/NATIONAL_ID_FRONT\.pdf$/);
    expect(prisma.adminAuditLog.create).toHaveBeenCalledTimes(1);

    // Document owner (tutor) can open their own KYC document without admin audit
    const ownerFile = await service.openDocument(tutorUser, 'doc-seed-1');
    expect(ownerFile.mimeType).toBe('application/pdf');
    expect(prisma.adminAuditLog.create).toHaveBeenCalledTimes(1);

    // Student cannot open another tutor's KYC document (anti-enumeration 404)
    await expect(
      service.openDocument(
        {
          id: 'student-1',
          email: 'student@example.com',
          role: UserRole.STUDENT,
          status: UserStatus.ACTIVE,
        },
        'doc-seed-1',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);

    // Another tutor cannot open someone else's KYC document (anti-enumeration 404)
    await expect(
      service.openDocument(
        {
          id: 'other-tutor-2',
          email: 'other@example.com',
          role: UserRole.TUTOR,
          status: UserStatus.ACTIVE,
        },
        'doc-seed-1',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);

    // Path traversal attempts are rejected with NotFoundException
    prisma.tutorDocument.findFirst.mockResolvedValueOnce({
      ...documentRow,
      filePath: 'private-uploads/../../etc/passwd',
    });
    await expect(
      service.openDocument(tutorUser, 'doc-seed-1'),
    ).rejects.toBeInstanceOf(NotFoundException);

    const pdfBuffer = buildSeedKycPdfBuffer({
      tutorLabel: 'tutor.pending@test.local',
      documentType: 'NATIONAL_ID_FRONT',
    });
    expect(pdfBuffer.subarray(0, 8).toString('utf8')).toBe('%PDF-1.4');
    expect(pdfBuffer.toString('utf8')).toContain('%%EOF');
  });

  it('locks tutor calendar in transaction and rejects overlapping availability slots', async () => {
    const day = Date.now() + 86_400_000;
    const tx = {
      $executeRaw: jest.fn(),
      tutorProfile: {
        upsert: jest.fn().mockResolvedValue({ id: 'tutor-profile-1' }),
      },
      availabilitySlot: {
        findFirst: jest.fn().mockResolvedValue({ id: 'slot-7-to-9' }),
        create: jest.fn(),
      },
      booking: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const service = new TutorsService(
      prisma as any,
      notificationsMock() as any,
    );

    await expect(
      service.createAvailabilitySlot(tutorUser as any, {
        startsAt: new Date(day + 3_600_000).toISOString(),
        endsAt: new Date(day + 3 * 3_600_000).toISOString(),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.availabilitySlot.create).not.toHaveBeenCalled();
  });
});
