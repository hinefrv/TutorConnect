import { PrismaService } from '../prisma/prisma.service';

export const CONSENT_TERMS_VERSION = '2026-12';

export type RecordingSettings = {
  maxMinutes: number;
  maxUploadMb: number;
  concurrency: number;
  retentionDays: number;
  /** How long before the scheduled start a lesson may be opened. */
  earlyStartMinutes: number;
};

export const DEFAULT_SETTINGS: RecordingSettings = {
  maxMinutes: 120,
  maxUploadMb: 500,
  concurrency: 1,
  retentionDays: 30,
  earlyStartMinutes: 15,
};

export const SETTING_LIMITS: Record<keyof RecordingSettings, [number, number]> =
  {
    maxMinutes: [1, 240],
    maxUploadMb: [1, 1024],
    concurrency: [1, 4],
    retentionDays: [1, 365],
    earlyStartMinutes: [0, 120],
  };

const KEY = 'recording';

export async function readSettings(
  prisma: PrismaService,
): Promise<RecordingSettings> {
  const row = await prisma.systemSetting.findUnique({ where: { key: KEY } });
  return {
    ...DEFAULT_SETTINGS,
    ...(row?.value as Partial<RecordingSettings> | undefined),
  };
}

export async function writeSettings(
  prisma: PrismaService,
  change: Partial<RecordingSettings>,
) {
  const value = { ...(await readSettings(prisma)), ...change };
  await prisma.systemSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value },
    update: { value },
  });
  return value;
}
