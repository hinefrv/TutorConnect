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
  JobStatus,
  Prisma,
  RecordingStatus,
  UserRole,
} from '@prisma/client';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { Request } from 'express';
import { cpus, freemem, loadavg, totalmem } from 'os';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { cloudSttModel, isCloudSttEnabled } from '../speech/cloud-stt';
import { consentState } from './lessons.service';
import { freeDiskBytes } from './private-storage';
import {
  readSettings,
  SETTING_LIMITS,
  writeSettings,
} from './recording-settings';
import { RecordingsService } from './recordings.service';

type AuthenticatedRequest = Request & { user: AuthenticatedUser };

const limit = (key: keyof typeof SETTING_LIMITS) => SETTING_LIMITS[key];

class SettingsDto {
  @IsOptional()
  @IsInt()
  @Min(limit('maxMinutes')[0])
  @Max(limit('maxMinutes')[1])
  maxMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(limit('maxUploadMb')[0])
  @Max(limit('maxUploadMb')[1])
  maxUploadMb?: number;

  @IsOptional()
  @IsInt()
  @Min(limit('concurrency')[0])
  @Max(limit('concurrency')[1])
  concurrency?: number;

  @IsOptional()
  @IsInt()
  @Min(limit('retentionDays')[0])
  @Max(limit('retentionDays')[1])
  retentionDays?: number;

  @IsOptional()
  @IsInt()
  @Min(limit('earlyStartMinutes')[0])
  @Max(limit('earlyStartMinutes')[1])
  earlyStartMinutes?: number;
}

/**
 * Operations only. No route here returns audio, transcript text or markers:
 * running the platform is not a licence to listen to lessons.
 */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
@Controller('admin')
export class AdminRecordingsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly recordings: RecordingsService,
  ) {}

  @Get('recordings')
  async list(@Req() request: AuthenticatedRequest) {
    const items = await this.prisma.recording.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        job: true,
        lesson: {
          include: {
            booking: {
              include: {
                student: { select: { fullName: true } },
                tutorProfile: {
                  select: { user: { select: { fullName: true } } },
                },
              },
            },
          },
        },
      },
    });
    await this.audit(request.user, AdminAuditAction.RECORDINGS_VIEWED, null, {
      count: items.length,
    });
    return items.map((item) => ({
      id: item.id,
      bookingId: item.lesson.bookingId,
      tutorName: item.lesson.booking.tutorProfile.user.fullName,
      studentName: item.lesson.booking.student.fullName,
      source: item.source,
      status: item.status,
      createdAt: item.createdAt.toISOString(),
      sizeBytes: item.sizeBytes,
      durationSeconds: item.durationSeconds,
      audioDeleted: !!item.audioDeletedAt,
      job: item.job
        ? {
            status: item.job.status,
            attempts: item.job.attempts,
            errorCode: item.job.errorCode,
            progressSeconds: item.job.progressSeconds,
            processingSeconds: Math.round(item.job.processingMs / 1000),
            model: item.job.model,
          }
        : null,
    }));
  }

  @Get('recordings-status')
  async status() {
    const [groups, oldest, storage, processing, asr, freeDisk, settings] =
      await Promise.all([
        this.prisma.transcriptionJob.groupBy({
          by: ['status'],
          _count: true,
        }),
        this.prisma.transcriptionJob.findFirst({
          where: { status: JobStatus.QUEUED },
          orderBy: { queuedAt: 'asc' },
          select: { queuedAt: true },
        }),
        this.prisma.recording.aggregate({
          where: { audioDeletedAt: null, status: RecordingStatus.UPLOADED },
          _sum: { sizeBytes: true, durationSeconds: true },
          _count: true,
        }),
        this.prisma.transcriptionJob.aggregate({
          _sum: { processingMs: true },
        }),
        this.asrHealth(),
        freeDiskBytes(),
        readSettings(this.prisma),
      ]);
    const count = (status: JobStatus) =>
      groups.find((item) => item.status === status)?._count ?? 0;

    return {
      queue: {
        queued: count(JobStatus.QUEUED),
        processing: count(JobStatus.PROCESSING),
        completed: count(JobStatus.COMPLETED),
        failed: count(JobStatus.FAILED),
        cancelled: count(JobStatus.CANCELLED),
        oldestQueuedAt: oldest?.queuedAt.toISOString() ?? null,
      },
      storage: {
        recordings: storage._count,
        bytes: storage._sum.sizeBytes ?? 0,
        audioSeconds: storage._sum.durationSeconds ?? 0,
        freeDiskBytes: freeDisk,
      },
      processingSeconds: Math.round((processing._sum.processingMs ?? 0) / 1000),
      asr,
      system: {
        totalMemoryBytes: totalmem(),
        freeMemoryBytes: freemem(),
        cpuCount: cpus().length,
        // Windows has no load average; it reads as zero there.
        load: loadavg()[0],
        apiMemoryBytes: process.memoryUsage().rss,
      },
      settings,
    };
  }

  @Post('recordings/:id/retry')
  @HttpCode(200)
  async retry(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const recording = await this.prisma.recording.findUnique({
      where: { id },
      include: { lesson: { include: { consents: true } } },
    });
    if (!recording) throw new NotFoundException('recording not found');
    if (recording.audioDeletedAt) {
      throw new ConflictException('Âm thanh đã bị xoá.');
    }
    // An administrator cannot process audio the participants have withdrawn.
    if (!consentState(recording.lesson.consents).complete) {
      throw new ConflictException('Người tham gia đã rút đồng ý ghi âm.');
    }
    await this.recordings.requeue(id);
    await this.audit(request.user, AdminAuditAction.TRANSCRIPTION_RETRIED, id);
    return { id };
  }

  @Post('recordings/:id/cancel')
  @HttpCode(200)
  async cancel(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const { count } = await this.prisma.transcriptionJob.updateMany({
      where: {
        recordingId: id,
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
      AdminAuditAction.TRANSCRIPTION_CANCELLED,
      id,
    );
    return { id };
  }

  @Patch('recording-settings')
  async settings(
    @Req() request: AuthenticatedRequest,
    @Body() dto: SettingsDto,
  ) {
    const value = await writeSettings(this.prisma, { ...dto });
    await this.audit(request.user, AdminAuditAction.SETTINGS_UPDATED, null, {
      ...dto,
    });
    return value;
  }

  private async asrHealth() {
    if (isCloudSttEnabled()) {
      return {
        ok: true,
        status: 'ok',
        provider: 'cloud',
        model: cloudSttModel(),
      };
    }
    const base = process.env.STT_URL?.trim() || 'http://127.0.0.1:8001';
    try {
      const response = await fetch(`${base}/health`, {
        signal: AbortSignal.timeout(3_000),
      });
      const body = (await response.json()) as Record<string, unknown>;
      return { ok: response.ok, ...body };
    } catch {
      return { ok: false };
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
        resourceType: 'recording',
        resourceId,
        metadata,
      },
    });
  }
}
