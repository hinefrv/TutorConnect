import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import {
  JobStatus,
  Prisma,
  RecordingSource,
  RecordingStatus,
} from '@prisma/client';
import { stat } from 'fs/promises';
import { Readable } from 'stream';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { scrubReport } from '../intelligence/scrub';
import { PrismaService } from '../prisma/prisma.service';
import { isSupportedAudio } from '../speech/audio-format';
import {
  LessonsService,
  liveActivity,
  recordingBlockedReason,
} from './lessons.service';
import {
  assemble,
  audioPath,
  freeDiskBytes,
  PartTooLarge,
  readHead,
  receivePart,
  removeRecordingFiles,
} from './private-storage';
import { readSettings } from './recording-settings';

export const MAX_PART_BYTES = 8 * 1024 * 1024;
export const MAX_PARTS = 5000;
const MB = 1024 * 1024;
/** Keep this much disk free for the database and everything else. */
const DISK_RESERVE = 1024 * MB;

@Injectable()
export class RecordingsService {
  private readonly joining = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly lessons: LessonsService,
  ) {}

  async create(
    user: AuthenticatedUser,
    bookingId: string,
    input: { source: RecordingSource; mimeType: string; fileName?: string },
  ) {
    const { booking } = await this.lessons.participant(user, bookingId);
    const blocked = recordingBlockedReason(booking);
    if (blocked) throw new ForbiddenException(blocked);
    if (input.source === RecordingSource.LIVE && booking.lesson!.endedAt) {
      throw new ConflictException('Buổi học đã kết thúc.');
    }
    const settings = await readSettings(this.prisma);
    if ((await freeDiskBytes()) < settings.maxUploadMb * MB + DISK_RESERVE) {
      throw new HttpException(
        'Máy chủ sắp hết dung lượng lưu trữ. Vui lòng báo quản trị viên.',
        507,
      );
    }
    const recording = await this.prisma.recording.create({
      data: {
        lessonId: booking.lesson!.id,
        createdById: user.id,
        source: input.source,
        mimeType: input.mimeType,
        fileName: input.fileName,
      },
    });
    if (input.source === RecordingSource.LIVE) {
      liveActivity.set(recording.id, Date.now());
    }
    return { id: recording.id, maxPartBytes: MAX_PART_BYTES };
  }

  /** What the server already holds, so an interrupted upload can resume. */
  async parts(user: AuthenticatedUser, id: string) {
    const { recording } = await this.load(user, id);
    const parts = await this.prisma.recordingPart.findMany({
      where: { recordingId: id },
      orderBy: { index: 'asc' },
      select: { index: true, sizeBytes: true },
    });
    return { status: recording.status, parts };
  }

  async addPart(
    user: AuthenticatedUser,
    id: string,
    index: number,
    body: Readable,
  ) {
    if (index < 0 || index >= MAX_PARTS) {
      throw new BadRequestException('part index out of range');
    }
    await this.assertMayUpload(user, id);
    if (liveActivity.has(id)) liveActivity.set(id, Date.now());
    const settings = await readSettings(this.prisma);

    let part: Awaited<ReturnType<typeof receivePart>>;
    try {
      part = await receivePart(id, body, MAX_PART_BYTES);
    } catch (error) {
      if (error instanceof PartTooLarge) {
        throw new PayloadTooLargeException('Một phần tải lên quá lớn.');
      }
      throw new BadRequestException('Phần tải lên bị gián đoạn.');
    }

    try {
      if (!part.size) throw new BadRequestException('empty part');
      const existing = await this.prisma.recordingPart.findUnique({
        where: { recordingId_index: { recordingId: id, index } },
      });
      if (existing) {
        // A retry of a part that did arrive is success, not an error.
        if (existing.sha256 !== part.sha256) {
          throw new ConflictException('part already stored with other content');
        }
        await part.discard();
        return { index, duplicate: true };
      }
      const total = await this.prisma.recordingPart.aggregate({
        where: { recordingId: id },
        _sum: { sizeBytes: true },
      });
      if ((total._sum.sizeBytes ?? 0) + part.size > settings.maxUploadMb * MB) {
        throw new PayloadTooLargeException(
          `Bản ghi vượt quá ${settings.maxUploadMb} MB.`,
        );
      }
      await part.keep(index);
      await this.prisma.recordingPart.upsert({
        where: { recordingId_index: { recordingId: id, index } },
        create: {
          recordingId: id,
          index,
          sizeBytes: part.size,
          sha256: part.sha256,
        },
        update: {},
      });
      return { index, duplicate: false };
    } catch (error) {
      await part.discard();
      throw error;
    }
  }

  /** Accepts the whole recording and queues it. Calling it again is harmless. */
  async complete(
    user: AuthenticatedUser,
    id: string,
    input: { partCount: number; markers?: number[] },
  ) {
    const { recording } = await this.load(user, id);
    if (recording.createdById !== user.id) {
      throw new ForbiddenException('only the uploader can finish a recording');
    }
    if (recording.status === RecordingStatus.UPLOADED) return { id };
    await this.assertMayUpload(user, id);
    if (this.joining.has(id)) {
      throw new ConflictException('Bản ghi đang được ghép, chờ một chút.');
    }
    this.joining.add(id);
    try {
      const parts = await this.prisma.recordingPart.findMany({
        where: { recordingId: id },
        orderBy: { index: 'asc' },
      });
      const missing = Array.from(
        { length: input.partCount },
        (_, i) => i,
      ).filter((i) => parts[i]?.index !== i);
      if (missing.length || parts.length !== input.partCount) {
        throw new ConflictException({
          message: 'Còn thiếu một số phần của bản ghi.',
          missing: missing.slice(0, 100),
        });
      }
      const expected = parts.reduce((sum, part) => sum + part.sizeBytes, 0);
      // A crash after joining but before the database update leaves the file.
      const joined = await stat(audioPath(id)).catch(() => null);
      const size =
        joined?.size === expected
          ? joined.size
          : await assemble(id, parts.length);

      if (!isSupportedAudio(await readHead(id))) {
        await this.erase(id);
        throw new UnsupportedMediaTypeException(
          'Tệp này không phải định dạng âm thanh được hỗ trợ.',
        );
      }

      const markers = [...new Set(input.markers ?? [])].sort((a, b) => a - b);
      await this.prisma.$transaction([
        this.prisma.recording.update({
          where: { id },
          data: {
            status: RecordingStatus.UPLOADED,
            sizeBytes: size,
            markers,
            uploadedAt: new Date(),
          },
        }),
        this.prisma.transcriptionJob.upsert({
          where: { recordingId: id },
          create: { recordingId: id },
          update: {},
        }),
      ]);
      liveActivity.delete(id);
      return { id };
    } finally {
      this.joining.delete(id);
    }
  }

  async transcript(user: AuthenticatedUser, id: string) {
    const { recording } = await this.loadToRead(user, id);
    const [job, segments] = await Promise.all([
      this.prisma.transcriptionJob.findUnique({ where: { recordingId: id } }),
      this.prisma.transcriptSegment.findMany({
        where: { recordingId: id },
        orderBy: { startMs: 'asc' },
      }),
    ]);
    return {
      recordingId: id,
      markers: recording.markers as number[],
      status: job?.status ?? null,
      model: job?.model ?? null,
      segments: segments.map((item) => ({
        startMs: item.startMs,
        endMs: item.endMs,
        text: item.text,
        // Whisper's own certainty; the other model family reports none.
        lowConfidence: item.avgLogprob !== null && item.avgLogprob < -0.8,
      })),
    };
  }

  async audioFile(user: AuthenticatedUser, id: string) {
    const { recording } = await this.loadToRead(user, id);
    if (
      recording.status !== RecordingStatus.UPLOADED ||
      recording.audioDeletedAt
    ) {
      throw new NotFoundException('Âm thanh đã bị xoá hoặc chưa tải xong.');
    }
    return { path: audioPath(id), mimeType: recording.mimeType };
  }

  async retry(user: AuthenticatedUser, id: string) {
    const { recording, booking } = await this.load(user, id);
    const blocked = recordingBlockedReason(booking);
    if (blocked) throw new ForbiddenException(blocked);
    if (recording.audioDeletedAt) {
      throw new ConflictException('Âm thanh đã bị xoá.');
    }
    await this.requeue(id);
    return { id };
  }

  async requeue(recordingId: string) {
    const result = await this.prisma.transcriptionJob.updateMany({
      where: {
        recordingId,
        status: { in: [JobStatus.FAILED, JobStatus.CANCELLED] },
      },
      data: {
        status: JobStatus.QUEUED,
        attempts: 0,
        errorCode: null,
        runAfter: new Date(),
        queuedAt: new Date(),
        finishedAt: null,
      },
    });
    if (!result.count) {
      throw new ConflictException(
        'Tác vụ này không ở trạng thái chạy lại được.',
      );
    }
  }

  async remove(user: AuthenticatedUser, id: string) {
    await this.load(user, id);
    await this.erase(id);
    return { id };
  }

  /** Removes audio and transcript; the row stays as a record that it existed. */
  private async erase(id: string) {
    const gone: Prisma.RecordingUpdateInput = {
      status: RecordingStatus.DELETED,
      audioDeletedAt: new Date(),
      markers: [],
      fileName: null,
    };
    await this.prisma.$transaction([
      this.prisma.transcriptionJob.deleteMany({ where: { recordingId: id } }),
      this.prisma.transcriptSegment.deleteMany({ where: { recordingId: id } }),
      this.prisma.recordingPart.deleteMany({ where: { recordingId: id } }),
      this.prisma.recording.update({ where: { id }, data: gone }),
    ]);
    await scrubReport(this.prisma, id);
    await removeRecordingFiles(id);
    liveActivity.delete(id);
  }

  /** Listening and reading: the lesson's people, or a permitted follower. */
  private async loadToRead(user: AuthenticatedUser, id: string) {
    const recording = await this.find(id);
    const { booking, viewer } = await this.lessons.access(
      user,
      recording.lesson.bookingId,
    );
    if (!(await this.lessons.readsRecords(user, booking, viewer))) {
      throw new ForbiddenException('recordings are not shared with you');
    }
    if (viewer === 'FOLLOWER') {
      await this.lessons.logFollowerRead(user, booking.learner!.id);
    }
    return { recording, booking };
  }

  private async find(id: string) {
    const recording = await this.prisma.recording.findFirst({
      where: { id, status: { not: RecordingStatus.DELETED } },
      include: { lesson: { select: { bookingId: true } } },
    });
    if (!recording) throw new NotFoundException('recording not found');
    return recording;
  }

  /** Changing a recording is only for the people who were in its lesson. */
  private async load(user: AuthenticatedUser, id: string) {
    const recording = await this.find(id);
    const { booking } = await this.lessons.participant(
      user,
      recording.lesson.bookingId,
    );
    return { recording, booking };
  }

  private async assertMayUpload(user: AuthenticatedUser, id: string) {
    const { recording, booking } = await this.load(user, id);
    if (recording.createdById !== user.id) {
      throw new ForbiddenException('only the uploader can add to a recording');
    }
    if (recording.status !== RecordingStatus.UPLOADING) {
      throw new ConflictException('Bản ghi đã được tiếp nhận.');
    }
    const blocked = recordingBlockedReason(booking);
    if (blocked) {
      throw new HttpException(blocked, HttpStatus.FORBIDDEN);
    }
  }
}
