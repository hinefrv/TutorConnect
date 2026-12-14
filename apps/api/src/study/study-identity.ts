import { ForbiddenException, Injectable } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { learnerCapabilities } from '../access/access-policy';
import { AuthenticatedUser } from '../auth/types/auth.types';
import type { Scope } from '../knowledge/knowledge.service';
import { PrismaService } from '../prisma/prisma.service';

export type StudyLearner = { id: string; fullName: string; isSelf: boolean };

export type StudyContext = {
  scope: Exclude<Scope, { kind: 'ALL' }>;
  learner: StudyLearner | null;
  learners: StudyLearner[];
};

/**
 * Who an account studies as. A tutor prepares their own lessons; a learner
 * studies for themself or for a child without an account. Someone who only
 * follows a learner gets no study assistant.
 */
@Injectable()
export class StudyIdentity {
  constructor(private readonly prisma: PrismaService) {}

  async find(
    user: AuthenticatedUser,
    learnerId?: string,
  ): Promise<StudyContext | null> {
    if (user.role === UserRole.TUTOR) {
      const profile = await this.prisma.tutorProfile.findUnique({
        where: { userId: user.id },
        select: { id: true },
      });
      return profile
        ? {
            scope: {
              kind: 'TUTOR',
              userId: user.id,
              tutorProfileId: profile.id,
            },
            learner: null,
            learners: [],
          }
        : null;
    }
    if (user.role !== UserRole.STUDENT) return null;

    const profiles = await this.prisma.learnerProfile.findMany({
      where: {
        OR: [
          { userId: user.id },
          { managerId: user.id },
          { grants: { some: { userId: user.id, revokedAt: null } } },
        ],
      },
      include: { grants: { where: { userId: user.id } } },
      orderBy: { createdAt: 'asc' },
    });
    const learners = profiles
      .filter((item) =>
        learnerCapabilities(user.id, item).includes('lessons:manage'),
      )
      .map((item) => ({
        id: item.id,
        fullName: item.fullName,
        isSelf: item.userId === user.id,
      }))
      .sort((a, b) => Number(b.isSelf) - Number(a.isSelf));
    const learner = learnerId
      ? learners.find((item) => item.id === learnerId)
      : learners[0];
    if (learnerId && !learner) {
      throw new ForbiddenException('learner access denied');
    }
    return learner
      ? {
          scope: { kind: 'LEARNER', userId: user.id, learnerId: learner.id },
          learner,
          learners,
        }
      : null;
  }

  async require(user: AuthenticatedUser, learnerId?: string) {
    const context = await this.find(user, learnerId);
    if (!context) throw new ForbiddenException('study assistant not available');
    return context;
  }
}
