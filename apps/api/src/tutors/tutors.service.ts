import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { mkdir, readFile, writeFile } from 'fs/promises';
import { extname, resolve, sep } from 'path';
import { randomUUID } from 'crypto';
import {
  AdminAuditAction,
  BookingStatus,
  NotificationType,
  Prisma,
  TeachingMode,
  SubjectLevel,
  TutorDocumentStatus,
  TutorDocumentType,
  TutorVerificationStatus,
  UserStatus,
  UserRole,
} from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuthenticatedUser } from '../auth/types/auth.types';
import {
  AvailabilityRepeat,
  CreateAvailabilitySlotDto,
} from './dto/tutor-availability.dto';
import { UploadUrlDto } from './dto/upload-url.dto';
import { UpsertTutorProfileDto } from './dto/upsert-tutor-profile.dto';
import {
  SearchTutorsDto,
  TutorSearchSort,
} from './dto/discovery/search-tutors.dto';
import {
  expandSearchAliases,
  matchesSearchTokens,
  normalizeSearchText,
  searchTokens,
} from '../common/search-text';
import { assertContentMatchesMime } from '../common/file-storage';
import {
  resolveKycDocumentDiskPath,
  resolvePrivateUploadsRoot,
  resolveUploadsRoot,
  sanitizeDownloadFileName,
} from '../common/kyc-document-file';

const tutorProfileInclude = {
  user: true,
  subjects: {
    include: {
      subject: true,
    },
    orderBy: {
      createdAt: 'asc',
    },
  },
  documents: {
    where: {
      deletedAt: null,
    },
    orderBy: {
      createdAt: 'asc',
    },
  },
} satisfies Prisma.TutorProfileInclude;

const publicTutorInclude = {
  user: true,
  subjects: {
    include: {
      subject: true,
    },
    orderBy: {
      createdAt: 'asc',
    },
  },
} satisfies Prisma.TutorProfileInclude;

type TutorProfileWithRelations = Prisma.TutorProfileGetPayload<{
  include: typeof tutorProfileInclude;
}>;

type PublicTutorWithRelations = Prisma.TutorProfileGetPayload<{
  include: typeof publicTutorInclude;
}>;

type MultipartFile = {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
};

const MIN_HOURLY_RATE = 50_000;
const MAX_HOURLY_RATE = 5_000_000;
const VN_TIMEZONE_OFFSET_MS = 7 * 60 * 60 * 1000;

