import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AssignmentKind,
  NotificationType,
  Prisma,
  QuestionType,
  UserRole,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import {
  Answers,
  autoGrade,
  cleanAnswers,
  Item,
  Scores,
  total,
} from './grading';
import { ProgramAccess } from './program-access';

/** Slack for a submit that was sent in time but arrives just after. */
const GRACE_MS = 30_000;

export type QuestionInput = {
  type: QuestionType;
  prompt: string;
  options?: string[];
  answer?: number;
  points: number;
  tag?: string;
};

export type AssignmentInput = {
  kind: AssignmentKind;
  title: string;
  instructions?: string;
  topicId?: string;
  bookingId?: string;
  dueAt?: string;
  timeLimitMinutes?: number;
  questionIds?: string[];
};

type Work = Prisma.AssignmentGetPayload<{ include: { submission: true } }>;

const items = (work: { items: Prisma.JsonValue }) =>
  work.items as unknown as Item[];

/** When answering closes for good, if ever. Homework may be handed in late. */
export function deadline(work: {
  kind: AssignmentKind;
  dueAt: Date | null;
  timeLimitMinutes: number | null;
  submission: { startedAt: Date } | null;
}) {
  if (work.kind !== AssignmentKind.TEST) return null;
  const limits = [
    work.dueAt?.getTime(),
    work.submission && work.timeLimitMinutes
      ? work.submission.startedAt.getTime() + work.timeLimitMinutes * 60_000
      : undefined,
  ].filter((value): value is number => value !== undefined);
  return limits.length ? new Date(Math.min(...limits)) : null;
}

const isOver = (end: Date | null) =>
  !!end && Date.now() > end.getTime() + GRACE_MS;

