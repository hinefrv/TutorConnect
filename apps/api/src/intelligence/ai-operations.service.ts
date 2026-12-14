import { Injectable } from '@nestjs/common';
import { RecordingStatus } from '@prisma/client';
import { serviceHealth } from '../knowledge/local-models';
import { KnowledgeService } from '../knowledge/knowledge.service';
import { PrismaService } from '../prisma/prisma.service';

type UsageRow = {
  feature: string;
  status: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
  latencyMs: number | null;
  errorCode: string | null;
  createdAt: Date;
};

/** Requests, tokens, money, failures and speed of each AI feature. */
export function byFeature(rows: UsageRow[]) {
  const groups = new Map<string, UsageRow[]>();
  for (const row of rows) {
    groups.set(row.feature, [...(groups.get(row.feature) ?? []), row]);
  }
  return [...groups].map(([feature, list]) => {
    const times = list
      .flatMap((row) => (row.latencyMs === null ? [] : [row.latencyMs]))
      .sort((a, b) => a - b);
    const sum = (read: (row: UsageRow) => number) =>
      list.reduce((total, row) => total + read(row), 0);
    return {
      feature,
      requests: list.length,
      errors: list.filter((row) => row.status === 'ERROR').length,
      timeouts: list.filter((row) => row.status === 'TIMEOUT').length,
      inputTokens: sum(
        (row) => row.inputTokens + row.cacheReadTokens + row.cacheWriteTokens,
      ),
      outputTokens: sum((row) => row.outputTokens),
      costUsd: sum((row) => row.costUsd),
      avgLatencyMs: times.length
        ? Math.round(times.reduce((a, b) => a + b, 0) / times.length)
        : null,
      p95LatencyMs: times.length
        ? times[Math.ceil(times.length * 0.95) - 1]
        : null,
    };
  });
}

/** Operational figures only: no text of any lesson, document or question. */
@Injectable()
export class AiOperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly knowledge: KnowledgeService,
  ) {}

  async overview(usage: UsageRow[]) {
    const [transcription, chunks, sets, files, audio, health] =
      await Promise.all([
        this.prisma.transcriptionJob.groupBy({
          by: ['status'],
          _count: true,
        }),
        this.prisma.knowledgeChunk.findMany({
          select: { sourceKey: true, embedModel: true, createdAt: true },
        }),
        this.prisma.studySet.groupBy({ by: ['kind'], _count: true }),
        this.prisma.learningFile.aggregate({
          _sum: { sizeBytes: true },
          _count: true,
        }),
        this.prisma.recording.aggregate({
          where: {
            status: RecordingStatus.UPLOADED,
            audioDeletedAt: null,
          },
          _sum: { sizeBytes: true },
          _count: true,
        }),
        serviceHealth(),
      ]);

    const sources = new Map<string, Set<string>>();
    for (const chunk of chunks) {
      const type = chunk.sourceKey.split(':')[0];
      sources.set(type, (sources.get(type) ?? new Set()).add(chunk.sourceKey));
    }

    return {
      features: byFeature(usage),
      failures: usage
        .filter((row) => row.errorCode)
        .slice(0, 20)
        .map((row) => ({
          feature: row.feature,
          errorCode: row.errorCode,
          at: row.createdAt.toISOString(),
        })),
      transcription: Object.fromEntries(
        transcription.map((item) => [item.status, item._count]),
      ),
      index: {
        chunks: chunks.length,
        notEmbedded: chunks.filter((chunk) => !chunk.embedModel).length,
        sources: Object.fromEntries(
          [...sources].map(([type, keys]) => [type, keys.size]),
        ),
        embedModel:
          chunks.find((chunk) => chunk.embedModel)?.embedModel ?? null,
        lastIndexedAt:
          chunks
            .map((chunk) => chunk.createdAt)
            .sort((a, b) => b.getTime() - a.getTime())[0]
            ?.toISOString() ?? null,
      },
      studySets: Object.fromEntries(
        sets.map((item) => [item.kind, item._count]),
      ),
      storage: {
        documents: files._count,
        documentBytes: files._sum.sizeBytes ?? 0,
        recordings: audio._count,
        recordingBytes: audio._sum.sizeBytes ?? 0,
      },
      speechService: health,
    };
  }

  /** Throws the index away and builds it again from the sources. */
  async rebuild() {
    await this.prisma.knowledgeChunk.deleteMany();
    // Indexing takes as long as it takes; the page shows how far it is.
    void this.knowledge.indexAll();
  }
}
