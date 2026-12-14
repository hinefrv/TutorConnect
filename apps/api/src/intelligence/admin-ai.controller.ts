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
import { AdminAuditAction, JobStatus, Prisma, UserRole } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import type { Request } from 'express';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { modelFor } from '../ai/ai-gateway.service';
import { AiOperationsService } from './ai-operations.service';
import {
  AI_MODELS,
  aiConsent,
  queueSummary,
  readAiSettings,
  writeAiSettings,
} from './summary-queue';

type AuthenticatedRequest = Request & { user: AuthenticatedUser };

class FeaturesDto {
  @IsOptional() @IsBoolean() lesson_summary?: boolean;
  @IsOptional() @IsBoolean() chat?: boolean;
  @IsOptional() @IsBoolean() study_chat?: boolean;
  @IsOptional() @IsBoolean() quiz?: boolean;
  @IsOptional() @IsBoolean() flashcards?: boolean;
  @IsOptional() @IsBoolean() mindmap?: boolean;
  @IsOptional() @IsBoolean() plan_explain?: boolean;
}

class LimitsDto {
  @IsOptional() @IsInt() @Min(0) @Max(100_000) lesson_summary?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100_000) chat?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100_000) study_chat?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100_000) quiz?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100_000) flashcards?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100_000) mindmap?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100_000) plan_explain?: number;
}

class AiSettingsDto {
  @IsOptional() @IsIn(AI_MODELS) model?: (typeof AI_MODELS)[number];
  @IsOptional()
  @ValidateNested()
  @Type(() => FeaturesDto)
  features?: FeaturesDto;
  @IsOptional()
  @ValidateNested()
  @Type(() => LimitsDto)
  dailyLimits?: LimitsDto;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) guestDailyLimit?: number;
  @IsOptional() @IsBoolean() enabled?: boolean;
  @IsOptional() @IsBoolean() autoSummarize?: boolean;
  @IsOptional() @IsNumber() @Min(0) @Max(10_000) monthlyBudgetUsd?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1000) dailyLessonsPerTutor?: number;
  @IsOptional() @IsInt() @Min(0) @Max(3650) transcriptRetentionDays?: number;
}

