import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { FileKind, Prisma, RecordingStatus } from '@prisma/client';
import { createHash } from 'crypto';
import { readFile } from 'fs/promises';
import { join } from 'path';
import { ReportContent, SECTIONS } from '../intelligence/report';
import { aiConsent } from '../intelligence/summary-queue';
import { storageRoot } from '../lessons/private-storage';
import { PrismaService } from '../prisma/prisma.service';
import { lockKey } from '../programs/program-policy';
import { embed, extractText } from './local-models';
import { Chunk, chunkLines, chunkText, Locator, rank } from './text-search';

/**
 * Whose material to look through. Callers build a LEARNER scope only for an
 * account that studies as that learner, and a TUTOR scope only for that tutor.
 */
export type Scope =
  | { kind: 'LEARNER'; userId: string; learnerId: string }
  | { kind: 'TUTOR'; userId: string; tutorProfileId: string }
  | { kind: 'ALL' };

export type Filter = { bookingIds?: string[]; fileIds?: string[] };

export type SourceKind = 'TRANSCRIPT' | 'JOURNAL' | 'NOTE' | 'DOCUMENT';

export type Source = {
  key: string;
  kind: SourceKind;
  title: string;
  date: Date;
  bookingId: string | null;
  linkId: string | null;
  /** Whether this text may be sent to the cloud model. */
  aiAllowed: boolean;
  hash: string;
  load: () => Promise<Chunk[] | null>;
};

export type Passage = {
  key: string;
  kind: SourceKind;
  title: string;
  text: string;
  bookingId: string | null;
  linkId: string | null;
  locator: Locator;
  score: number;
};

const INDEX_EVERY_MS = 5 * 60_000;

const sha = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

const day = (value: Date) =>
  value.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });

const SECTION_NAMES: Record<string, string> = {
  overview: 'Tóm tắt',
  topics: 'Chủ đề',
  keyKnowledge: 'Kiến thức trọng tâm',
  definitions: 'Định nghĩa, công thức, ví dụ',
  review: 'Cần ôn',
  exercises: 'Bài tập',
  unclear: 'Cần làm rõ',
  tutorComment: 'Nhận xét của gia sư',
  homework: 'Bài tập về nhà',
  nextPlan: 'Kế hoạch tiếp theo',
};

/** A published journal as text. Quotes are left out. */
function journalChunks(report: ReportContent): Chunk[] {
  const sections = [
    ...SECTIONS.map((name) => ({
      name,
      text: (report[name] ?? []).map((item) => item.text).join('. '),
    })),
    ...(['tutorComment', 'homework', 'nextPlan'] as const).map((name) => ({
      name,
      text: report[name] ?? '',
    })),
  ];
  return sections.flatMap(({ name, text }) =>
    text.trim()
      ? chunkText(`${SECTION_NAMES[name]}: ${text}`, {
          section: SECTION_NAMES[name],
        })
      : [],
  );
}

