import Anthropic from '@anthropic-ai/sdk';
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { JobStatus, NotificationType, RecordingStatus } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { mergeDraft, ReportContent, SourceLine, toContent } from './report';
import { estimateCost, summarise, SummaryError } from './summarizer';
import { scrubReport } from './scrub';
import { modelFor } from '../ai/ai-gateway.service';
import { aiConsent, readAiSettings } from './summary-queue';

export const SUMMARY_ATTEMPTS = 3;
const LEASE_MS = 15 * 60_000;
const DAY = 86_400_000;

/** The transcript of a lesson as numbered lines, corrections included. */
export async function sourceLines(
  prisma: PrismaService,
  lessonId: string,
): Promise<SourceLine[]> {
  const segments = await prisma.transcriptSegment.findMany({
    where: {
      recording: { lessonId, status: RecordingStatus.UPLOADED },
    },
    include: { recording: { select: { createdAt: true } } },
  });
  return segments
    .sort(
      (a, b) =>
        a.recording.createdAt.getTime() - b.recording.createdAt.getTime() ||
        a.startMs - b.startMs,
    )
    .map((item, index) => ({
      n: index + 1,
      segmentId: item.id,
      recordingId: item.recordingId,
      startMs: item.startMs,
      text: item.editedText ?? item.text,
    }));
}

