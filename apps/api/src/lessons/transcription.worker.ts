import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { JobStatus, NotificationType, RecordingStatus } from '@prisma/client';
import { randomUUID } from 'crypto';
import { createReadStream } from 'fs';
import { readFile } from 'fs/promises';
import { Readable } from 'stream';
import { onLessonReady } from '../intelligence/summary-queue';
import { PrismaService } from '../prisma/prisma.service';
import {
  CloudSttError,
  isCloudSttEnabled,
  transcribeWithCloudStt,
} from '../speech/cloud-stt';
import { audioPath, removeRecordingFiles } from './private-storage';
import { readSettings } from './recording-settings';

export const MAX_ATTEMPTS = 5;
const LEASE_MS = 60_000;
const HEARTBEAT_MS = 5_000;
const DAY = 86_400_000;
/** Trying again cannot help with these: the recording itself is the problem. */
const PERMANENT = new Set(['too_long', 'too_large', 'unreadable', 'no_speech']);

type SttEvent =
  | { type: 'meta' | 'done'; duration: number; model: string }
  | {
      type: 'segment';
      start: number;
      end: number;
      text: string;
      avg_logprob: number | null;
      no_speech_prob: number | null;
    }
  | { type: 'progress'; position: number }
  | { type: 'wait' }
  | { type: 'error'; code: string };

class JobError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/**
 * Takes queued recordings from PostgreSQL and streams them through the local
 * speech service. No language model is involved anywhere in this path.
 */