@Injectable()
export class KnowledgeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(KnowledgeService.name);
  private timer?: NodeJS.Timeout;
  private indexing?: Promise<void>;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    if (process.env.INDEX_WORKER === 'off') return;
    this.timer = setInterval(() => void this.indexAll(), INDEX_EVERY_MS);
    this.timer.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.indexing;
  }

  /** One pass at a time; asking again while it runs waits for that one. */
  indexAll() {
    this.indexing ??= this.sources({ kind: 'ALL' })
      .then((sources) => this.sync(sources))
      .catch((error: unknown) => {
        this.logger.warn(
          `Indexing failed: ${error instanceof Error ? error.message : 'error'}`,
        );
      })
      .finally(() => (this.indexing = undefined));
    return this.indexing;
  }

  /**
   * The sources this scope may read, asked of the live data every time, so a
   * withdrawn permission, a deleted file or a new edit takes effect at once.
   */
  async sources(scope: Scope, filter: Filter = {}): Promise<Source[]> {
    const own =
      scope.kind === 'LEARNER'
        ? { learnerId: scope.learnerId }
        : scope.kind === 'TUTOR'
          ? { tutorProfileId: scope.tutorProfileId }
          : {};
    const list: Source[] = [];

    const bookings = filter.fileIds
      ? []
      : await this.prisma.booking.findMany({
          where: {
            ...own,
            id: filter.bookingIds ? { in: filter.bookingIds } : undefined,
            deletedAt: null,
            lesson: { startedAt: { not: null } },
          },
          include: {
            subject: true,
            lesson: {
              include: {
                consents: true,
                report: true,
                notes: {
                  where: scope.kind === 'ALL' ? {} : { userId: scope.userId },
                },
                recordings: {
                  where: { status: RecordingStatus.UPLOADED },
                  include: { segments: { orderBy: { startMs: 'asc' } } },
                },
              },
            },
          },
          orderBy: { startsAt: 'desc' },
          take: scope.kind === 'ALL' ? undefined : 200,
        });

    for (const booking of bookings) {
      const lesson = booking.lesson!;
      const label = `${booking.subject?.name ?? 'Buổi học'} ngày ${day(booking.startsAt)}`;
      const base = {
        date: booking.startsAt,
        bookingId: booking.id,
        linkId: null,
      };
      const agreed = aiConsent(lesson.consents).complete;
      for (const recording of lesson.recordings) {
        const lines = recording.segments.map((segment) => ({
          startMs: segment.startMs,
          endMs: segment.endMs,
          text: segment.editedText ?? segment.text,
        }));
        if (!lines.length) continue;
        list.push({
          ...base,
          key: `transcript:${recording.id}`,
          kind: 'TRANSCRIPT',
          title: `Bản chép lời · ${label}`,
          aiAllowed: agreed,
          hash: sha(lines),
          load: () => Promise.resolve(chunkLines(lines, recording.id)),
        });
      }
      const published = lesson.report
        ?.published as unknown as ReportContent | null;
      if (published) {
        list.push({
          ...base,
          key: `journal:${lesson.id}`,
          kind: 'JOURNAL',
          title: `Nhật ký · ${label}`,
          aiAllowed: true,
          hash: sha(journalChunks(published)),
          load: () => Promise.resolve(journalChunks(published)),
        });
      }
      for (const note of lesson.notes) {
        if (!note.content.trim()) continue;
        list.push({
          ...base,
          key: `note:${lesson.id}:${note.userId}`,
          kind: 'NOTE',
          title: `Ghi chú của bạn · ${label}`,
          aiAllowed: true,
          hash: sha(note.content),
          load: () => Promise.resolve(chunkText(note.content)),
        });
      }
    }

    if (!filter.bookingIds) {
      list.push(...(await this.documents(scope, filter)));
    }
    return list;
  }

  private async documents(scope: Scope, filter: Filter): Promise<Source[]> {
    // Learners read study material; plans stay with the tutor. Test papers and
    // submissions are never indexed.
    const kinds =
      scope.kind === 'LEARNER'
        ? [FileKind.MATERIAL]
        : [FileKind.MATERIAL, FileKind.LESSON_PLAN];
    const enrollment: Prisma.ProgramEnrollmentWhereInput =
      scope.kind === 'LEARNER'
        ? { learnerId: scope.learnerId }
        : scope.kind === 'TUTOR'
          ? { program: { tutorProfileId: scope.tutorProfileId } }
          : {};
    const links = await this.prisma.learningFileLink.findMany({
      where: {
        kind: { in: kinds },
        assignmentId: null,
        enrollment,
        fileId: filter.fileIds ? { in: filter.fileIds } : undefined,
      },
      include: { file: true },
      orderBy: { createdAt: 'desc' },
    });
    const byFile = new Map(links.map((link) => [link.fileId, link]));
    return [...byFile.values()].map(({ id, file, createdAt }) => ({
      key: `file:${file.id}`,
      kind: 'DOCUMENT' as const,
      title: file.name,
      date: createdAt,
      bookingId: null,
      linkId: id,
      aiAllowed: true,
      hash: file.sha256,
      load: async () => {
        const data = await readFile(
          join(storageRoot(), 'files', file.ownerId, file.sha256),
        ).catch(() => null);
        if (!data) return null;
        const pages = await extractText(data);
        return pages
          ? pages.flatMap((page, i) => chunkText(page, { page: i + 1 }))
          : null;
      },
    }));
  }

  /** Brings the index of these sources up to date; unchanged ones cost nothing. */
  async sync(sources: Source[]) {
    const known = await this.prisma.knowledgeChunk.findMany({
      where: { sourceKey: { in: sources.map((item) => item.key) } },
      select: { sourceKey: true, sourceHash: true, embedModel: true },
      distinct: ['sourceKey'],
    });
    const byKey = new Map(known.map((item) => [item.sourceKey, item]));

    for (const source of sources) {
      const current = byKey.get(source.key);
      if (current?.sourceHash === source.hash && current.embedModel !== null) {
        continue;
      }
      const loaded = await source.load();
      if (!loaded) continue; // the document service is away: try again later
      // A source without readable text keeps one empty row, so that it is not
      // read again on every search.
      const chunks = loaded.length ? loaded : [{ text: '', locator: {} }];
      const embedded = await embed(
        chunks.map((chunk) => chunk.text || source.title),
        'passage',
      );
      await this.prisma.$transaction(async (tx) => {
        await lockKey(tx, `index:${source.key}`);
        await tx.knowledgeChunk.deleteMany({
          where: { sourceKey: source.key },
        });
        await tx.knowledgeChunk.createMany({
          data: chunks.map((chunk, position) => ({
            sourceKey: source.key,
            position,
            text: chunk.text,
            locator: chunk.locator,
            sourceHash: source.hash,
            embedding: embedded?.vectors[position] ?? [],
            embedModel: embedded?.model ?? null,
          })),
        });
      });
    }
  }

  /** Every indexed passage of these sources, in reading order. */
  async passages(
    sources: Source[],
  ): Promise<Array<Passage & { embedding: number[] }>> {
    await this.sync(sources);
    const byKey = new Map(sources.map((item) => [item.key, item]));
    const rows = await this.prisma.knowledgeChunk.findMany({
      where: { sourceKey: { in: [...byKey.keys()] }, text: { not: '' } },
      orderBy: [{ sourceKey: 'asc' }, { position: 'asc' }],
    });
    return rows
      .filter((row) => byKey.get(row.sourceKey)!.hash === row.sourceHash)
      .map((row) => {
        const source = byKey.get(row.sourceKey)!;
        return {
          key: row.sourceKey,
          kind: source.kind,
          title: source.title,
          text: row.text,
          bookingId: source.bookingId,
          linkId: source.linkId,
          locator: row.locator as Locator,
          score: 0,
          embedding: row.embedding,
        };
      });
  }

  /**
   * The passages that answer a question. With `forAi` the result only holds
   * text that may be sent to the cloud model.
   */
  async search(
    scope: Scope,
    query: string,
    options: { limit?: number; forAi?: boolean } & Filter = {},
  ) {
    const all = await this.sources(scope, options);
    const usable = options.forAi ? all.filter((item) => item.aiAllowed) : all;
    const passages = await this.passages(usable);
    const vector = passages.length ? await embed([query], 'query') : null;
    const found = rank(
      query,
      vector?.vectors[0] ?? null,
      passages,
      options.limit ?? 6,
    );
    return {
      passages: found.map((item): Passage => {
        const source = passages[item.index];
        return {
          key: source.key,
          kind: source.kind,
          title: source.title,
          text: source.text,
          bookingId: source.bookingId,
          linkId: source.linkId,
          locator: source.locator,
          score: item.score,
        };
      }),
      /** True when only keywords could be used. */
      degraded: passages.length > 0 && !vector,
      /** Transcripts left out because not everyone agreed to AI. */
      withheld: all.length - usable.length,
    };
  }
}

/** Where in its source a passage is, in words. */
export function whereIn(locator: Locator) {
  if (locator.startMs !== undefined) {
    const seconds = Math.floor(locator.startMs / 1000);
    return `phút ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }
  if (locator.page !== undefined) return `trang ${locator.page}`;
  return locator.section ?? '';
}