/** One summary at a time, from a queue that survives restarts. */
@Injectable()
export class SummaryWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SummaryWorker.name);
  private readonly timers: NodeJS.Timeout[] = [];
  private client?: Anthropic;
  private busy = false;
  private abort?: AbortController;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    if (process.env.SUMMARY_WORKER === 'off') return;
    const report = (error: unknown) =>
      this.logger.warn(
        `Summary worker: ${error instanceof Error ? error.message : 'error'}`,
      );
    this.timers.push(
      setInterval(() => void this.tick().catch(report), 5_000),
      setInterval(() => void this.sweep().catch(report), 3_600_000),
    );
  }

  onModuleDestroy() {
    this.timers.forEach(clearInterval);
    this.abort?.abort();
  }

  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      // A job that kept dying must not sit in "processing" for ever.
      await this.prisma.summaryJob.updateMany({
        where: {
          status: JobStatus.PROCESSING,
          attempts: { gte: SUMMARY_ATTEMPTS },
          lockedUntil: { lt: new Date() },
        },
        data: {
          status: JobStatus.FAILED,
          errorCode: 'failed',
          lockToken: null,
          lockedUntil: null,
          finishedAt: new Date(),
        },
      });
      const claim = await this.claim();
      if (claim) await this.run(claim.id, claim.token);
    } finally {
      this.busy = false;
    }
  }

  private async claim() {
    const token = randomUUID();
    const now = new Date();
    const until = new Date(Date.now() + LEASE_MS);
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      UPDATE summary_jobs SET
        status = 'PROCESSING', attempts = attempts + 1,
        lock_token = ${token}, locked_until = ${until}
      WHERE id = (
        SELECT id FROM summary_jobs
        WHERE attempts < ${SUMMARY_ATTEMPTS} AND (
          (status = 'QUEUED' AND run_after <= ${now}) OR
          (status = 'PROCESSING' AND locked_until < ${now})
        )
        ORDER BY queued_at
        FOR UPDATE SKIP LOCKED
        LIMIT 1
      )
      RETURNING id`;
    return rows[0] ? { id: rows[0].id, token } : null;
  }

  private async run(jobId: string, token: string) {
    const mine = { id: jobId, lockToken: token };
    const job = await this.prisma.summaryJob.findUniqueOrThrow({
      where: { id: jobId },
      include: {
        lesson: {
          include: {
            consents: true,
            report: true,
            booking: { include: { tutorProfile: true } },
          },
        },
      },
    });
    const { lesson } = job;
    const tutorId = lesson.booking.tutorProfile.userId;
    const finish = (status: JobStatus, errorCode: string | null, extra = {}) =>
      this.prisma.summaryJob.updateMany({
        where: mine,
        data: {
          status,
          errorCode,
          lockToken: null,
          lockedUntil: null,
          finishedAt: new Date(),
          ...extra,
        },
      });

    try {
      const settings = await readAiSettings(this.prisma);
      if (!settings.enabled || !settings.features.lesson_summary) {
        throw new SummaryError('disabled', false);
      }
      if (!aiConsent(lesson.consents).complete) {
        throw new SummaryError('consent', false);
      }
      if (!process.env.ANTHROPIC_API_KEY?.trim()) {
        throw new SummaryError('not_configured', false);
      }
      const lines = await sourceLines(this.prisma, lesson.id);
      if (!lines.length) throw new SummaryError('no_transcript', false);

      const model = modelFor(settings);
      const hash = createHash('sha256')
        .update(model)
        .update(JSON.stringify(lines.map((line) => [line.n, line.text])))
        .digest('hex');
      // Already summarised exactly this: keep the result, spend nothing.
      if (hash === job.sourceHash && lesson.report?.aiDraft) {
        await finish(JobStatus.COMPLETED, null);
        return;
      }
      await this.assertAllowance(
        tutorId,
        lesson.id,
        estimateCost(model, lines),
        settings,
      );

      this.client ??= new Anthropic({ timeout: 120_000, maxRetries: 1 });
      this.abort = new AbortController();
      const raw = await summarise(
        this.client,
        model,
        lines,
        async (usage, used) => {
          await this.prisma.aiUsage.create({
            data: {
              lessonId: lesson.id,
              userId: tutorId,
              feature: 'lesson_summary',
              model: used,
              ...usage,
            },
          });
        },
        this.abort.signal,
        // Consent withdrawn between two pieces: send nothing further.
        async () => {
          if (!(await this.prisma.summaryJob.count({ where: mine }))) {
            throw new SummaryError('cancelled', false);
          }
        },
      );
      const { content, dropped } = toContent(raw, lines, randomUUID);
      if (!content.overview.length && !content.topics.length) {
        throw new SummaryError('ungrounded', true);
      }
      // Cancelled or withdrawn while the model was working: keep nothing.
      const still = await this.prisma.summaryJob.count({ where: mine });
      if (!still) return;

      const current = lesson.report?.draft as ReportContent | undefined;
      const draft = current ? mergeDraft(current, content) : content;
      const generated = {
        draft,
        aiDraft: { ...content, dropped },
        aiModel: model,
        generatedAt: new Date(),
      };
      await this.prisma.lessonReport.upsert({
        where: { lessonId: lesson.id },
        create: { lessonId: lesson.id, ...generated },
        update: generated,
      });
      await finish(JobStatus.COMPLETED, null, { sourceHash: hash });
      await this.prisma.notification.create({
        data: {
          userId: tutorId,
          type: NotificationType.LESSON_REPORT_DRAFT,
          title: 'Bản tổng hợp buổi học chờ bạn duyệt',
          body: 'Kiểm tra nội dung AI soạn trước khi công bố cho học viên.',
          actionUrl: `/bookings/${lesson.bookingId}/record`,
        },
      });
    } catch (error) {
      const failure =
        error instanceof SummaryError
          ? error
          : new SummaryError('failed', true);
      if (!(error instanceof SummaryError)) {
        this.logger.warn(
          `Summary failed: ${error instanceof Error ? error.message : 'error'}`,
        );
      }
      const again = failure.retryable && job.attempts < SUMMARY_ATTEMPTS;
      await this.prisma.summaryJob.updateMany({
        where: mine,
        data: {
          status: again ? JobStatus.QUEUED : JobStatus.FAILED,
          errorCode: failure.code,
          lockToken: null,
          lockedUntil: null,
          runAfter: new Date(Date.now() + 30_000 * 2 ** (job.attempts - 1)),
          finishedAt: again ? null : new Date(),
        },
      });
    }
  }

  /** The monthly budget and each tutor's daily number of lessons. */
  private async assertAllowance(
    tutorId: string,
    lessonId: string,
    estimate: number,
    settings: { monthlyBudgetUsd: number; dailyLessonsPerTutor: number },
  ) {
    const now = new Date();
    const month = new Date(now.getFullYear(), now.getMonth(), 1);
    const spent = await this.prisma.aiUsage.aggregate({
      where: { createdAt: { gte: month } },
      _sum: { costUsd: true },
    });
    if ((spent._sum.costUsd ?? 0) + estimate > settings.monthlyBudgetUsd) {
      throw new SummaryError('budget', false);
    }
    const today = await this.prisma.aiUsage.findMany({
      where: {
        userId: tutorId,
        createdAt: { gte: new Date(now.getTime() - DAY) },
        lessonId: { not: lessonId },
      },
      distinct: ['lessonId'],
      select: { lessonId: true },
    });
    if (today.length >= settings.dailyLessonsPerTutor) {
      throw new SummaryError('quota', false);
    }
  }

  /** Deletes transcripts that have outlived the retention period. */
  async sweep(now = Date.now()) {
    const { transcriptRetentionDays } = await readAiSettings(this.prisma);
    if (!transcriptRetentionDays) return 0;
    const expired = await this.prisma.recording.findMany({
      where: {
        uploadedAt: { lt: new Date(now - transcriptRetentionDays * DAY) },
        segments: { some: {} },
      },
      select: { id: true },
    });
    for (const { id } of expired) {
      await this.prisma.transcriptSegment.deleteMany({
        where: { recordingId: id },
      });
      await scrubReport(this.prisma, id);
    }
    return expired.length;
  }
}
