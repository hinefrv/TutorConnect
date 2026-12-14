import { JobStatus, RecordingStatus } from '@prisma/client';
import { consentState } from '../lessons/lessons.service';
import { PrismaService } from '../prisma/prisma.service';
import { emptyContent } from './report';

export const AI_FEATURES = [
  'lesson_summary',
  'chat',
  'study_chat',
  'quiz',
  'flashcards',
  'mindmap',
  'plan_explain',
] as const;
export type AiFeature = (typeof AI_FEATURES)[number];

/** Empty means the model of the server's configuration. */
export const AI_MODELS = [
  '',
  'claude-haiku-4-5-20251001',
  'claude-sonnet-4-6',
  'claude-haiku-5-5',
  'claude-sonnet-5-5',
  'claude-opus-5-5',
] as const;

export type AiSettings = {
  enabled: boolean;
  model: (typeof AI_MODELS)[number];
  features: Record<AiFeature, boolean>;
  /** Requests per account in 24 hours, by feature. */
  dailyLimits: Record<AiFeature, number>;
  /** Advisory chat requests of all visitors together, per 24 hours. */
  guestDailyLimit: number;
  autoSummarize: boolean;
  monthlyBudgetUsd: number;
  dailyLessonsPerTutor: number;
  /** 0 keeps transcripts until someone deletes them. */
  transcriptRetentionDays: number;
};

export const DEFAULT_AI_SETTINGS: AiSettings = {
  enabled: true,
  autoSummarize: true,
  monthlyBudgetUsd: 5,
  dailyLessonsPerTutor: 10,
  transcriptRetentionDays: 365,
  model: '',
  features: Object.fromEntries(
    AI_FEATURES.map((feature) => [feature, true]),
  ) as Record<AiFeature, boolean>,
  dailyLimits: {
    lesson_summary: 1000,
    chat: 100,
    study_chat: 50,
    quiz: 10,
    flashcards: 10,
    mindmap: 10,
    plan_explain: 5,
  },
  guestDailyLimit: 500,
};

const KEY = 'ai';

export async function readAiSettings(
  prisma: PrismaService,
): Promise<AiSettings> {
  const row = await prisma.systemSetting.findUnique({ where: { key: KEY } });
  return merge(
    DEFAULT_AI_SETTINGS,
    (row?.value as Partial<AiSettings> | undefined) ?? {},
  );
}

const merge = (base: AiSettings, change: Partial<AiSettings>): AiSettings => ({
  ...base,
  ...change,
  features: { ...base.features, ...change.features },
  dailyLimits: { ...base.dailyLimits, ...change.dailyLimits },
});

export async function writeAiSettings(
  prisma: PrismaService,
  change: Partial<AiSettings>,
) {
  const value = merge(await readAiSettings(prisma), change);
  await prisma.systemSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value },
    update: { value },
  });
  return value;
}

/** Both sides must have agreed to the transcript being sent to the AI service. */
export function aiConsent(
  consents: Array<{
    party: 'TUTOR' | 'LEARNER';
    revokedAt: Date | null;
    aiGrantedAt: Date | null;
  }>,
) {
  return consentState(
    consents.map((item) => ({
      party: item.party,
      revokedAt: item.aiGrantedAt ? item.revokedAt : new Date(0),
    })),
  );
}

export function queueSummary(
  prisma: PrismaService,
  lessonId: string,
  requestedBy: string | null,
) {
  const fresh = {
    status: JobStatus.QUEUED,
    requestedBy,
    attempts: 0,
    errorCode: null,
    runAfter: new Date(),
    queuedAt: new Date(),
    finishedAt: null,
    lockToken: null,
    lockedUntil: null,
  };
  return prisma.summaryJob.upsert({
    where: { lessonId },
    create: { lessonId, requestedBy },
    update: fresh,
  });
}

/**
 * Called when a transcript arrives or consent is given: the journal entry
 * appears by itself, and a summary is queued only if everything allows it.
 */
export async function onLessonReady(prisma: PrismaService, lessonId: string) {
  const lesson = await prisma.lessonRecord.findUnique({
    where: { id: lessonId },
    include: {
      consents: true,
      recordings: {
        where: { status: RecordingStatus.UPLOADED },
        include: { job: true },
      },
      summaryJob: true,
    },
  });
  if (!lesson) return;
  const jobs = lesson.recordings.map((item) => item.job?.status);
  if (!jobs.includes(JobStatus.COMPLETED)) return;

  await prisma.lessonReport.upsert({
    where: { lessonId },
    create: { lessonId, draft: emptyContent() },
    update: {},
  });

  const settings = await readAiSettings(prisma);
  const busy =
    jobs.includes(JobStatus.QUEUED) || jobs.includes(JobStatus.PROCESSING);
  if (
    settings.enabled &&
    settings.autoSummarize &&
    !busy && // wait for the other recordings of the lesson, pay once
    aiConsent(lesson.consents).complete &&
    lesson.summaryJob?.status !== JobStatus.PROCESSING
  ) {
    await queueSummary(prisma, lessonId, null);
  }
}
