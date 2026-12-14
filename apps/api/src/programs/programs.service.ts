import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BookingStatus,
  NotificationType,
  PaymentProvider,
  PaymentStatus,
  PayoutStatus,
  Prisma,
  ProgramEnrollmentStatus,
  ProgramStatus,
  TeachingMode,
  TutorVerificationStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { learnerCapabilities } from '../access/access-policy';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { cancelSession } from '../bookings/settle-session';
import {
  calculatePaymentSplit,
  platformFeeRate,
} from '../payments/payment-policy';
import { PrismaService } from '../prisma/prisma.service';
import { ProgramAccess } from './program-access';
import {
  isLate,
  lockKey,
  readProgramPolicy,
  scheduleDates,
  sessionAmounts,
} from './program-policy';
import { OutlineItem, ProgramInput } from './programs.dto';
import { summarise } from './program-summary';

const programInclude = {
  subject: true,
  tutorProfile: { include: { user: { select: { fullName: true } } } },
} satisfies Prisma.ProgramInclude;

type ProgramRow = Prisma.ProgramGetPayload<{ include: typeof programInclude }>;

const OPEN: BookingStatus[] = [BookingStatus.PENDING, BookingStatus.CONFIRMED];

const local = (date: Date) =>
  date.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });

@Injectable()
export class ProgramsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ProgramAccess,
  ) {}

  /* ---------- Offers ---------- */

  async create(user: AuthenticatedUser, input: ProgramInput) {
    const profile = await this.approvedTutor(user);
    const data = await this.programData(profile.id, input);
    const program = await this.prisma.program.create({
      data: { ...data, tutorProfileId: profile.id },
      include: programInclude,
    });
    return this.serializeProgram(program);
  }

  async update(user: AuthenticatedUser, id: string, input: ProgramInput) {
    const profile = await this.approvedTutor(user);
    await this.ownProgram(profile.id, id);
    // Nobody pays for something other than what they signed up for: unpaid
    // registrations lapse, paid ones keep their lessons and price.
    const data = await this.programData(profile.id, input);
    const unpaid = await this.prisma.programEnrollment.findMany({
      where: { programId: id, status: ProgramEnrollmentStatus.REGISTERED },
    });
    const [program] = await this.prisma.$transaction([
      this.prisma.program.update({
        where: { id },
        data,
        include: programInclude,
      }),
      this.prisma.programEnrollment.updateMany({
        where: { programId: id, status: ProgramEnrollmentStatus.REGISTERED },
        data: {
          status: ProgramEnrollmentStatus.CANCELLED,
          cancelledAt: new Date(),
          cancelReason: 'Gia sư đã sửa chương trình',
        },
      }),
    ]);
    if (unpaid.length) {
      await this.notify(
        unpaid.map((item) => item.payerId),
        'Chương trình bạn đăng ký đã thay đổi, hãy xem và đăng ký lại',
        '/programs',
      );
    }
    return this.serializeProgram(program);
  }

  async publish(user: AuthenticatedUser, id: string, on: boolean) {
    const profile = await this.approvedTutor(user);
    const program = await this.ownProgram(profile.id, id);
    const status = on ? ProgramStatus.PUBLISHED : ProgramStatus.ARCHIVED;
    await this.prisma.program.update({ where: { id }, data: { status } });
    if (on && program.proposedLearnerId) {
      const learner = await this.prisma.learnerProfile.findUnique({
        where: { id: program.proposedLearnerId },
      });
      if (learner) {
        await this.notify(
          [learner.userId ?? learner.managerId],
          'Gia sư đề xuất một chương trình học cho bạn',
          '/programs',
        );
      }
    }
    return { id, status };
  }

  /** What this account may sign up for. */
  async offers(user: AuthenticatedUser, tutorProfileId?: string) {
    const mine = await this.prisma.learnerProfile.findMany({
      where: {
        OR: [{ userId: user.id }, { managerId: user.id, userId: null }],
      },
      select: { id: true },
    });
    const programs = await this.prisma.program.findMany({
      where: {
        status: ProgramStatus.PUBLISHED,
        tutorProfileId,
        tutorProfile: {
          verificationStatus: TutorVerificationStatus.APPROVED,
          deletedAt: null,
        },
        OR: [
          { proposedLearnerId: null },
          { proposedLearnerId: { in: mine.map((item) => item.id) } },
        ],
      },
      include: programInclude,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return programs.map((item) => this.serializeProgram(item));
  }

  /** A tutor's offers and students, or a learner's registrations. */
  async mine(user: AuthenticatedUser, learnerId?: string) {
    const tutor = user.role === UserRole.TUTOR;
    let programs: ProgramRow[] = [];
    let students: Array<{ id: string; fullName: string }> = [];
    let where: Prisma.ProgramEnrollmentWhereInput;
    let seesMoney = true;

    if (tutor) {
      const own = { tutorProfile: { userId: user.id } };
      programs = await this.prisma.program.findMany({
        where: own,
        include: programInclude,
        orderBy: { createdAt: 'desc' },
      });
      const taught = await this.prisma.enrollment.findMany({
        where: own,
        include: { learner: true },
      });
      students = taught.map((item) => ({
        id: item.learnerId,
        fullName: item.learner.fullName,
      }));
      where = { program: own };
    } else {
      const learner = await this.access.learner(user, learnerId);
      seesMoney = learner?.capabilities.includes('payments:view') ?? false;
      where = { learnerId: learner?.id ?? { in: [] } };
    }

    const enrollments = await this.prisma.programEnrollment.findMany({
      where,
      include: {
        program: { include: programInclude },
        learner: true,
        bookings: { where: { deletedAt: null }, include: { payment: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return {
      programs: programs.map((item) => this.serializeProgram(item)),
      students,
      enrollments: enrollments.map((item) => {
        const summary = summarise(item.status, item.bookings);
        return {
          id: item.id,
          programId: item.programId,
          title: item.program.title,
          subject: item.program.subject?.name ?? null,
          tutorName: item.program.tutorProfile.user.fullName,
          learnerName: item.learner.fullName,
          sessionCount: item.sessionCount,
          price: seesMoney ? Number(item.price) : null,
          state: summary.state,
          completed: summary.completed,
          upcoming: summary.upcoming,
          createdAt: item.createdAt.toISOString(),
        };
      }),
    };
  }

  /* ---------- Registration, payment, cancellation ---------- */

  async register(
    user: AuthenticatedUser,
    programId: string,
    learnerId?: string,
  ) {
    if (user.role !== UserRole.STUDENT) {
      throw new ForbiddenException('only students can register');
    }
    const learner = await this.learnerToActFor(user, learnerId);
    const program = await this.offered(programId);
    if (program.proposedLearnerId && program.proposedLearnerId !== learner.id) {
      throw new NotFoundException('program not found');
    }

    return this.prisma.$transaction(async (tx) => {
      await lockKey(tx, `learner:${user.id}`);
      const existing = await tx.programEnrollment.findFirst({
        where: {
          programId,
          learnerId: learner.id,
          status: { not: ProgramEnrollmentStatus.CANCELLED },
        },
        include: { bookings: { include: { payment: true } } },
        orderBy: { createdAt: 'desc' },
      });
      // Asking twice gives the same registration; a finished one may repeat.
      if (
        existing &&
        summarise(existing.status, existing.bookings).state !== 'COMPLETED'
      ) {
        return { id: existing.id };
      }
      const created = await tx.programEnrollment.create({
        data: {
          programId,
          learnerId: learner.id,
          payerId: user.id,
          price: program.price,
          sessionCount: program.sessionCount,
        },
      });
      return { id: created.id };
    });
  }

  /**
   * Pays for the whole course and books every session. Each session gets its
   * own payment, so completion, refunds and the wallet work as they already do.
   */
  async pay(user: AuthenticatedUser, id: string) {
    const found = await this.prisma.programEnrollment.findFirst({
      where: { id, payerId: user.id },
      include: {
        program: { include: { tutorProfile: { include: { user: true } } } },
        learner: { include: { grants: true } },
      },
    });
    if (!found) throw new NotFoundException('registration not found');
    if (found.status === ProgramEnrollmentStatus.ACTIVE) return { id };
    const { program, learner } = found;
    if (
      !learnerCapabilities(user.id, learner).includes('lessons:manage') ||
      found.status !== ProgramEnrollmentStatus.REGISTERED ||
      program.status !== ProgramStatus.PUBLISHED ||
      program.tutorProfile.verificationStatus !==
        TutorVerificationStatus.APPROVED ||
      program.tutorProfile.user.status !== UserStatus.ACTIVE
    ) {
      throw new ConflictException('Đăng ký này không còn thanh toán được.');
    }

    const starts = scheduleDates({
      startDate: program.startDate,
      weekdays: program.weekdays,
      startTime: program.startTime,
      count: found.sessionCount,
    });
    if (starts.length !== found.sessionCount) {
      throw new ConflictException('Lịch của chương trình không hợp lệ.');
    }
    const length = program.sessionMinutes * 60_000;
    const slots = starts.map((startsAt) => ({
      startsAt,
      endsAt: new Date(startsAt.getTime() + length),
    }));
    const amounts = sessionAmounts(found.price, found.sessionCount);
    const overlaps = slots.map((slot) => ({
      startsAt: { lt: slot.endsAt },
      endsAt: { gt: slot.startsAt },
    }));

    const feeRate = await platformFeeRate(this.prisma);
    await this.prisma.$transaction(
      async (tx) => {
        await lockKey(tx, `tutor:${program.tutorProfileId}`);
        await lockKey(tx, `learner:${user.id}`);
        const claimed = await tx.programEnrollment.updateMany({
          where: { id, status: ProgramEnrollmentStatus.REGISTERED },
          data: { status: ProgramEnrollmentStatus.ACTIVE, paidAt: new Date() },
        });
        if (!claimed.count) return;

        // Close free slots first: a booking racing for one then either has
        // already taken it (and is found below) or finds it gone.
        await tx.availabilitySlot.updateMany({
          where: {
            tutorProfileId: program.tutorProfileId,
            isBooked: false,
            deletedAt: null,
            OR: overlaps,
          },
          data: { deletedAt: new Date() },
        });
        const clash = await tx.booking.findFirst({
          where: {
            deletedAt: null,
            status: { in: OPEN },
            AND: [
              {
                OR: [
                  { tutorProfileId: program.tutorProfileId },
                  { learnerId: learner.id },
                  { studentId: user.id },
                ],
              },
              { OR: overlaps },
            ],
          },
        });
        if (clash) {
          throw new ConflictException(
            `Trùng lịch lúc ${local(clash.startsAt)}. Bạn chưa bị trừ tiền; hãy báo gia sư đổi lịch chương trình.`,
          );
        }

        const enrollment = await tx.enrollment.upsert({
          where: {
            learnerId_tutorProfileId: {
              learnerId: learner.id,
              tutorProfileId: program.tutorProfileId,
            },
          },
          create: {
            learnerId: learner.id,
            tutorProfileId: program.tutorProfileId,
          },
          update: {},
        });
        const reference = `MOCK-PKG-${randomUUID()}`;
        for (const [index, slot] of slots.entries()) {
          const created = await tx.availabilitySlot.create({
            data: {
              tutorProfileId: program.tutorProfileId,
              ...slot,
              isBooked: true,
            },
          });
          await tx.booking.create({
            data: {
              studentId: user.id,
              learnerId: learner.id,
              enrollmentId: enrollment.id,
              programEnrollmentId: id,
              subjectId: program.subjectId,
              tutorProfileId: program.tutorProfileId,
              availabilitySlotId: created.id,
              ...slot,
              hourlyRateSnapshot: amounts[index]
                .mul(60)
                .div(program.sessionMinutes)
                .toDecimalPlaces(2),
              grossAmountSnapshot: amounts[index],
              teachingMode: program.teachingMode,
              status: BookingStatus.CONFIRMED,
              payment: {
                create: {
                  payerId: user.id,
                  amount: amounts[index],
                  ...calculatePaymentSplit(amounts[index], feeRate),
                  provider: PaymentProvider.MOCK,
                  status: PaymentStatus.PAID,
                  payoutStatus: PayoutStatus.HELD,
                  providerTxnRef: reference,
                  paidAt: new Date(),
                },
              },
            },
          });
        }
        const outline = program.outline as unknown as OutlineItem[];
        if (outline.length) {
          await tx.programTopic.createMany({
            data: outline.map((item, position) => ({
              enrollmentId: id,
              stage: item.stage,
              title: item.title,
              position,
            })),
          });
        }
        await tx.notification.createMany({
          data: [user.id, program.tutorProfile.userId].map((userId) => ({
            userId,
            type: NotificationType.PROGRAM_UPDATE,
            title: 'Chương trình học đã được thanh toán',
            body: `${program.title}: ${found.sessionCount} buổi đã lên lịch.`,
            actionUrl:
              userId === user.id ? `/programs/${id}` : `/tutor/programs/${id}`,
          })),
        });
      },
      { timeout: 60_000, maxWait: 15_000 },
    );
    return { id };
  }

  /**
   * Ends a course. Lessons already taught stay paid; the rest is refunded,
   * except lessons the learner drops inside the notice period.
   */
  async cancel(user: AuthenticatedUser, id: string, reason: string) {
    const { role } = await this.access.enrollment(user, id);
    if (role === 'FOLLOWER') {
      throw new ForbiddenException('only the learner or tutor may cancel');
    }
    await this.cancelEnrollment(id, {
      actorId: user.id,
      reason,
      byLearner: role === 'LEARNER',
    });
    return { id };
  }

  async cancelEnrollment(
    id: string,
    input: { actorId: string; reason: string; byLearner: boolean },
  ) {
    const notify = await this.prisma.$transaction(
      async (tx) => {
        const claimed = await tx.programEnrollment.updateMany({
          where: { id, status: { not: ProgramEnrollmentStatus.CANCELLED } },
          data: {
            status: ProgramEnrollmentStatus.CANCELLED,
            cancelledAt: new Date(),
            cancelReason: input.reason,
          },
        });
        if (!claimed.count) {
          throw new ConflictException('Chương trình đã huỷ.');
        }
        const enrollment = await tx.programEnrollment.findUniqueOrThrow({
          where: { id },
          include: {
            program: { include: { tutorProfile: true } },
            bookings: {
              // A lesson already under way is finished, not cancelled.
              where: {
                deletedAt: null,
                status: { in: OPEN },
                startsAt: { gt: new Date() },
              },
            },
          },
        });
        const { cancelNoticeHours } = await readProgramPolicy(tx);
        for (const booking of enrollment.bookings) {
          await cancelSession(tx, booking, {
            actorId: input.actorId,
            reason: input.reason,
            charge:
              input.byLearner &&
              !booking.rescheduledAt &&
              isLate(booking.startsAt, cancelNoticeHours),
          });
        }
        return [
          { userId: enrollment.payerId, url: `/programs/${id}` },
          {
            userId: enrollment.program.tutorProfile.userId,
            url: `/tutor/programs/${id}`,
          },
        ].filter((item) => item.userId !== input.actorId);
      },
      { timeout: 60_000, maxWait: 15_000 },
    );
    for (const { userId, url } of notify) {
      await this.notify([userId], 'Một chương trình học đã bị huỷ', url);
    }
  }

  /** Make-up lessons: the tutor moves a session that has not started. */
  async reschedule(user: AuthenticatedUser, bookingId: string, startsAt: Date) {
    const booking = await this.prisma.booking.findFirst({
      where: {
        id: bookingId,
        deletedAt: null,
        programEnrollmentId: { not: null },
        tutorProfile: { userId: user.id },
      },
      include: { lesson: true },
    });
    if (!booking) throw new NotFoundException('session not found');
    if (booking.lesson?.startedAt) {
      throw new ConflictException('Buổi học đã bắt đầu.');
    }
    if (startsAt.getTime() < Date.now() + 3_600_000) {
      throw new BadRequestException('Chọn giờ cách hiện tại ít nhất 1 giờ.');
    }
    const endsAt = new Date(
      startsAt.getTime() +
        (booking.endsAt.getTime() - booking.startsAt.getTime()),
    );
    const overlap = { startsAt: { lt: endsAt }, endsAt: { gt: startsAt } };

    await this.prisma.$transaction(async (tx) => {
      await lockKey(tx, `tutor:${booking.tutorProfileId}`);
      await lockKey(tx, `learner:${booking.studentId}`);
      await tx.availabilitySlot.updateMany({
        where: {
          id: { not: booking.availabilitySlotId },
          tutorProfileId: booking.tutorProfileId,
          isBooked: false,
          deletedAt: null,
          ...overlap,
        },
        data: { deletedAt: new Date() },
      });
      const clash = await tx.booking.findFirst({
        where: {
          id: { not: bookingId },
          deletedAt: null,
          status: { in: OPEN },
          OR: [
            { tutorProfileId: booking.tutorProfileId },
            { studentId: booking.studentId },
          ],
          ...overlap,
        },
      });
      if (clash) throw new ConflictException('Giờ này đã có lịch khác.');
      const moved = await tx.booking.updateMany({
        where: { id: bookingId, status: BookingStatus.CONFIRMED },
        data: { startsAt, endsAt, rescheduledAt: new Date() },
      });
      if (!moved.count) {
        throw new ConflictException('Buổi này không đổi lịch được nữa.');
      }
      await tx.availabilitySlot.update({
        where: { id: booking.availabilitySlotId },
        data: { startsAt, endsAt },
      });
      await tx.planChange.create({
        data: {
          enrollmentId: booking.programEnrollmentId!,
          actorId: user.id,
          summary: `Đổi lịch một buổi từ ${local(booking.startsAt)} sang ${local(startsAt)}`,
        },
      });
    });
    await this.notify(
      [booking.studentId],
      'Gia sư đã đổi lịch một buổi học',
      `/programs/${booking.programEnrollmentId}`,
    );
    return { id: bookingId };
  }

  async dispute(user: AuthenticatedUser, id: string, message: string) {
    const { role } = await this.access.enrollment(user, id);
    if (role === 'FOLLOWER') {
      throw new ForbiddenException('only the learner or tutor may ask');
    }
    const open = await this.prisma.programDispute.count({
      where: { enrollmentId: id, userId: user.id, status: 'OPEN' },
    });
    if (open) throw new ConflictException('Yêu cầu trước đang chờ xử lý.');
    await this.prisma.programDispute.create({
      data: { enrollmentId: id, userId: user.id, message },
    });
    return { id };
  }

  /* ---------- Helpers ---------- */

  private async approvedTutor(user: AuthenticatedUser) {
    const profile =
      user.role === UserRole.TUTOR
        ? await this.prisma.tutorProfile.findUnique({
            where: { userId: user.id },
          })
        : null;
    if (profile?.verificationStatus !== TutorVerificationStatus.APPROVED) {
      throw new ForbiddenException('only verified tutors can offer programs');
    }
    return profile;
  }

  private async ownProgram(tutorProfileId: string, id: string) {
    const program = await this.prisma.program.findFirst({
      where: { id, tutorProfileId },
    });
    if (!program) throw new NotFoundException('program not found');
    return program;
  }

  private async programData(tutorProfileId: string, input: ProgramInput) {
    if (input.price < input.sessionCount * 1000) {
      throw new BadRequestException('Học phí mỗi buổi phải từ 1.000đ.');
    }
    if (input.proposedLearnerId) {
      // A tutor may only address someone they already teach.
      const known = await this.prisma.enrollment.count({
        where: { tutorProfileId, learnerId: input.proposedLearnerId },
      });
      if (!known) throw new BadRequestException('unknown student');
    }
    if (input.subjectId) {
      const subject = await this.prisma.subject.findFirst({
        where: { id: input.subjectId, isActive: true },
      });
      if (!subject) throw new BadRequestException('unknown subject');
    }
    return {
      title: input.title.trim(),
      description: input.description.trim(),
      objectives: input.objectives.trim(),
      subjectId: input.subjectId ?? null,
      sessionCount: input.sessionCount,
      sessionMinutes: input.sessionMinutes,
      price: input.price,
      weekdays: [...new Set(input.weekdays)].sort(),
      startTime: input.startTime,
      startDate: new Date(`${input.startDate}T00:00:00Z`),
      teachingMode: input.teachingMode ?? TeachingMode.ONLINE,
      outline: (input.outline ?? []).map((item) => ({
        stage: item.stage.trim(),
        title: item.title.trim(),
      })),
      proposedLearnerId: input.proposedLearnerId ?? null,
    };
  }

  private async offered(id: string) {
    const program = await this.prisma.program.findFirst({
      where: {
        id,
        status: ProgramStatus.PUBLISHED,
        tutorProfile: {
          verificationStatus: TutorVerificationStatus.APPROVED,
          deletedAt: null,
        },
      },
    });
    if (!program) throw new NotFoundException('program not found');
    return program;
  }

  private async learnerToActFor(user: AuthenticatedUser, learnerId?: string) {
    if (learnerId) {
      const learner = await this.access.learner(user, learnerId);
      if (!learner?.capabilities.includes('lessons:manage')) {
        throw new ForbiddenException('learner access denied');
      }
      return { id: learner.id };
    }
    const account = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    return this.prisma.learnerProfile.upsert({
      where: { userId: user.id },
      create: {
        managerId: user.id,
        userId: user.id,
        fullName: account.fullName,
      },
      update: {},
    });
  }

  private serializeProgram(program: ProgramRow) {
    return {
      id: program.id,
      tutorProfileId: program.tutorProfileId,
      tutorName: program.tutorProfile.user.fullName,
      subjectId: program.subjectId,
      subject: program.subject?.name ?? null,
      title: program.title,
      description: program.description,
      objectives: program.objectives,
      sessionCount: program.sessionCount,
      sessionMinutes: program.sessionMinutes,
      price: Number(program.price),
      weekdays: program.weekdays,
      startTime: program.startTime,
      startDate: program.startDate.toISOString().slice(0, 10),
      teachingMode: program.teachingMode,
      outline: program.outline as unknown as OutlineItem[],
      proposedLearnerId: program.proposedLearnerId,
      status: program.status,
    };
  }

  private notify(userIds: string[], title: string, actionUrl: string) {
    return this.prisma.notification.createMany({
      data: userIds.map((userId) => ({
        userId,
        type: NotificationType.PROGRAM_UPDATE,
        title,
        body: 'Mở để xem chi tiết.',
        actionUrl,
      })),
    });
  }
}