@Injectable()
export class TranscriptionWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TranscriptionWorker.name);
  private readonly running = new Map<string, AbortController>();
  private readonly timers: NodeJS.Timeout[] = [];
  private ticking = false;
  private stopping = false;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    if (process.env.TRANSCRIPTION_WORKER === 'off') return;
    const poll = Number(process.env.TRANSCRIPTION_POLL_MS) || 3_000;
    this.timers.push(
      setInterval(() => void this.tick().catch(this.report), poll),
      setInterval(() => void this.sweep().catch(this.report), 3_600_000),
    );
  }

  async onModuleDestroy() {
    this.stopping = true;
    this.timers.forEach(clearInterval);
    // Hand the leases back so another process can carry on straight away.
    for (const [jobId, controller] of this.running) {
      controller.abort();
      await this.prisma.transcriptionJob.updateMany({
        where: { id: jobId, status: JobStatus.PROCESSING },
        data: {
          status: JobStatus.QUEUED,
          lockToken: null,
          lockedUntil: null,
          attempts: { decrement: 1 },
        },
      });
    }
  }

  private readonly report = (error: unknown) =>
    this.logger.warn(
      `Transcription worker: ${error instanceof Error ? error.message : 'error'}`,
    );

  async tick() {
    if (this.ticking || this.stopping) return;
    this.ticking = true;
    try {
      const { concurrency } = await readSettings(this.prisma);
      while (this.running.size < concurrency) {
        const claim = await this.claim();
        if (!claim) return;
        const controller = new AbortController();
        this.running.set(claim.id, controller);
        void this.run(claim.id, claim.token, controller)
          .catch(this.report)
          .finally(() => this.running.delete(claim.id));
      }
    } finally {
      this.ticking = false;
    }
  }

  /** SKIP LOCKED keeps two processes from ever taking the same recording. */
  private async claim() {
    // A job whose process died on its last attempt would otherwise stay busy.
    await this.prisma.transcriptionJob.updateMany({
      where: {
        status: JobStatus.PROCESSING,
        lockedUntil: { lt: new Date() },
        attempts: { gte: MAX_ATTEMPTS },
      },
      data: {
        status: JobStatus.FAILED,
        errorCode: 'interrupted',
        lockToken: null,
        finishedAt: new Date(),
      },
    });
    const token = randomUUID();
    const until = new Date(Date.now() + LEASE_MS);
    const now = new Date();
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      UPDATE transcription_jobs SET
        status = 'PROCESSING', attempts = attempts + 1, lock_token = ${token},
        locked_until = ${until}, started_at = COALESCE(started_at, ${now})
      WHERE id = (
        SELECT id FROM transcription_jobs
        WHERE attempts < ${MAX_ATTEMPTS} AND (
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

  private async run(jobId: string, token: string, controller: AbortController) {
    const mine = { id: jobId, lockToken: token };
    const job = await this.prisma.transcriptionJob.findUnique({
      where: { id: jobId },
    });
    if (!job) return;
    const recordingId = job.recordingId;
    const started = Date.now();

    // Losing the lease means the job was cancelled, deleted or taken over.
    const heartbeat = setInterval(() => {
      void this.prisma.transcriptionJob
        .updateMany({
          where: mine,
          data: { lockedUntil: new Date(Date.now() + LEASE_MS) },
        })
        .then(({ count }) => {
          if (!count) controller.abort();
        })
        .catch(this.report);
    }, HEARTBEAT_MS);

    try {
      const { maxMinutes } = await readSettings(this.prisma);
      const done = await this.stream(
        recordingId,
        job.progressSeconds,
        maxMinutes * 60,
        controller.signal,
        async (event) => {
          if (event.type === 'meta') {
            await this.prisma.recording.update({
              where: { id: recordingId },
              data: { durationSeconds: Math.round(event.duration) },
            });
          } else if (event.type === 'segment') {
            const startMs = Math.round(event.start * 1000);
            const data = {
              endMs: Math.round(event.end * 1000),
              text: event.text,
              avgLogprob: event.avg_logprob,
              noSpeechProb: event.no_speech_prob,
            };
            // Keyed on the start time, so a resumed job never duplicates text.
            await this.prisma.transcriptSegment.upsert({
              where: { recordingId_startMs: { recordingId, startMs } },
              create: { recordingId, startMs, ...data },
              update: data,
            });
          } else if (event.type === 'progress') {
            await this.prisma.transcriptionJob.updateMany({
              where: mine,
              data: { progressSeconds: event.position },
            });
          }
        },
      );

      if (
        !(await this.prisma.transcriptSegment.count({ where: { recordingId } }))
      ) {
        throw new JobError('no_speech');
      }
      const { count } = await this.prisma.transcriptionJob.updateMany({
        where: mine,
        data: {
          status: JobStatus.COMPLETED,
          model: done.model,
          progressSeconds: done.duration,
          errorCode: null,
          lockToken: null,
          lockedUntil: null,
          finishedAt: new Date(),
          processingMs: { increment: Date.now() - started },
        },
      });
      if (count) {
        await this.prisma.recording.update({
          where: { id: recordingId },
          data: { durationSeconds: Math.round(done.duration) },
        });
        await this.notify(recordingId, true);
        const { lessonId } = await this.prisma.recording.findUniqueOrThrow({
          where: { id: recordingId },
          select: { lessonId: true },
        });
        await onLessonReady(this.prisma, lessonId);
      }
    } catch (error) {
      if (controller.signal.aborted) return; // cancelled on purpose
      const code = error instanceof JobError ? error.code : 'unavailable';
      if (!(error instanceof JobError)) this.report(error);
      await this.fail(jobId, token, recordingId, code, Date.now() - started);
    } finally {
      clearInterval(heartbeat);
    }
  }

  private async fail(
    jobId: string,
    token: string,
    recordingId: string,
    code: string,
    elapsed: number,
  ) {
    const job = await this.prisma.transcriptionJob.findUnique({
      where: { id: jobId },
    });
    if (!job || job.lockToken !== token) return;
    // A service that is down or busy says nothing about this recording.
    const waiting = code === 'unavailable' || code === 'busy';
    const final =
      PERMANENT.has(code) || (!waiting && job.attempts >= MAX_ATTEMPTS);
    const delay = waiting ? 60_000 : 30_000 * 2 ** (job.attempts - 1);
    await this.prisma.transcriptionJob.updateMany({
      where: { id: jobId, lockToken: token },
      data: {
        status: final ? JobStatus.FAILED : JobStatus.QUEUED,
        errorCode: code,
        lockToken: null,
        lockedUntil: null,
        runAfter: new Date(Date.now() + delay),
        finishedAt: final ? new Date() : null,
        processingMs: { increment: elapsed },
        ...(waiting ? { attempts: { decrement: 1 } } : {}),
      },
    });
    if (final) await this.notify(recordingId, false);
  }

  private async stream(
    recordingId: string,
    startAt: number,
    maxSeconds: number,
    signal: AbortSignal,
    handle: (event: SttEvent) => Promise<void>,
  ) {
    if (isCloudSttEnabled()) {
      return this.transcribeViaCloud(
        recordingId,
        startAt,
        maxSeconds,
        signal,
        handle,
      );
    }
    const base = process.env.STT_URL?.trim() || 'http://127.0.0.1:8001';
    const response = await fetch(
      `${base}/transcribe-file?start_at=${startAt}&max_seconds=${maxSeconds}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: Readable.toWeb(
          createReadStream(audioPath(recordingId)),
        ) as ReadableStream,
        duplex: 'half',
        signal,
      } as RequestInit,
    );
    if (!response.ok || !response.body) {
      const body = (await response.json().catch(() => null)) as {
        detail?: string;
      } | null;
      throw new JobError(body?.detail ?? 'unavailable');
    }

    const decoder = new TextDecoder();
    let buffered = '';
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      buffered += decoder.decode(chunk, { stream: true });
      const lines = buffered.split('\n');
      buffered = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line) as SttEvent;
        if (event.type === 'error') throw new JobError(event.code);
        await handle(event);
        if (event.type === 'done') return event;
      }
    }
    throw new JobError('interrupted');
  }

  private async transcribeViaCloud(
    recordingId: string,
    startAt: number,
    maxSeconds: number,
    signal: AbortSignal,
    handle: (event: SttEvent) => Promise<void>,
  ): Promise<{ type: 'done'; duration: number; model: string }> {
    const audio = await readFile(audioPath(recordingId));
    let result: Awaited<ReturnType<typeof transcribeWithCloudStt>>;
    try {
      result = await transcribeWithCloudStt(audio, signal);
    } catch (error) {
      if (error instanceof CloudSttError) {
        throw new JobError(error.code);
      }
      throw error;
    }

    if (maxSeconds > 0 && result.duration > maxSeconds) {
      throw new JobError('too_long');
    }

    await handle({
      type: 'meta',
      duration: result.duration,
      model: result.model,
    });
    for (const segment of result.segments) {
      if (segment.start < startAt) continue;
      await handle({
        type: 'segment',
        start: segment.start,
        end: segment.end,
        text: segment.text,
        avg_logprob: segment.avg_logprob,
        no_speech_prob: segment.no_speech_prob,
      });
    }
    await handle({ type: 'progress', position: result.duration });
    return { type: 'done', duration: result.duration, model: result.model };
  }

  private async notify(recordingId: string, ok: boolean) {
    const recording = await this.prisma.recording.findUnique({
      where: { id: recordingId },
      include: {
        lesson: {
          include: {
            booking: {
              include: { tutorProfile: { select: { userId: true } } },
            },
          },
        },
      },
    });
    if (!recording) return;
    const booking = recording.lesson.booking;
    const people = new Set([
      recording.createdById,
      booking.studentId,
      booking.tutorProfile.userId,
    ]);
    await this.prisma.notification.createMany({
      data: [...people].map((userId) => ({
        userId,
        type: ok
          ? NotificationType.TRANSCRIPT_READY
          : NotificationType.TRANSCRIPT_FAILED,
        title: ok ? 'Bản chép lời đã sẵn sàng' : 'Không chép lời được bản ghi',
        body: ok
          ? 'Nội dung buổi học đã được chuyển thành văn bản.'
          : 'Bạn mở trang buổi học để xem lý do và thử lại.',
        actionUrl: `/bookings/${booking.id}/session`,
      })),
    });
  }

  /** Deletes audio past its retention date and uploads nobody ever finished. */
  async sweep(now = Date.now()) {
    const { retentionDays } = await readSettings(this.prisma);
    const expired = await this.prisma.recording.findMany({
      where: {
        audioDeletedAt: null,
        OR: [
          {
            status: RecordingStatus.UPLOADED,
            uploadedAt: { lt: new Date(now - retentionDays * DAY) },
            job: {
              status: { notIn: [JobStatus.QUEUED, JobStatus.PROCESSING] },
            },
          },
          {
            status: RecordingStatus.UPLOADING,
            createdAt: { lt: new Date(now - 7 * DAY) },
          },
        ],
      },
      select: { id: true, status: true },
    });
    for (const recording of expired) {
      await removeRecordingFiles(recording.id);
      await this.prisma.recording.update({
        where: { id: recording.id },
        data: {
          audioDeletedAt: new Date(now),
          // The transcript of a finished recording is kept.
          ...(recording.status === RecordingStatus.UPLOADING
            ? { status: RecordingStatus.DELETED }
            : {}),
        },
      });
    }
    return expired.length;
  }
}
