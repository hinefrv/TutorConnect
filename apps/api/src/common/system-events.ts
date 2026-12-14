import { Logger } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';

export type SystemEventKind = 'ERROR' | 'LOGIN_FAILED';

/** Best effort: writing the log must never break the request it describes. */
export async function recordSystemEvent(
  prisma: PrismaService,
  event: {
    kind: SystemEventKind;
    message: string;
    method?: string;
    path?: string;
    status?: number;
    userId?: string;
  },
) {
  try {
    await prisma.systemEvent.create({
      data: { ...event, message: event.message.slice(0, 500) },
    });
  } catch (error) {
    Logger.warn(
      `could not record system event: ${error instanceof Error ? error.name : 'unknown'}`,
    );
  }
}