@Injectable()
export class TutorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async searchPublicTutors(query: SearchTutorsDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 12;
    const hasTextFilters = Boolean(
      searchTokens(query.q).length ||
      searchTokens(query.city).length ||
      searchTokens(query.district).length,
    );
    const where = this.buildPublicTutorWhere(query, {
      includeTextFilters: !hasTextFilters,
    });
    const orderBy = this.buildPublicTutorOrderBy(query.sort);

    if (hasTextFilters) {
      const profiles = await this.prisma.tutorProfile.findMany({
        where,
        include: publicTutorInclude,
        orderBy,
      });
      const filteredProfiles = this.filterPublicTutorsBySearchText(
        profiles,
        query,
      );
      const total = filteredProfiles.length;
      const start = (page - 1) * pageSize;

      return {
        items: filteredProfiles
          .slice(start, start + pageSize)
          .map((profile) => this.serializePublicTutorCard(profile)),
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      };
    }

    const [total, profiles] = await this.prisma.$transaction([
      this.prisma.tutorProfile.count({ where }),
      this.prisma.tutorProfile.findMany({
        where,
        include: publicTutorInclude,
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: profiles.map((profile) => this.serializePublicTutorCard(profile)),
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  async getPublicTutor(id: string) {
    const profile = await this.prisma.tutorProfile.findFirst({
      where: {
        id,
        verificationStatus: TutorVerificationStatus.APPROVED,
        deletedAt: null,
        user: {
          status: UserStatus.ACTIVE,
          deletedAt: null,
        },
      },
      include: {
        ...publicTutorInclude,
        documents: {
          where: {
            deletedAt: null,
            status: TutorDocumentStatus.APPROVED,
          },
          orderBy: {
            createdAt: 'asc',
          },
        },
      },
    });

    if (!profile) {
      throw new NotFoundException('tutor not found');
    }

    return {
      ...this.serializePublicTutorCard(profile),
      bio: profile.bio,
      introVideoUrl: profile.introVideoUrl,
      approvedAt: profile.approvedAt?.toISOString() ?? null,
      verifiedDocuments: profile.documents.map((document) => ({
        id: document.id,
        type: document.type,
        status: document.status,
      })),
    };
  }

  async getPublicTutorAvailability(id: string, weekStart?: string) {
    const profile = await this.prisma.tutorProfile.findFirst({
      where: {
        id,
        verificationStatus: TutorVerificationStatus.APPROVED,
        deletedAt: null,
        user: {
          status: UserStatus.ACTIVE,
          deletedAt: null,
        },
      },
      select: { id: true },
    });

    if (!profile) {
      throw new NotFoundException('tutor not found');
    }

    const start = this.normalizeWeekStart(weekStart);
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 7);

    const slots = await this.prisma.availabilitySlot.findMany({
      where: {
        tutorProfileId: id,
        deletedAt: null,
        startsAt: {
          gte: start,
          lt: end,
        },
        isBooked: false,
      },
      orderBy: {
        startsAt: 'asc',
      },
    });

    return {
      tutorId: id,
      weekStart: start.toISOString(),
      weekEnd: end.toISOString(),
      slots: slots.map((slot) => ({
        id: slot.id,
        startsAt: slot.startsAt.toISOString(),
        endsAt: slot.endsAt.toISOString(),
        isBooked: slot.isBooked,
        isAvailable: !slot.isBooked,
      })),
    };
  }

  async getMyProfile(user: AuthenticatedUser) {
    this.assertTutor(user);

    const profile = await this.prisma.tutorProfile.upsert({
      where: { userId: user.id },
      create: { userId: user.id },
      update: {},
      include: tutorProfileInclude,
    });

    return this.serializeProfile(profile);
  }

  async getMyAvailability(user: AuthenticatedUser, weekStart?: string) {
    this.assertTutor(user);

    const profile = await this.prisma.tutorProfile.upsert({
      where: { userId: user.id },
      create: { userId: user.id },
      update: {},
      select: { id: true },
    });

    return this.getAvailabilityForProfile(profile.id, weekStart);
  }

  async createAvailabilitySlot(
    user: AuthenticatedUser,
    dto: CreateAvailabilitySlotDto,
  ) {
    this.assertTutor(user);

    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    const repeat = dto.repeat ?? AvailabilityRepeat.NONE;
    const occurrences =
      repeat === AvailabilityRepeat.NONE ? 1 : (dto.occurrences ?? 4);

    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
      throw new BadRequestException('availability time must be valid');
    }

    if (startsAt <= new Date()) {
      throw new BadRequestException('availability slot must be in the future');
    }

    if (endsAt <= startsAt) {
      throw new BadRequestException('availability end must be after start');
    }

    const durationMinutes =
      (endsAt.getTime() - startsAt.getTime()) / (60 * 1000);

    if (durationMinutes < 30 || durationMinutes > 240) {
      throw new BadRequestException(
        'availability slot duration must be between 30 and 240 minutes',
      );
    }

    if (occurrences < 1 || occurrences > 24) {
      throw new BadRequestException('occurrences must be between 1 and 24');
    }

    const profile = await this.prisma.tutorProfile.upsert({
      where: { userId: user.id },
      create: { userId: user.id },
      update: {},
      select: { id: true },
    });

    const slotsToCreate = Array.from({ length: occurrences }, (_, index) => {
      const slotStart = this.shiftAvailabilityDate(startsAt, repeat, index);
      const slotEnd = this.shiftAvailabilityDate(endsAt, repeat, index);

      return { startsAt: slotStart, endsAt: slotEnd };
    });

    const overlapping = await this.prisma.availabilitySlot.findFirst({
      where: {
        tutorProfileId: profile.id,
        deletedAt: null,
        OR: slotsToCreate.map((slot) => ({
          startsAt: { lt: slot.endsAt },
          endsAt: { gt: slot.startsAt },
        })),
      },
      select: { id: true },
    });

    if (overlapping) {
      throw new BadRequestException(
        'Khung giờ này bị trùng với lịch rảnh đã có. Vui lòng chọn thời gian khác.',
      );
    }

    const created = await this.prisma.$transaction(
      slotsToCreate.map((slot) =>
        this.prisma.availabilitySlot.create({
          data: {
            tutorProfileId: profile.id,
            startsAt: slot.startsAt,
            endsAt: slot.endsAt,
          },
        }),
      ),
    );

    return {
      slots: created.map((slot) => this.serializeAvailabilitySlot(slot)),
    };
  }

  async deleteAvailabilitySlot(user: AuthenticatedUser, id: string) {
    this.assertTutor(user);

    const profile = await this.prisma.tutorProfile.findUnique({
      where: { userId: user.id },
      select: { id: true },
    });

    if (!profile) {
      throw new NotFoundException('tutor profile not found');
    }

    const slot = await this.prisma.availabilitySlot.findFirst({
      where: { id, tutorProfileId: profile.id, deletedAt: null },
      include: {
        bookings: {
          where: { deletedAt: null },
          select: { id: true, status: true },
        },
      },
    });

    if (!slot) {
      throw new NotFoundException('availability slot not found');
    }

    const activeBooking = slot.bookings.find(
      (booking) => booking.status !== BookingStatus.CANCELLED,
    );

    if (activeBooking?.status === BookingStatus.COMPLETED) {
      throw new BadRequestException('completed booking slot cannot be removed');
    }

    if (slot.isBooked || activeBooking) {
      throw new BadRequestException(
        'availability slot with an active booking cannot be removed',
      );
    }

    const updated = await this.prisma.availabilitySlot.update({
      where: { id },
      data: {
        isBooked: false,
        deletedAt: new Date(),
      },
    });

    return this.serializeAvailabilitySlot(updated);
  }

  async upsertMyProfile(user: AuthenticatedUser, dto: UpsertTutorProfileDto) {
    this.assertTutor(user);

    const parsedHourlyRate =
      dto.hourlyRate !== undefined
        ? this.parseAndValidateHourlyRate(dto.hourlyRate)
        : undefined;

    const profile = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.tutorProfile.findUnique({
        where: { userId: user.id },
        select: { verificationStatus: true },
      });
      const isApproved =
        existing?.verificationStatus === TutorVerificationStatus.APPROVED;

      const savedProfile = await tx.tutorProfile.upsert({
        where: { userId: user.id },
        create: {
          userId: user.id,
          headline: dto.headline,
          bio: dto.bio,
          introVideoUrl: dto.introVideoUrl,
          experienceYears: dto.experienceYears,
          hourlyRate: parsedHourlyRate,
          teachingMode: dto.teachingMode,
          locationCity: dto.locationCity,
          locationDistrict: dto.locationDistrict,
        },
        update: {
          headline: dto.headline,
          bio: dto.bio,
          introVideoUrl: dto.introVideoUrl,
          experienceYears: dto.experienceYears,
          hourlyRate: parsedHourlyRate,
          teachingMode: dto.teachingMode,
          locationCity: dto.locationCity,
          locationDistrict: dto.locationDistrict,
          ...(isApproved
            ? {}
            : {
                verificationStatus: TutorVerificationStatus.DRAFT,
                rejectionReason: null,
                rejectedAt: null,
              }),
        },
      });

      if (dto.subjects) {
        await this.replaceTutorSubjects(tx, savedProfile.id, dto.subjects);
      }

      return tx.tutorProfile.findUniqueOrThrow({
        where: { id: savedProfile.id },
        include: tutorProfileInclude,
      });
    });

    return this.serializeProfile(profile);
  }

  async submitMyVerification(user: AuthenticatedUser) {
    this.assertTutor(user);

    const profile = await this.prisma.tutorProfile.findUnique({
      where: { userId: user.id },
      include: tutorProfileInclude,
    });

    if (!profile) {
      throw new BadRequestException('tutor profile must be created first');
    }

    this.assertProfileReady(profile);

    const updated = await this.prisma.tutorProfile.update({
      where: { id: profile.id },
      data: {
        verificationStatus: TutorVerificationStatus.PENDING_REVIEW,
        verificationSubmittedAt: new Date(),
        rejectedAt: null,
        rejectionReason: null,
      },
      include: tutorProfileInclude,
    });

    return this.serializeProfile(updated);
  }

  async getMyDocuments(user: AuthenticatedUser) {
    this.assertTutor(user);

    const profile = await this.prisma.tutorProfile.findUnique({
      where: { userId: user.id },
      include: { documents: { where: { deletedAt: null } } },
    });

    return (
      profile?.documents.map((document) => this.serializeDocument(document)) ??
      []
    );
  }

  createUploadUrl(user: AuthenticatedUser, dto: UploadUrlDto) {
    this.assertTutor(user);

    const safeName = dto.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const objectKey = `tutor-documents/${user.id}/${Date.now()}-${safeName}`;

    return {
      uploadUrl: `mock://local-upload/${objectKey}`,
      filePath: objectKey,
      expiresIn: 900,
    };
  }

  async uploadAvatar(user: AuthenticatedUser, file?: MultipartFile) {
    this.assertTutor(user);
    this.assertUploadFile(file, ['image/jpeg', 'image/png', 'image/webp']);

    const stored = await this.storeUpload(file, `avatars/${user.id}`);
    const profile = await this.prisma.tutorProfile.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        avatarUrl: stored.publicUrl,
      },
      update: {
        avatarUrl: stored.publicUrl,
      },
      include: tutorProfileInclude,
    });

    return this.serializeProfile(profile);
  }

  async uploadDocument(
    user: AuthenticatedUser,
    type: TutorDocumentType,
    file?: MultipartFile,
  ) {
    this.assertTutor(user);
    this.assertUploadFile(file, [
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf',
    ]);

    const profile = await this.prisma.tutorProfile.upsert({
      where: { userId: user.id },
      create: { userId: user.id },
      update: {},
    });
    const stored = await this.storePrivateUpload(
      file,
      `tutor-documents/${user.id}`,
    );

    const document = await this.prisma.tutorDocument.create({
      data: {
        tutorProfileId: profile.id,
        uploadedById: user.id,
        type,
        fileName: file.originalname,
        filePath: stored.storagePath,
        mimeType: file.mimetype || 'application/octet-stream',
        fileSizeBytes: file.size,
      },
    });

    return this.serializeDocument(document);
  }

  async getDocumentFile(user: AuthenticatedUser, documentId: string) {
    const document = await this.prisma.tutorDocument.findFirst({
      where: { id: documentId, deletedAt: null },
      include: {
        tutorProfile: {
          select: { userId: true },
        },
      },
    });

    if (!document) {
      throw new NotFoundException('document not found');
    }

    const isAdmin =
      user.role === UserRole.ADMIN || user.role === UserRole.SUPER_ADMIN;
    const isOwner = document.tutorProfile.userId === user.id;

    if (!isAdmin && !isOwner) {
      throw new ForbiddenException(
        'you do not have permission to view this document',
      );
    }

    const diskPath = await resolveKycDocumentDiskPath(document.filePath);
    if (!diskPath) {
      throw new NotFoundException('document file not found');
    }

    const buffer = await readFile(diskPath);
    const allowedMimeTypes = new Set([
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf',
    ]);
    const contentType = allowedMimeTypes.has(document.mimeType)
      ? document.mimeType
      : 'application/octet-stream';

    return {
      buffer,
      contentType,
      fileName: sanitizeDownloadFileName(document.fileName),
    };
  }

  async listAdminTutors(status?: TutorVerificationStatus) {
    const profiles = await this.prisma.tutorProfile.findMany({
      where: {
        deletedAt: null,
        ...(status ? { verificationStatus: status } : {}),
      },
      include: {
        user: true,
        _count: {
          select: {
            subjects: true,
            documents: true,
          },
        },
      },
      orderBy: [{ verificationSubmittedAt: 'desc' }, { createdAt: 'desc' }],
    });

    return profiles.map((profile) => ({
      id: profile.id,
      fullName: profile.user.fullName,
      email: profile.user.email,
      avatarUrl: this.toPublicUploadUrl(profile.avatarUrl),
      city: profile.locationCity,
      district: profile.locationDistrict,
      subjectCount: profile._count.subjects,
      documentCount: profile._count.documents,
      submittedAt: profile.verificationSubmittedAt?.toISOString() ?? null,
      status: profile.verificationStatus,
    }));
  }

  async getAdminTutor(id: string) {
    const profile = await this.prisma.tutorProfile.findUnique({
      where: { id },
      include: tutorProfileInclude,
    });

    if (!profile) {
      throw new NotFoundException('tutor profile not found');
    }

    return this.serializeProfile(profile);
  }

  async approveTutor(admin: AuthenticatedUser, id: string) {
    this.assertAdmin(admin);

    const profile = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.tutorProfile.update({
        where: { id },
        data: {
          verificationStatus: TutorVerificationStatus.APPROVED,
          approvedAt: new Date(),
          rejectedAt: null,
          rejectionReason: null,
        },
        include: tutorProfileInclude,
      });

      await tx.tutorDocument.updateMany({
        where: {
          tutorProfileId: id,
          deletedAt: null,
          status: TutorDocumentStatus.PENDING,
        },
        data: {
          status: TutorDocumentStatus.APPROVED,
          reviewedById: admin.id,
          reviewedAt: new Date(),
          rejectionReason: null,
        },
      });

      await tx.adminAuditLog.create({
        data: {
          actorId: admin.id,
          action: AdminAuditAction.TUTOR_APPROVED,
          resourceType: 'tutor_profile',
          resourceId: id,
        },
      });

      await this.notifications.create(tx, {
        userId: updated.userId,
        type: NotificationType.TUTOR_VERIFICATION_UPDATED,
        title: 'Hồ sơ gia sư đã được duyệt',
        body: 'Hồ sơ của bạn đã được admin phê duyệt và sẵn sàng nhận đặt lịch.',
        actionUrl: '/tutor/profile',
      });

      return tx.tutorProfile.findUniqueOrThrow({
        where: { id: updated.id },
        include: tutorProfileInclude,
      });
    });

    return this.serializeProfile(profile);
  }

  async rejectTutor(admin: AuthenticatedUser, id: string, reason: string) {
    this.assertAdmin(admin);

    const profile = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.tutorProfile.update({
        where: { id },
        data: {
          verificationStatus: TutorVerificationStatus.REJECTED,
          rejectedAt: new Date(),
          rejectionReason: reason,
        },
        include: tutorProfileInclude,
      });

      await tx.adminAuditLog.create({
        data: {
          actorId: admin.id,
          action: AdminAuditAction.TUTOR_REJECTED,
          resourceType: 'tutor_profile',
          resourceId: id,
          reason,
        },
      });

      await this.notifications.create(tx, {
        userId: updated.userId,
        type: NotificationType.TUTOR_VERIFICATION_UPDATED,
        title: 'Hồ sơ gia sư bị từ chối',
        body: reason,
        actionUrl: '/tutor/onboarding',
      });

      return updated;
    });

    return this.serializeProfile(profile);
  }

  private async replaceTutorSubjects(
    tx: Prisma.TransactionClient,
    tutorProfileId: string,
    subjects: Array<{ subjectId: string; level: SubjectLevel }>,
  ) {
    const subjectIds = [
      ...new Set(subjects.map((subject) => subject.subjectId)),
    ];
    const existingSubjects = await tx.subject.findMany({
      where: { id: { in: subjectIds }, isActive: true },
      select: { id: true },
    });

    if (existingSubjects.length !== subjectIds.length) {
      throw new BadRequestException('one or more subjects are invalid');
    }

    await tx.tutorSubject.deleteMany({ where: { tutorProfileId } });

    if (!subjects.length) {
      return;
    }

    await tx.tutorSubject.createMany({
      data: subjects.map((subject) => ({
        tutorProfileId,
        subjectId: subject.subjectId,
        level: subject.level,
      })),
      skipDuplicates: true,
    });
  }

  private buildPublicTutorWhere(
    query: SearchTutorsDto,
    options: { includeTextFilters?: boolean } = {},
  ): Prisma.TutorProfileWhereInput {
    const subjectFilters: Prisma.TutorSubjectWhereInput[] = [];
    const includeTextFilters = options.includeTextFilters ?? true;

    if (query.subjectId) {
      subjectFilters.push({ subjectId: query.subjectId });
    }

    if (query.level) {
      subjectFilters.push({ level: query.level });
    }

    const where: Prisma.TutorProfileWhereInput = {
      deletedAt: null,
      verificationStatus: TutorVerificationStatus.APPROVED,
      user: {
        status: UserStatus.ACTIVE,
        deletedAt: null,
      },
      ...(includeTextFilters && query.q
        ? {
            OR: [
              { headline: { contains: query.q, mode: 'insensitive' } },
              { bio: { contains: query.q, mode: 'insensitive' } },
              {
                user: { fullName: { contains: query.q, mode: 'insensitive' } },
              },
              {
                subjects: {
                  some: {
                    subject: {
                      name: { contains: query.q, mode: 'insensitive' },
                    },
                  },
                },
              },
            ],
          }
        : {}),
      ...(includeTextFilters && query.city
        ? { locationCity: { contains: query.city, mode: 'insensitive' } }
        : {}),
      ...(includeTextFilters && query.district
        ? {
            locationDistrict: {
              contains: query.district,
              mode: 'insensitive',
            },
          }
        : {}),
      ...(query.teachingMode
        ? {
            teachingMode:
              query.teachingMode === TeachingMode.BOTH
                ? TeachingMode.BOTH
                : { in: [query.teachingMode, TeachingMode.BOTH] },
          }
        : {}),
      ...(query.minPrice !== undefined || query.maxPrice !== undefined
        ? {
            hourlyRate: {
              ...(query.minPrice !== undefined
                ? { gte: new Prisma.Decimal(query.minPrice) }
                : {}),
              ...(query.maxPrice !== undefined
                ? { lte: new Prisma.Decimal(query.maxPrice) }
                : {}),
            },
          }
        : {}),
      ...(query.minRating !== undefined
        ? { ratingAvg: { gte: new Prisma.Decimal(query.minRating) } }
        : {}),
      ...(subjectFilters.length
        ? {
            subjects: {
              some: {
                AND: subjectFilters,
              },
            },
          }
        : {}),
    };

    return where;
  }

  private filterPublicTutorsBySearchText(
    profiles: PublicTutorWithRelations[],
    query: SearchTutorsDto,
  ) {
    const keywordTokens = searchTokens(query.q);
    const cityTokens = searchTokens(query.city);
    const districtTokens = searchTokens(query.district);
    const shouldRank =
      (query.sort ?? TutorSearchSort.RELEVANCE) === TutorSearchSort.RELEVANCE;

    const matched = profiles
      .map((profile, index) => ({
        index,
        profile,
        score: this.scorePublicTutorSearchMatch(profile, keywordTokens),
      }))
      .filter(({ profile }) => {
        const searchText = this.buildPublicTutorSearchText(profile);
        const locationText = [profile.locationCity, profile.locationDistrict]
          .filter(Boolean)
          .join(' ');

        return (
          matchesSearchTokens(searchText, keywordTokens) &&
          matchesSearchTokens(locationText, cityTokens) &&
          matchesSearchTokens(locationText, districtTokens)
        );
      });

    if (!shouldRank) {
      return matched.map((item) => item.profile);
    }

    return matched
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .map((item) => item.profile);
  }

  private buildPublicTutorSearchText(profile: PublicTutorWithRelations) {
    return [
      profile.user.fullName,
      profile.headline,
      profile.bio,
      profile.locationCity,
      profile.locationDistrict,
      profile.teachingMode,
      ...profile.subjects.flatMap((item) => [
        item.subject.name,
        item.subject.slug,
        item.subject.category,
        item.level,
      ]),
    ]
      .filter(Boolean)
      .join(' ');
  }

  private scorePublicTutorSearchMatch(
    profile: PublicTutorWithRelations,
    tokens: string[],
  ) {
    if (!tokens.length) return 0;

    const weightedFields = [
      { text: profile.user.fullName, weight: 8 },
      { text: profile.headline, weight: 5 },
      {
        text: profile.subjects
          .map((item) => `${item.subject.name} ${item.subject.slug}`)
          .join(' '),
        weight: 5,
      },
      {
        text: [profile.locationDistrict, profile.locationCity]
          .filter(Boolean)
          .join(' '),
        weight: 3,
      },
      { text: profile.bio, weight: 1 },
    ];

    return weightedFields.reduce((score, field) => {
      const normalized = expandSearchAliases(normalizeSearchText(field.text));
      return (
        score +
        tokens.reduce((fieldScore, token) => {
          if (!normalized.includes(token)) return fieldScore;
          return (
            fieldScore +
            (normalized.startsWith(token) ? field.weight + 2 : field.weight)
          );
        }, 0)
      );
    }, 0);
  }

  private buildPublicTutorOrderBy(
    sort?: TutorSearchSort,
  ): Prisma.TutorProfileOrderByWithRelationInput[] {
    switch (sort) {
      case TutorSearchSort.PRICE_ASC:
        return [{ hourlyRate: 'asc' }, { ratingAvg: 'desc' }];
      case TutorSearchSort.PRICE_DESC:
        return [{ hourlyRate: 'desc' }, { ratingAvg: 'desc' }];
      case TutorSearchSort.RATING_DESC:
        return [{ ratingAvg: 'desc' }, { totalSessions: 'desc' }];
      case TutorSearchSort.NEWEST:
        return [{ approvedAt: 'desc' }, { createdAt: 'desc' }];
      case TutorSearchSort.RELEVANCE:
      default:
        return [
          { ratingAvg: 'desc' },
          { totalSessions: 'desc' },
          { approvedAt: 'desc' },
        ];
    }
  }

  private normalizeWeekStart(value?: string) {
    const normalizedInput =
      value && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())
        ? `${value.trim()}T00:00:00.000+07:00`
        : value;
    const date = normalizedInput ? new Date(normalizedInput) : new Date();

    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException('weekStart must be a valid ISO date');
    }

    const vnDate = new Date(date.getTime() + VN_TIMEZONE_OFFSET_MS);
    const vnStart = new Date(
      Date.UTC(
        vnDate.getUTCFullYear(),
        vnDate.getUTCMonth(),
        vnDate.getUTCDate(),
      ),
    );
    const day = vnStart.getUTCDay();
    const offset = day === 0 ? -6 : 1 - day;
    vnStart.setUTCDate(vnStart.getUTCDate() + offset);

    return new Date(vnStart.getTime() - VN_TIMEZONE_OFFSET_MS);
  }

  private async getAvailabilityForProfile(
    tutorProfileId: string,
    weekStart?: string,
  ) {
    const start = this.normalizeWeekStart(weekStart);
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 7);

    const slots = await this.prisma.availabilitySlot.findMany({
      where: {
        tutorProfileId,
        deletedAt: null,
        startsAt: {
          gte: start,
          lt: end,
        },
      },
      orderBy: {
        startsAt: 'asc',
      },
    });

    return {
      tutorId: tutorProfileId,
      weekStart: start.toISOString(),
      weekEnd: end.toISOString(),
      slots: slots.map((slot) => this.serializeAvailabilitySlot(slot)),
    };
  }

  private serializeAvailabilitySlot(slot: {
    id: string;
    startsAt: Date;
    endsAt: Date;
    isBooked: boolean;
  }) {
    return {
      id: slot.id,
      startsAt: slot.startsAt.toISOString(),
      endsAt: slot.endsAt.toISOString(),
      isBooked: slot.isBooked,
      isAvailable: !slot.isBooked,
    };
  }

  private shiftAvailabilityDate(
    value: Date,
    repeat: AvailabilityRepeat,
    index: number,
  ) {
    const vnShifted = new Date(value.getTime() + VN_TIMEZONE_OFFSET_MS);

    if (repeat === AvailabilityRepeat.WEEKLY) {
      vnShifted.setUTCDate(vnShifted.getUTCDate() + index * 7);
    }

    if (repeat === AvailabilityRepeat.MONTHLY) {
      vnShifted.setUTCMonth(vnShifted.getUTCMonth() + index);
    }

    return new Date(vnShifted.getTime() - VN_TIMEZONE_OFFSET_MS);
  }

  private assertUploadFile(
    file: MultipartFile | undefined,
    allowedMimeTypes: string[],
  ): asserts file is MultipartFile {
    if (!file) {
      throw new BadRequestException('file is required');
    }

    if (!allowedMimeTypes.includes(file.mimetype)) {
      throw new BadRequestException('unsupported file type');
    }

    const maxSize = file.mimetype === 'application/pdf' ? 8 : 5;

    if (file.size > maxSize * 1024 * 1024) {
      throw new BadRequestException(`file size must be ${maxSize}MB or less`);
    }

    if (!this.extensionFromMime(file.mimetype)) {
      throw new BadRequestException('unsupported file extension');
    }

    assertContentMatchesMime(file);
  }

  private async storeUpload(file: MultipartFile, folder: string) {
    const extension = this.resolveSafeExtension(file);
    const safeFolder = folder.replace(/[^a-zA-Z0-9/_-]/g, '_');
    const fileName = `${Date.now()}-${randomUUID()}${extension}`;
    const relativePath = `${safeFolder}/${fileName}`;
    const uploadRoot = resolveUploadsRoot();
    const absoluteDirectory = resolve(uploadRoot, safeFolder);
    const absolutePath = resolve(absoluteDirectory, fileName);

    if (!absolutePath.startsWith(`${uploadRoot}${sep}`)) {
      throw new BadRequestException('invalid upload path');
    }

    await mkdir(absoluteDirectory, { recursive: true });
    await writeFile(absolutePath, file.buffer);

    return {
      relativePath,
      publicUrl: `/uploads/${relativePath}`,
    };
  }

  private async storePrivateUpload(file: MultipartFile, folder: string) {
    const extension = this.resolveSafeExtension(file);
    const safeFolder = folder.replace(/[^a-zA-Z0-9/_-]/g, '_');
    const fileName = `${Date.now()}-${randomUUID()}${extension}`;
    const relativePath = `${safeFolder}/${fileName}`;
    const privateRoot = resolvePrivateUploadsRoot();
    const absoluteDirectory = resolve(privateRoot, safeFolder);
    const absolutePath = resolve(absoluteDirectory, fileName);

    if (!absolutePath.startsWith(`${privateRoot}${sep}`)) {
      throw new BadRequestException('invalid upload path');
    }

    await mkdir(absoluteDirectory, { recursive: true });
    await writeFile(absolutePath, file.buffer);

    return {
      relativePath,
      storagePath: `private-uploads/${relativePath}`,
    };
  }

  private extensionFromMime(mimeType: string) {
    switch (mimeType) {
      case 'image/jpeg':
        return '.jpg';
      case 'image/png':
        return '.png';
      case 'image/webp':
        return '.webp';
      case 'application/pdf':
        return '.pdf';
      default:
        return '';
    }
  }

  private resolveSafeExtension(file: MultipartFile) {
    const extension = extname(file.originalname).toLowerCase();
    const expected = this.extensionFromMime(file.mimetype);
    const aliases: Record<string, string[]> = {
      '.jpg': ['.jpg', '.jpeg'],
      '.png': ['.png'],
      '.webp': ['.webp'],
      '.pdf': ['.pdf'],
    };

    if (!expected) {
      throw new BadRequestException('unsupported file type');
    }

    if (extension && !(aliases[expected] ?? [expected]).includes(extension)) {
      throw new BadRequestException('file extension does not match file type');
    }

    return expected;
  }

  private toPublicUploadUrl(value: string | null) {
    if (!value) {
      return null;
    }

    if (/^https?:\/\//.test(value)) {
      return value;
    }

    const baseUrl = (
      process.env.API_PUBLIC_URL ??
      `http://localhost:${process.env.PORT ?? 3001}`
    ).replace(/\/+$/, '');

    if (value.startsWith('/uploads/')) {
      return `${baseUrl}${value}`;
    }

    if (value.startsWith('uploads/')) {
      return `${baseUrl}/${value}`;
    }

    if (value.startsWith('seed/') || value.startsWith('/seed/')) {
      return `${baseUrl}/uploads/${value.replace(/^\/+/, '')}`;
    }

    return value;
  }

  private serializePublicTutorCard(profile: PublicTutorWithRelations) {
    return {
      id: profile.id,
      fullName: profile.user.fullName,
      avatarUrl: this.toPublicUploadUrl(profile.avatarUrl),
      headline: profile.headline,
      bioExcerpt: profile.bio
        ? `${profile.bio.slice(0, 180)}${profile.bio.length > 180 ? '...' : ''}`
        : null,
      experienceYears: profile.experienceYears,
      hourlyRate: profile.hourlyRate?.toString() ?? null,
      teachingMode: profile.teachingMode,
      locationCity: profile.locationCity,
      locationDistrict: profile.locationDistrict,
      ratingAvg: profile.ratingAvg.toString(),
      totalSessions: profile.totalSessions,
      verified: true,
      subjects: profile.subjects.map((subject) => ({
        id: subject.id,
        level: subject.level,
        subject: subject.subject,
      })),
    };
  }

  private assertProfileReady(profile: TutorProfileWithRelations) {
    const requiredTypes = [
      TutorDocumentType.NATIONAL_ID_FRONT,
      TutorDocumentType.NATIONAL_ID_BACK,
      TutorDocumentType.DEGREE,
    ];
    const documentTypes = new Set(
      profile.documents.map((document) => document.type),
    );

    const missingRequiredProfileFields = [
      profile.headline,
      profile.bio,
      profile.experienceYears,
      profile.hourlyRate,
      profile.locationCity,
      profile.locationDistrict,
    ].some((value) => value === null || value === undefined || value === '');

    if (missingRequiredProfileFields) {
      throw new BadRequestException('profile information is incomplete');
    }

    this.parseAndValidateHourlyRate(profile.hourlyRate!);

    if (!profile.subjects.length) {
      throw new BadRequestException(
        'at least one teaching subject is required',
      );
    }

    if (requiredTypes.some((type) => !documentTypes.has(type))) {
      throw new BadRequestException(
        'required verification documents are missing',
      );
    }
  }

  private parseAndValidateHourlyRate(value: Prisma.Decimal.Value) {
    let rate: Prisma.Decimal;
    try {
      rate = new Prisma.Decimal(value);
    } catch {
      throw new BadRequestException('hourlyRate must be a valid number');
    }

    if (rate.lt(MIN_HOURLY_RATE) || rate.gt(MAX_HOURLY_RATE)) {
      throw new BadRequestException(
        `hourlyRate must be between ${MIN_HOURLY_RATE} and ${MAX_HOURLY_RATE} VND`,
      );
    }

    return rate;
  }

  private assertTutor(user: AuthenticatedUser) {
    if (user.role !== UserRole.TUTOR) {
      throw new ForbiddenException('tutor role required');
    }
  }

  private assertAdmin(user: AuthenticatedUser) {
    if (user.role !== UserRole.ADMIN && user.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException('admin role required');
    }
  }

  private serializeProfile(profile: TutorProfileWithRelations) {
    return {
      id: profile.id,
      userId: profile.userId,
      fullName: profile.user.fullName,
      email: profile.user.email,
      phone: profile.user.phone,
      avatarUrl: this.toPublicUploadUrl(profile.avatarUrl),
      headline: profile.headline,
      bio: profile.bio,
      introVideoUrl: profile.introVideoUrl,
      experienceYears: profile.experienceYears,
      hourlyRate: profile.hourlyRate?.toString() ?? null,
      teachingMode: profile.teachingMode,
      locationCity: profile.locationCity,
      locationDistrict: profile.locationDistrict,
      verificationStatus: profile.verificationStatus,
      verificationSubmittedAt:
        profile.verificationSubmittedAt?.toISOString() ?? null,
      approvedAt: profile.approvedAt?.toISOString() ?? null,
      rejectedAt: profile.rejectedAt?.toISOString() ?? null,
      rejectionReason: profile.rejectionReason,
      subjects: profile.subjects.map((subject) => ({
        id: subject.id,
        level: subject.level,
        subject: subject.subject,
      })),
      documents: profile.documents.map((document) =>
        this.serializeDocument(document),
      ),
    };
  }

  private toProtectedDocumentUrl(documentId: string) {
    const baseUrl = (
      process.env.API_PUBLIC_URL ??
      `http://localhost:${process.env.PORT ?? 3001}`
    ).replace(/\/+$/, '');

    return `${baseUrl}/api/v1/tutors/documents/${documentId}/file`;
  }

  private serializeDocument(document: {
    id: string;
    type: TutorDocumentType;
    status: string;
    fileName: string;
    filePath: string;
    mimeType: string;
    fileSizeBytes: number;
    rejectionReason: string | null;
    reviewedAt: Date | null;
  }) {
    return {
      id: document.id,
      type: document.type,
      status: document.status,
      fileName: document.fileName,
      filePath: this.toProtectedDocumentUrl(document.id),
      mimeType: document.mimeType,
      fileSizeBytes: document.fileSizeBytes,
      rejectionReason: document.rejectionReason,
      reviewedAt: document.reviewedAt?.toISOString() ?? null,
    };
  }
}