@Injectable()
export class CourseworkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ProgramAccess,
  ) {}

  /* ---------- Question bank ---------- */

  async questions(user: AuthenticatedUser) {
    const tutorProfileId = await this.tutorId(user);
    return this.prisma.question.findMany({
      where: { tutorProfileId, archived: false },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
  }

  async addQuestion(user: AuthenticatedUser, input: QuestionInput) {
    const tutorProfileId = await this.tutorId(user);
    const choice = input.type === QuestionType.CHOICE;
    const options = choice
      ? (input.options ?? []).map((item) => item.trim()).filter(Boolean)
      : [];
    if (
      choice &&
      (options.length < 2 ||
        input.answer === undefined ||
        input.answer >= options.length)
    ) {
      throw new BadRequestException(
        'Câu trắc nghiệm cần ít nhất 2 phương án và một đáp án đúng.',
      );
    }
    return this.prisma.question.create({
      data: {
        tutorProfileId,
        type: input.type,
        prompt: input.prompt.trim(),
        options,
        answer: choice ? input.answer : null,
        points: input.points,
        tag: input.tag?.trim() || null,
      },
    });
  }

  /** Work already set keeps its own copy, so this only hides the question. */
  async archiveQuestion(user: AuthenticatedUser, id: string) {
    const tutorProfileId = await this.tutorId(user);
    const { count } = await this.prisma.question.updateMany({
      where: { id, tutorProfileId },
      data: { archived: true },
    });
    if (!count) throw new NotFoundException('question not found');
    return { id };
  }

  /* ---------- Assignments ---------- */

  async assign(
    user: AuthenticatedUser,
    enrollmentId: string,
    input: AssignmentInput,
  ) {
    const { enrollment, role } = await this.access.enrollment(
      user,
      enrollmentId,
    );
    if (role !== 'TUTOR') {
      throw new ForbiddenException('only the tutor sets work');
    }
    this.access.requireActive(enrollment.status);

    const ids = input.questionIds ?? [];
    const bank = await this.prisma.question.findMany({
      where: {
        id: { in: ids },
        archived: false,
        tutorProfileId: enrollment.program.tutorProfileId,
      },
    });
    if (bank.length !== ids.length) {
      throw new NotFoundException('question not found');
    }
    if (input.kind === AssignmentKind.TEST && !ids.length) {
      throw new BadRequestException('Bài kiểm tra cần ít nhất một câu hỏi.');
    }
    if (
      input.topicId &&
      !(await this.prisma.programTopic.count({
        where: { id: input.topicId, enrollmentId },
      }))
    ) {
      throw new NotFoundException('topic not found');
    }
    if (
      input.bookingId &&
      !(await this.prisma.booking.count({
        where: { id: input.bookingId, programEnrollmentId: enrollmentId },
      }))
    ) {
      throw new NotFoundException('session not found');
    }
    const dueAt = input.dueAt ? new Date(input.dueAt) : null;
    if (dueAt && dueAt <= new Date()) {
      throw new BadRequestException('Hạn nộp phải ở tương lai.');
    }

    const byId = new Map(bank.map((item) => [item.id, item]));
    const snapshot: Item[] = ids.map((id) => {
      const question = byId.get(id)!;
      return {
        id,
        type: question.type,
        prompt: question.prompt,
        options: question.options,
        answer: question.answer,
        points: question.points,
      };
    });
    const created = await this.prisma.assignment.create({
      data: {
        enrollmentId,
        kind: input.kind,
        title: input.title.trim(),
        instructions: input.instructions?.trim() ?? '',
        topicId: input.topicId,
        bookingId: input.bookingId,
        dueAt,
        timeLimitMinutes:
          input.kind === AssignmentKind.TEST ? input.timeLimitMinutes : null,
        items: snapshot,
      },
    });
    await this.notify(
      enrollment.learner.userId ?? enrollment.learner.managerId,
      input.kind === AssignmentKind.TEST
        ? 'Bạn có bài kiểm tra mới'
        : 'Bạn có bài tập mới',
      `/assignments/${created.id}`,
    );
    return { id: created.id };
  }

  async remove(user: AuthenticatedUser, id: string) {
    const { work, role } = await this.open(user, id);
    if (role !== 'TUTOR') {
      throw new ForbiddenException('only the tutor may remove work');
    }
    if (work.submission) {
      throw new ConflictException('Học viên đã làm bài này, không xoá được.');
    }
    await this.prisma.assignment.delete({ where: { id } });
    return { id };
  }

  async view(user: AuthenticatedUser, id: string) {
    let { work, role, enrollment } = await this.open(user, id);
    // Time ran out without a submit: what was saved is what counts.
    if (
      work.submission &&
      !work.submission.submittedAt &&
      isOver(deadline(work))
    ) {
      await this.finalise(work);
      ({ work, role, enrollment } = await this.open(user, id));
    }
    const submission = work.submission;
    const tutor = role === 'TUTOR';
    const graded = !!submission?.gradedAt;
    // A test stays sealed until started; a follower sees it only once marked.
    const showItems =
      tutor ||
      graded ||
      (role === 'LEARNER' &&
        (work.kind === AssignmentKind.HOMEWORK || !!submission));
    const files = await this.prisma.learningFileLink.findMany({
      where: { assignmentId: id },
      include: { file: true },
      orderBy: { createdAt: 'asc' },
    });
    const end = deadline(work);

    return {
      id,
      role,
      enrollmentId: work.enrollmentId,
      active: enrollment.status === 'ACTIVE',
      kind: work.kind,
      title: work.title,
      instructions: work.instructions,
      dueAt: work.dueAt?.toISOString() ?? null,
      timeLimitMinutes: work.timeLimitMinutes,
      endsAt: submission && end ? end.toISOString() : null,
      closed: !submission?.submittedAt && isOver(end),
      questionCount: items(work).length,
      items: showItems
        ? items(work).map((item) => ({
            id: item.id,
            type: item.type,
            prompt: item.prompt,
            options: item.options,
            points: item.points,
            // The key is for the tutor, and for everyone after marking.
            answer: tutor || graded ? item.answer : null,
          }))
        : [],
      submission: submission
        ? {
            text: submission.text,
            answers: submission.answers as Answers,
            startedAt: submission.startedAt.toISOString(),
            submittedAt: submission.submittedAt?.toISOString() ?? null,
            gradedAt: submission.gradedAt?.toISOString() ?? null,
            late:
              !!work.dueAt &&
              !!submission.submittedAt &&
              submission.submittedAt > work.dueAt,
            scores: graded || tutor ? (submission.scores as Scores) : {},
            score: graded ? submission.score : null,
            maxScore: graded ? submission.maxScore : null,
            feedback: graded ? submission.feedback : null,
          }
        : null,
      files: files.map((item) => ({
        linkId: item.id,
        kind: item.kind,
        name: item.file.name,
        sizeBytes: item.file.sizeBytes,
      })),
    };
  }

  async start(user: AuthenticatedUser, id: string) {
    const work = await this.forAnswering(user, id);
    if (!work.submission) {
      if (isOver(deadline(work))) {
        throw new ConflictException('Đã hết hạn làm bài.');
      }
      // Two clicks must not reset the clock.
      await this.prisma.submission.upsert({
        where: { assignmentId: id },
        create: { assignmentId: id },
        update: {},
      });
    }
    return this.view(user, id);
  }

  async save(
    user: AuthenticatedUser,
    id: string,
    input: { answers?: Record<string, unknown>; text?: string },
  ) {
    const work = await this.forAnswering(user, id);
    this.requireOpen(work);
    const { count } = await this.prisma.submission.updateMany({
      where: { assignmentId: id, submittedAt: null },
      data: {
        answers: input.answers
          ? cleanAnswers(items(work), input.answers)
          : undefined,
        text: input.text,
      },
    });
    if (!count) throw new ConflictException('Bài đã nộp.');
    return { saved: true };
  }

  async submit(
    user: AuthenticatedUser,
    id: string,
    input: { answers?: Record<string, unknown>; text?: string },
  ) {
    let work = await this.forAnswering(user, id);
    if (!work.submission) {
      if (work.kind === AssignmentKind.TEST) {
        throw new ConflictException('Bạn cần bắt đầu làm bài trước.');
      }
      await this.prisma.submission.upsert({
        where: { assignmentId: id },
        create: { assignmentId: id },
        update: {},
      });
      work = await this.forAnswering(user, id);
    }
    if (work.submission!.submittedAt) {
      throw new ConflictException('Bài đã nộp.');
    }
    // Past the deadline only what was saved in time is handed in.
    if (
      !isOver(deadline(work)) &&
      (input.answers || input.text !== undefined)
    ) {
      await this.save(user, id, input);
      work = await this.forAnswering(user, id);
    }
    await this.finalise(work);
    return this.view(user, id);
  }

  async grade(
    user: AuthenticatedUser,
    id: string,
    input: {
      scores?: Record<string, number>;
      score?: number;
      maxScore?: number;
      feedback?: string;
    },
  ) {
    const { work, role, enrollment } = await this.open(user, id);
    if (role !== 'TUTOR') {
      throw new ForbiddenException('only the tutor marks work');
    }
    if (!work.submission?.submittedAt) {
      throw new ConflictException('Học viên chưa nộp bài.');
    }
    const list = items(work);
    let scores = work.submission.scores as Scores;
    let score: number;
    let maxScore: number;
    if (list.length) {
      scores = { ...scores };
      for (const item of list) {
        const given = input.scores?.[item.id];
        if (given === undefined) continue;
        if (typeof given !== 'number' || given < 0 || given > item.points) {
          throw new BadRequestException(`Điểm phải từ 0 đến ${item.points}.`);
        }
        scores[item.id] = given;
      }
      if (list.some((item) => scores[item.id] === undefined)) {
        throw new BadRequestException('Còn câu chưa được chấm.');
      }
      score = total(scores);
      maxScore = list.reduce((sum, item) => sum + item.points, 0);
    } else {
      maxScore = input.maxScore ?? 10;
      if (input.score === undefined || input.score > maxScore) {
        throw new BadRequestException('Điểm không hợp lệ.');
      }
      score = input.score;
    }
    await this.prisma.submission.update({
      where: { assignmentId: id },
      data: {
        scores,
        score,
        maxScore,
        feedback: input.feedback?.trim() || null,
        gradedAt: new Date(),
      },
    });
    await this.notify(
      enrollment.learner.userId ?? enrollment.learner.managerId,
      'Bài của bạn đã được chấm',
      `/assignments/${id}`,
    );
    return this.view(user, id);
  }

  /* ---------- Helpers ---------- */

  private async finalise(work: Work) {
    const answers = work.submission!.answers as Answers;
    const marked = autoGrade(items(work), answers);
    // Only one submit wins, however many arrive together.
    await this.prisma.submission.updateMany({
      where: { assignmentId: work.id, submittedAt: null },
      data: {
        submittedAt: new Date(),
        scores: marked.scores,
        ...(marked.complete
          ? {
              score: marked.score,
              maxScore: marked.maxScore,
              gradedAt: new Date(),
            }
          : {}),
      },
    });
  }

  private async open(user: AuthenticatedUser, id: string) {
    const work = await this.prisma.assignment.findUnique({
      where: { id },
      include: { submission: true },
    });
    if (!work) throw new NotFoundException('assignment not found');
    const { role, enrollment } = await this.access.enrollment(
      user,
      work.enrollmentId,
    );
    return { work, role, enrollment };
  }

  /** Only the learner answers: not a parent, not the tutor. */
  private async forAnswering(user: AuthenticatedUser, id: string) {
    const { work, role, enrollment } = await this.open(user, id);
    if (role !== 'LEARNER') {
      throw new ForbiddenException('only the learner may do the work');
    }
    this.access.requireActive(enrollment.status);
    return work;
  }

  private requireOpen(work: Work) {
    if (!work.submission && work.kind === AssignmentKind.TEST) {
      throw new ConflictException('Bạn cần bắt đầu làm bài trước.');
    }
    if (work.submission?.submittedAt) {
      throw new ConflictException('Bài đã nộp.');
    }
    if (isOver(deadline(work))) {
      throw new ConflictException('Đã hết thời gian làm bài.');
    }
    if (!work.submission) {
      throw new ConflictException('Bạn cần bắt đầu làm bài trước.');
    }
  }

  private async tutorId(user: AuthenticatedUser) {
    const profile =
      user.role === UserRole.TUTOR
        ? await this.prisma.tutorProfile.findUnique({
            where: { userId: user.id },
          })
        : null;
    if (!profile) throw new ForbiddenException('tutor role required');
    return profile.id;
  }

  private notify(userId: string, title: string, actionUrl: string) {
    return this.prisma.notification.create({
      data: {
        id: randomUUID(),
        userId,
        type: NotificationType.PROGRAM_UPDATE,
        title,
        body: 'Mở để xem chi tiết.',
        actionUrl,
      },
    });
  }
}