/** Counts, costs and failures. No transcript and no report content. */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
@Controller('admin/ai')
export class AdminAiController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly operations: AiOperationsService,
  ) {}

  @Get()
  async overview(@Req() request: AuthenticatedRequest) {
    const now = new Date();
    const month = new Date(now.getFullYear(), now.getMonth(), 1);
    const [jobs, groups, started, transcribed, published, usage, settings] =
      await Promise.all([
        this.prisma.summaryJob.findMany({
          orderBy: { queuedAt: 'desc' },
          take: 100,
          include: {
            lesson: {
              select: {
                booking: {
                  select: {
                    id: true,
                    tutorProfile: {
                      select: { user: { select: { fullName: true } } },
                    },
                  },
                },
              },
            },
          },
        }),
        this.prisma.summaryJob.groupBy({ by: ['status'], _count: true }),
        this.prisma.lessonRecord.count({ where: { startedAt: { not: null } } }),
        this.prisma.lessonReport.count(),
        this.prisma.lessonReport.count({
          where: { publishedAt: { not: null } },
        }),
        this.prisma.aiUsage.findMany({
          where: { createdAt: { gte: month } },
          orderBy: { createdAt: 'desc' },
        }),
        readAiSettings(this.prisma),
      ]);
    await this.audit(request.user, AdminAuditAction.AI_OPERATIONS_VIEWED, null);

    const byDay = new Map<
      string,
      { calls: number; input: number; output: number; cost: number }
    >();
    for (const row of usage) {
      const day = row.createdAt.toISOString().slice(0, 10);
      const sum = byDay.get(day) ?? {
        calls: 0,
        input: 0,
        output: 0,
        cost: 0,
      };
      sum.calls += 1;
      sum.input += row.inputTokens + row.cacheReadTokens + row.cacheWriteTokens;
      sum.output += row.outputTokens;
      sum.cost += row.costUsd;
      byDay.set(day, sum);
    }
    const count = (status: JobStatus) =>
      groups.find((item) => item.status === status)?._count ?? 0;
    const done = count(JobStatus.COMPLETED);
    const failed = count(JobStatus.FAILED);

    return {
      lessons: { started, withJournal: transcribed, published },
      jobs: {
        queued: count(JobStatus.QUEUED),
        processing: count(JobStatus.PROCESSING),
        completed: done,
        failed,
        cancelled: count(JobStatus.CANCELLED),
        successRate: done + failed ? done / (done + failed) : null,
        items: jobs.map((job) => ({
          lessonId: job.lessonId,
          bookingId: job.lesson.booking.id,
          tutorName: job.lesson.booking.tutorProfile.user.fullName,
          status: job.status,
          attempts: job.attempts,
          errorCode: job.errorCode,
          queuedAt: job.queuedAt.toISOString(),
        })),
      },
      usage: {
        model: modelFor(settings),
        models: AI_MODELS,
        configured: !!process.env.ANTHROPIC_API_KEY?.trim(),
        monthCostUsd: usage.reduce((sum, row) => sum + row.costUsd, 0),
        monthCalls: usage.length,
        days: [...byDay].map(([day, sum]) => ({ day, ...sum })),
      },
      settings,
      ...(await this.operations.overview(usage)),
    };
  }

  @Post('index/rebuild')
  @HttpCode(202)
  async rebuild(@Req() request: AuthenticatedRequest) {
    await this.operations.rebuild();
    await this.audit(request.user, AdminAuditAction.SETTINGS_UPDATED, null, {
      knowledgeIndex: 'rebuild',
    });
    return { started: true };
  }

  @Post('jobs/:lessonId/retry')
  @HttpCode(200)
  async retry(
    @Req() request: AuthenticatedRequest,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
  ) {
    const lesson = await this.prisma.lessonRecord.findUnique({
      where: { id: lessonId },
      include: { consents: true, summaryJob: true },
    });
    if (!lesson?.summaryJob) throw new NotFoundException('job not found');
    if (
      lesson.summaryJob.status !== JobStatus.FAILED &&
      lesson.summaryJob.status !== JobStatus.CANCELLED
    ) {
      throw new ConflictException('Tác vụ này không chạy lại được.');
    }
    // Operating the queue never overrides what the participants decided.
    if (!aiConsent(lesson.consents).complete) {
      throw new ConflictException('Người tham gia chưa đồng ý dùng AI.');
    }
    await queueSummary(this.prisma, lessonId, request.user.id);
    await this.audit(request.user, AdminAuditAction.SUMMARY_RETRIED, lessonId);
    return { lessonId };
  }

  @Post('jobs/:lessonId/cancel')
  @HttpCode(200)
  async cancel(
    @Req() request: AuthenticatedRequest,
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
  ) {
    const { count } = await this.prisma.summaryJob.updateMany({
      where: {
        lessonId,
        status: { in: [JobStatus.QUEUED, JobStatus.PROCESSING] },
      },
      data: {
        status: JobStatus.CANCELLED,
        errorCode: 'cancelled_by_admin',
        lockToken: null,
        lockedUntil: null,
        finishedAt: new Date(),
      },
    });
    if (!count) {
      throw new ConflictException('Tác vụ không còn chờ hay đang chạy.');
    }
    await this.audit(
      request.user,
      AdminAuditAction.SUMMARY_CANCELLED,
      lessonId,
    );
    return { lessonId };
  }

  @Patch('settings')
  async settings(
    @Req() request: AuthenticatedRequest,
    @Body() dto: AiSettingsDto,
  ) {
    // Only what was sent: an absent switch must not overwrite a stored one.
    const change = JSON.parse(JSON.stringify(dto)) as Parameters<
      typeof writeAiSettings
    >[1];
    const value = await writeAiSettings(this.prisma, change);
    await this.audit(
      request.user,
      AdminAuditAction.SETTINGS_UPDATED,
      null,
      change,
    );
    return value;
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
        resourceType: 'lesson_summary',
        resourceId,
        metadata,
      },
    });
  }
}
