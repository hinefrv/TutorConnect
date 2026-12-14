import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/** Lessons are planned in Vietnam time, whatever the server uses. */
const OFFSET_MS = 7 * 3_600_000;
const DAY = 86_400_000;
const HOUR = 3_600_000;

export type ProgramPolicy = {
  /** A learner cancelling closer to the lesson than this still pays for it. */
  cancelNoticeHours: number;
};

export const DEFAULT_PROGRAM_POLICY: ProgramPolicy = { cancelNoticeHours: 24 };

export async function readProgramPolicy(
  db: PrismaService | Prisma.TransactionClient,
): Promise<ProgramPolicy> {
  const row = await db.systemSetting.findUnique({ where: { key: 'program' } });
  return {
    ...DEFAULT_PROGRAM_POLICY,
    ...(row?.value as Partial<ProgramPolicy> | undefined),
  };
}

export const isLate = (startsAt: Date, noticeHours: number, now = new Date()) =>
  startsAt.getTime() - now.getTime() < noticeHours * HOUR;

/**
 * The first `count` dates that fall on the chosen weekdays, no earlier than
 * the start date and at least a day from now.
 */
export function scheduleDates(
  input: {
    startDate: Date;
    weekdays: number[];
    startTime: string;
    count: number;
  },
  now = new Date(),
) {
  const [hours, minutes] = input.startTime.split(':').map(Number);
  const earliest = now.getTime() + DAY;
  const first = Math.max(
    input.startDate.getTime(),
    Math.floor((now.getTime() + OFFSET_MS) / DAY) * DAY,
  );
  const dates: Date[] = [];
  for (let i = 0; i < 800 && dates.length < input.count; i += 1) {
    const local = new Date(first + i * DAY);
    if (!input.weekdays.includes(local.getUTCDay())) continue;
    const at = local.getTime() + hours * HOUR + minutes * 60_000 - OFFSET_MS;
    if (at >= earliest) dates.push(new Date(at));
  }
  return dates;
}

/** The price split over the sessions so that the parts add up to the dong. */
export function sessionAmounts(price: Prisma.Decimal.Value, count: number) {
  const total = new Prisma.Decimal(price);
  const each = total.div(count).toDecimalPlaces(0, Prisma.Decimal.ROUND_DOWN);
  return Array.from({ length: count }, (_, i) =>
    i < count - 1 ? each : total.sub(each.mul(count - 1)),
  );
}

/** Serialises work that must not run twice at once for the same thing. */
export async function lockKey(tx: Prisma.TransactionClient, key: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
}
