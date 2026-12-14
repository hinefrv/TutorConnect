import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ProgramEnrollmentStatus } from '@prisma/client';
import { learnerCapabilities } from '../access/access-policy';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { PrismaService } from '../prisma/prisma.service';

/** TUTOR teaches the course, LEARNER takes it, FOLLOWER only watches. */
export type ProgramRole = 'TUTOR' | 'LEARNER' | 'FOLLOWER';

/** The one place that decides who may open a course and as what. */
@Injectable()
export class ProgramAccess {
  constructor(private readonly prisma: PrismaService) {}

  async enrollment(user: AuthenticatedUser, id: string) {
    const enrollment = await this.prisma.programEnrollment.findUnique({
      where: { id },
      include: {
        program: {
          include: {
            subject: true,
            tutorProfile: {
              include: { user: { select: { fullName: true } } },
            },
          },
        },
        learner: { include: { grants: true } },
      },
    });
    if (!enrollment) throw new NotFoundException('program not found');

    const can = learnerCapabilities(user.id, enrollment.learner);
    const role: ProgramRole | null =
      enrollment.program.tutorProfile.userId === user.id
        ? 'TUTOR'
        : can.includes('lessons:manage')
          ? 'LEARNER'
          : can.includes('lessons:view')
            ? 'FOLLOWER'
            : null;
    if (!role) throw new ForbiddenException('program access denied');
    return {
      enrollment,
      role,
      seesMoney: role === 'TUTOR' || can.includes('payments:view'),
    };
  }

  /** The course must be running to add work to it or hand work in. */
  requireActive(status: ProgramEnrollmentStatus) {
    if (status !== ProgramEnrollmentStatus.ACTIVE) {
      throw new ForbiddenException('the program is not active');
    }
  }

  /** The chosen learner if this account may see them, else its first one. */
  async learner(user: AuthenticatedUser, learnerId?: string) {
    const learners = await this.prisma.learnerProfile.findMany({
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
    const list = learners
      .map((item) => ({
        id: item.id,
        fullName: item.fullName,
        isSelf: item.userId === user.id,
        capabilities: learnerCapabilities(user.id, item),
      }))
      .filter((item) => item.capabilities.length)
      .sort((a, b) => Number(b.isSelf) - Number(a.isSelf));
    if (!learnerId) return list[0] ?? null;
    const found = list.find((item) => item.id === learnerId);
    if (!found) throw new ForbiddenException('learner access denied');
    return found;
  }
}
