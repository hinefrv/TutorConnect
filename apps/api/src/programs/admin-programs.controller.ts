import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  AdminAuditAction,
  PaymentStatus,
  PayoutStatus,
  Prisma,
  ProgramStatus,
  SupportStatus,
  UserRole,
} from '@prisma/client';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type { Request } from 'express';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { readProgramPolicy } from './program-policy';
import { summarise } from './program-summary';
import { ProgramsService } from './programs.service';

type AuthenticatedRequest = Request & { user: AuthenticatedUser };

class ReasonDto {
  @IsString() @MinLength(10) @MaxLength(1000) reason: string;
}
class SubjectDto {
  @IsString() @MinLength(2) @MaxLength(100) name: string;
  @IsOptional() @IsString() @MaxLength(100) category?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
class PolicyDto {
  @IsInt() @Min(0) @Max(168) cancelNoticeHours: number;
}

const slug = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Courses, their money and disputes. No lesson content or answers. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
@Controller('admin/programs')
export class AdminProgramsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly programs: ProgramsService,
  ) {}

  @Get()
  async overview(@Req() req: AuthenticatedRequest) {
    const [programs, enrollments, disputes, subjects, policy] =
      await Promise.all([
        this.prisma.program.findMany({
          include: {
            subject: true,
            tutorProfile: { include: { user: true } },
            _count: { select: { enrollments: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 200,
        }),
        this.prisma.programEnrollment.findMany({
          include: {
            program: {
              include: { tutorProfile: { include: { user: true } } },
            },
            learner: true,
            bookings: {
              where: { deletedAt: null },
              include: { payment: true },
            },
          },
          orderBy: { createdAt: 'desc' },
          take: 500,
        }),
        this.prisma.programDispute.findMany({
          include: {
            enrollment: { include: { program: true, learner: true } },
          },
          orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
          take: 100,
        }),
        this.prisma.subject.findMany({
          orderBy: { name: 'asc' },
          include: { _count: { select: { programs: true, bookings: true } } },
        }),
        readProgramPolicy(this.prisma),
      ]);
    await this.audit(req.user, AdminAuditAction.PROGRAMS_VIEWED, null);

    const rows = enrollments.map((item) => {
      const summary = summarise(item.status, item.bookings);
      const sum = (
        pick: (payment: Prisma.PaymentGetPayload<object>) => number,
      ) =>
        item.bookings.reduce(
          (total, booking) =>
            total + (booking.payment ? pick(booking.payment) : 0),
          0,
        );
      return {
        id: item.id,
        title: item.program.title,
        tutorName: item.program.tutorProfile.user.fullName,
        learnerName: item.learner.fullName,
        state: summary.state,
        sessionCount: item.sessionCount,
        completed: summary.completed,
        upcoming: summary.upcoming,
        price: Number(item.price),
        paid: summary.paid,
        refunded: summary.refunded,
        platformFee: sum((payment) =>
          payment.status === PaymentStatus.PAID
            ? Number(payment.platformFeeAmount)
            : 0,
        ),
        held: sum((payment) =>
          payment.status === PaymentStatus.PAID &&
          payment.payoutStatus === PayoutStatus.HELD
            ? Number(payment.amount)
            : 0,
        ),
        released: sum((payment) =>
          payment.payoutStatus === PayoutStatus.RELEASED
            ? Number(payment.tutorPayoutAmount)
            : 0,
        ),
        cancelReason: item.cancelReason,
        createdAt: item.createdAt.toISOString(),
      };
    });
    const ended = rows.filter(
      (item) => item.state === 'COMPLETED' || item.state === 'CANCELLED',
    );

    return {
      policy,
      stats: {
        programs: programs.length,
        published: programs.filter(
          (item) => item.status === ProgramStatus.PUBLISHED,
        ).length,
        enrollments: rows.length,
        learners: new Set(enrollments.map((item) => item.learnerId)).size,
        active: rows.filter((item) => item.state === 'ACTIVE').length,
        completed: rows.filter((item) => item.state === 'COMPLETED').length,
        // Of the courses that have ended, how many ran to the end.
        completionRate: ended.length
          ? ended.filter((item) => item.state === 'COMPLETED').length /
            ended.length
          : null,
        paid: rows.reduce((sum, item) => sum + item.paid, 0),
        refunded: rows.reduce((sum, item) => sum + item.refunded, 0),
        platformFee: rows.reduce((sum, item) => sum + item.platformFee, 0),
      },
      programs: programs.map((item) => ({
        id: item.id,
        title: item.title,
        tutorName: item.tutorProfile.user.fullName,
        subject: item.subject?.name ?? null,
        status: item.status,
        price: Number(item.price),
        sessionCount: item.sessionCount,
        enrollments: item._count.enrollments,
      })),
      enrollments: rows,
      disputes: disputes.map((item) => ({
        id: item.id,
        enrollmentId: item.enrollmentId,
        title: item.enrollment.program.title,
        learnerName: item.enrollment.learner.fullName,
        message: item.message,
        status: item.status,
        resolution: item.resolution,
        createdAt: item.createdAt.toISOString(),
      })),
      subjects: subjects.map((item) => ({
        id: item.id,
        name: item.name,
        category: item.category,
        isActive: item.isActive,
        programs: item._count.programs,
        bookings: item._count.bookings,
      })),
    };
  }

  @Post(':id/archive')
  @HttpCode(200)
  async archive(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
  ) {
    const { count } = await this.prisma.program.updateMany({
      where: { id },
      data: { status: ProgramStatus.ARCHIVED },
    });
    if (!count) throw new NotFoundException('program not found');
    await this.audit(req.user, AdminAuditAction.PROGRAM_ARCHIVED, id, {
      reason: dto.reason,
    });
    return { id };
  }

  /** Support cancellation: every lesson not yet taught is refunded. */
  @Post('enrollments/:id/cancel')
  @HttpCode(200)
  async cancel(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
  ) {
    const found = await this.prisma.programEnrollment.count({ where: { id } });
    if (!found) throw new NotFoundException('registration not found');
    await this.programs.cancelEnrollment(id, {
      actorId: req.user.id,
      reason: dto.reason,
      byLearner: false,
    });
    await this.audit(
      req.user,
      AdminAuditAction.PROGRAM_CANCELLED_BY_ADMIN,
      id,
      { reason: dto.reason },
    );
    return { id };
  }

  @Post('disputes/:id/resolve')
  @HttpCode(200)
  async resolve(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
  ) {
    const item = await this.prisma.programDispute.findUnique({
      where: { id },
    });
    if (!item) throw new NotFoundException('dispute not found');
    const asker = await this.prisma.user.findUniqueOrThrow({
      where: { id: item.userId },
      select: { role: true },
    });
    await this.prisma.programDispute.update({
      where: { id },
      data: {
        status: SupportStatus.RESOLVED,
        resolution: dto.reason,
        handledById: req.user.id,
        resolvedAt: new Date(),
      },
    });
    await this.prisma.notification.create({
      data: {
        userId: item.userId,
        type: 'PROGRAM_UPDATE',
        title: 'Khiếu nại về khoá học đã được trả lời',
        body: 'Mở để xem chi tiết.',
        actionUrl: `${asker.role === UserRole.TUTOR ? '/tutor' : ''}/programs/${item.enrollmentId}`,
      },
    });
    await this.audit(req.user, AdminAuditAction.PROGRAM_DISPUTE_RESOLVED, id);
    return { id };
  }

  @Post('subjects')
  addSubject(@Req() req: AuthenticatedRequest, @Body() dto: SubjectDto) {
    return this.saveSubject(req.user, dto);
  }

  @Patch('subjects/:id')
  editSubject(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SubjectDto,
  ) {
    return this.saveSubject(req.user, dto, id);
  }

  @Patch('policy')
  async policy(@Req() req: AuthenticatedRequest, @Body() dto: PolicyDto) {
    const value = { cancelNoticeHours: dto.cancelNoticeHours };
    await this.prisma.systemSetting.upsert({
      where: { key: 'program' },
      create: { key: 'program', value },
      update: { value },
    });
    await this.audit(req.user, AdminAuditAction.SETTINGS_UPDATED, null, value);
    return value;
  }

  private async saveSubject(
    actor: AuthenticatedUser,
    dto: SubjectDto,
    id?: string,
  ) {
    const data = {
      name: dto.name.trim(),
      category: dto.category?.trim() || null,
      isActive: dto.isActive ?? true,
    };
    try {
      // A subject in use is switched off, never deleted.
      const saved = id
        ? await this.prisma.subject.update({ where: { id }, data })
        : await this.prisma.subject.create({
            data: { ...data, slug: slug(data.name) || `mon-${Date.now()}` },
          });
      await this.audit(actor, AdminAuditAction.SUBJECT_SAVED, saved.id, data);
      return saved;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') {
          throw new ConflictException('Môn học này đã có.');
        }
        if (error.code === 'P2025') {
          throw new NotFoundException('subject not found');
        }
      }
      throw error;
    }
  }

  private audit(
    actor: AuthenticatedUser,
    action: AdminAuditAction,
    resourceId: string | null,
    metadata?: Prisma.InputJsonValue,
  ) {
    return this.prisma.adminAuditLog.create({
      data: {
        actorId: actor.id,
        action,
        resourceType: 'program',
        resourceId,
        metadata,
      },
    });
  }
}
