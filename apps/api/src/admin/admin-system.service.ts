import { Injectable } from '@nestjs/common';
import {
  AdminAuditAction,
  NotificationType,
  SupportStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { createClient } from 'redis';
import { pageArgs, paged } from '../common/pagination';
import { freeDiskBytes } from '../lessons/private-storage';
import { NotificationsService } from '../notifications/notifications.service';
import { PLATFORM_FEE_KEY, platformFeeRate } from '../payments/payment-policy';
import { PrismaService } from '../prisma/prisma.service';
import { isCloudSttEnabled } from '../speech/cloud-stt';
import { AnnouncementDto, SystemEventQueryDto } from './dto/admin-system.dto';

type Health = 'ok' | 'down' | 'not_configured';

@Injectable()
export class AdminSystemService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Operational state and counts only: no content, no keys, no addresses. */
  async overview() {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [database, speech, redis] = await Promise.all([
      this.databaseHealth(),
      this.speechHealth(),
      this.redisHealth(),
    ]);
    const [
      transcription,
      summaries,
      recordingBytes,
      fileBytes,
      documentBytes,
      assignments,
      submissions,
      reports,
      studySets,
      familyRequests,
      disputes,
      errors,
      failedLogins,
    ] = await Promise.all([
      this.prisma.transcriptionJob.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.summaryJob.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.recording.aggregate({
        where: { audioDeletedAt: null },
        _sum: { sizeBytes: true },
      }),
      this.prisma.learningFile.aggregate({ _sum: { sizeBytes: true } }),
      this.prisma.tutorDocument.aggregate({
        where: { deletedAt: null },
        _sum: { fileSizeBytes: true },
      }),
      this.prisma.assignment.count(),
      this.prisma.submission.count({ where: { submittedAt: { not: null } } }),
      this.prisma.lessonReport.count(),
      this.prisma.studySet.count(),
      this.prisma.familySupportRequest.count({
        where: { status: SupportStatus.OPEN },
      }),
      this.prisma.programDispute.count({
        where: { status: SupportStatus.OPEN },
      }),
      this.prisma.systemEvent.count({
        where: { kind: 'ERROR', createdAt: { gte: since } },
      }),
      this.prisma.systemEvent.count({
        where: { kind: 'LOGIN_FAILED', createdAt: { gte: since } },
      }),
    ]);
    const byStatus = (rows: { status: string; _count: { _all: number } }[]) =>
      Object.fromEntries(rows.map((row) => [row.status, row._count._all]));

    return {
      services: {
        database,
        speech,
        redis,
        ai: (process.env.ANTHROPIC_API_KEY ? 'ok' : 'not_configured') as Health,
        email: (process.env.RESEND_API_KEY ? 'ok' : 'not_configured') as Health,
      },
      queues: {
        transcription: byStatus(transcription),
        summaries: byStatus(summaries),
      },
      storage: {
        recordingBytes: recordingBytes._sum.sizeBytes ?? 0,
        learningFileBytes: fileBytes._sum.sizeBytes ?? 0,
        identityDocumentBytes: documentBytes._sum.fileSizeBytes ?? 0,
        freeDiskBytes: await freeDiskBytes(),
      },
      learning: { assignments, submissions, reports, studySets },
      support: { familyRequests, programDisputes: disputes },
      last24Hours: { errors, failedLogins },
    };
  }

  async events(query: SystemEventQueryDto) {
    const page = pageArgs(query);
    const where = query.kind ? { kind: query.kind } : {};
    const [events, total] = await Promise.all([
      this.prisma.systemEvent.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: page.skip,
        take: page.take,
      }),
      this.prisma.systemEvent.count({ where }),
    ]);
    const users = await this.prisma.user.findMany({
      where: {
        id: { in: events.flatMap((event) => event.userId ?? []) },
      },
      select: { id: true, email: true },
    });
    const emails = new Map(users.map((user) => [user.id, user.email]));
    return paged(
      events.map((event) => ({
        id: event.id,
        kind: event.kind,
        method: event.method,
        path: event.path,
        status: event.status,
        account: (event.userId && emails.get(event.userId)) || null,
        message: event.message,
        createdAt: event.createdAt.toISOString(),
      })),
      total,
      page,
    );
  }

  async announce(actorId: string, dto: AnnouncementDto) {
    const recipients = await this.prisma.user.findMany({
      where: {
        deletedAt: null,
        status: UserStatus.ACTIVE,
        role:
          dto.audience === 'ALL'
            ? { in: [UserRole.STUDENT, UserRole.TUTOR] }
            : dto.audience,
      },
      select: { id: true },
    });
    await this.prisma.$transaction(async (tx) => {
      await this.notifications.createMany(
        tx,
        recipients.map(({ id }) => ({
          userId: id,
          type: NotificationType.SYSTEM_ANNOUNCEMENT,
          title: dto.title.trim(),
          body: dto.body.trim(),
          actionUrl: '/notifications',
        })),
      );
      await tx.adminAuditLog.create({
        data: {
          actorId,
          action: AdminAuditAction.ANNOUNCEMENT_SENT,
          resourceType: 'announcement',
          metadata: {
            audience: dto.audience,
            title: dto.title,
            recipients: recipients.length,
          },
        },
      });
    });
    return { recipients: recipients.length };
  }

  async platformFee() {
    const rate = await platformFeeRate(this.prisma);
    return { percent: rate.mul(100).toNumber() };
  }

  /** Applies to payments created afterwards; existing ones keep their split. */
  async setPlatformFee(actorId: string, percent: number) {
    await this.prisma.$transaction([
      this.prisma.systemSetting.upsert({
        where: { key: PLATFORM_FEE_KEY },
        create: { key: PLATFORM_FEE_KEY, value: { percent } },
        update: { value: { percent } },
      }),
      this.prisma.adminAuditLog.create({
        data: {
          actorId,
          action: AdminAuditAction.SETTINGS_UPDATED,
          resourceType: 'platform_fee',
          metadata: { percent },
        },
      }),
    ]);
    return { percent };
  }

  private async databaseHealth(): Promise<Health> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return 'ok';
    } catch {
      return 'down';
    }
  }

  private async speechHealth(): Promise<Health> {
    if (isCloudSttEnabled()) return 'ok';
    const url = process.env.STT_URL ?? 'http://127.0.0.1:8001';
    try {
      const response = await fetch(`${url}/health`, {
        signal: AbortSignal.timeout(2000),
      });
      return response.ok ? 'ok' : 'down';
    } catch {
      return 'down';
    }
  }

  private async redisHealth(): Promise<Health> {
    const url = process.env.REDIS_URL?.trim();
    if (!url) return 'not_configured';
    const client = createClient({
      url,
      socket: { connectTimeout: 1000, reconnectStrategy: () => false },
    });
    client.on('error', () => undefined);
    try {
      await client.connect();
      await client.ping();
      await client.quit();
      return 'ok';
    } catch {
      return 'down';
    }
  }
}
