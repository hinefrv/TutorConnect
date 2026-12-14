import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FileKind, RecordingStatus, UserRole } from '@prisma/client';
import { createHash } from 'crypto';
import { mkdir, unlink, writeFile } from 'fs/promises';
import { dirname, join } from 'path';
import { learnerCapabilities } from '../access/access-policy';
import { AuthenticatedUser } from '../auth/types/auth.types';
import {
  assertContentMatchesMime,
  assertFileSize,
  classifyAttachment,
  MultipartFile,
  safeOriginalName,
} from '../common/file-storage';
import { readFamilyPolicy } from '../family/family-policy';
import { storageRoot } from '../lessons/private-storage';
import { PrismaService } from '../prisma/prisma.service';
import { ProgramAccess, ProgramRole } from './program-access';

export type Attach = {
  kind: FileKind;
  bookingId?: string;
  assignmentId?: string;
};

// Named by owner and content, never by anything the uploader typed.
const storedPath = (ownerId: string, sha256: string) =>
  join(storageRoot(), 'files', ownerId, sha256);

/** Course files, and the one place where everything learnt can be found. */
@Injectable()
export class LibraryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ProgramAccess,
  ) {}

  async upload(
    user: AuthenticatedUser,
    enrollmentId: string,
    file: MultipartFile,
    input: Attach,
  ) {
    assertFileSize(file);
    classifyAttachment(file);
    assertContentMatchesMime(file);
    await this.mayAttach(user, enrollmentId, input);

    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const path = storedPath(user.id, sha256);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, file.buffer);
    // The same content from the same person is stored once.
    const stored = await this.prisma.learningFile.upsert({
      where: { ownerId_sha256: { ownerId: user.id, sha256 } },
      create: {
        ownerId: user.id,
        sha256,
        name: safeOriginalName(
          Buffer.from(file.originalname, 'latin1').toString('utf8'),
        ),
        mimeType: file.mimetype,
        sizeBytes: file.size,
      },
      update: {},
    });
    return this.attach(enrollmentId, stored.id, input);
  }

  /** Puts a file the caller already has in another place, without a copy. */
  async reuse(
    user: AuthenticatedUser,
    enrollmentId: string,
    fileId: string,
    input: Attach,
  ) {
    await this.mayAttach(user, enrollmentId, input);
    const file = await this.prisma.learningFile.findFirst({
      where: { id: fileId, ownerId: user.id },
    });
    if (!file) throw new NotFoundException('file not found');
    return this.attach(enrollmentId, file.id, input);
  }

  async myFiles(user: AuthenticatedUser) {
    const files = await this.prisma.learningFile.findMany({
      where: { ownerId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return files.map((item) => ({
      fileId: item.id,
      name: item.name,
      sizeBytes: item.sizeBytes,
    }));
  }

  async download(user: AuthenticatedUser, linkId: string) {
    const link = await this.link(linkId);
    const { role } = await this.access.enrollment(user, link.enrollmentId);
    if (link.kind === FileKind.LESSON_PLAN && role !== 'TUTOR') {
      throw new ForbiddenException('lesson plans are for the tutor');
    }
    await this.mayRead(role, link.assignmentId);
    return {
      path: storedPath(link.file.ownerId, link.file.sha256),
      name: link.file.name,
      mimeType: link.file.mimeType,
    };
  }

  async removeLink(user: AuthenticatedUser, linkId: string) {
    const link = await this.link(linkId);
    await this.access.enrollment(user, link.enrollmentId);
    if (link.file.ownerId !== user.id) {
      throw new ForbiddenException('only the uploader may remove a file');
    }
    if (link.kind === FileKind.SUBMISSION && link.assignmentId) {
      const submitted = await this.prisma.submission.count({
        where: { assignmentId: link.assignmentId, submittedAt: { not: null } },
      });
      if (submitted) throw new ConflictException('Bài đã nộp.');
    }
    await this.prisma.learningFileLink.delete({ where: { id: linkId } });
    const left = await this.prisma.learningFileLink.count({
      where: { fileId: link.fileId },
    });
    if (!left) {
      await this.prisma.learningFile.delete({ where: { id: link.fileId } });
      await unlink(storedPath(link.file.ownerId, link.file.sha256)).catch(
        () => undefined,
      );
    }
    return { id: linkId };
  }

  /**
   * Recordings, journals, documents and marks in one list. Nothing is copied:
   * every entry points at where it already lives.
   */
  async library(user: AuthenticatedUser, learnerId?: string) {
    const tutor = user.role === UserRole.TUTOR;
    const learner = tutor ? null : await this.access.learner(user, learnerId);
    if (!tutor && !learner) return { lessons: [], files: [], results: [] };

    const profile = learner
      ? await this.prisma.learnerProfile.findUniqueOrThrow({
          where: { id: learner.id },
          include: { grants: { where: { userId: user.id } } },
        })
      : null;
    const acts =
      tutor ||
      learnerCapabilities(user.id, profile!).includes('lessons:manage');
    const recordingsShared =
      acts ||
      (learner!.capabilities.includes('records:view') &&
        (await readFamilyPolicy(this.prisma)).followerRecordings);
    const scope = tutor
      ? { tutorProfile: { userId: user.id } }
      : { learnerId: learner!.id };
    const courses = tutor
      ? { program: { tutorProfile: { userId: user.id } } }
      : { learnerId: learner!.id };

    const [bookings, links, marked] = await Promise.all([
      this.prisma.booking.findMany({
        where: {
          ...scope,
          deletedAt: null,
          lesson: { startedAt: { not: null } },
        },
        include: {
          subject: true,
          tutorProfile: { include: { user: { select: { fullName: true } } } },
          learner: true,
          programEnrollment: { include: { program: true } },
          lesson: {
            include: {
              report: true,
              recordings: { where: { status: RecordingStatus.UPLOADED } },
            },
          },
        },
        orderBy: { startsAt: 'desc' },
        take: 200,
      }),
      this.prisma.learningFileLink.findMany({
        where: {
          enrollment: courses,
          kind: tutor ? undefined : { not: FileKind.LESSON_PLAN },
        },
        include: {
          file: true,
          enrollment: {
            include: {
              program: {
                include: {
                  subject: true,
                  tutorProfile: {
                    include: { user: { select: { fullName: true } } },
                  },
                },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 300,
      }),
      this.prisma.assignment.findMany({
        where: { enrollment: courses, submission: { gradedAt: { not: null } } },
        include: {
          submission: true,
          enrollment: { include: { program: true, learner: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
    ]);

    return {
      lessons: bookings.map((item) => ({
        bookingId: item.id,
        date: item.startsAt.toISOString(),
        subject: item.subject?.name ?? null,
        tutorName: item.tutorProfile.user.fullName,
        learnerName: item.learner?.fullName ?? null,
        program: item.programEnrollment?.program.title ?? null,
        recordings: recordingsShared ? item.lesson!.recordings.length : 0,
        journal: tutor
          ? !!item.lesson!.report
          : !!item.lesson!.report?.published,
      })),
      files: links.map((item) => ({
        linkId: item.id,
        name: item.file.name,
        kind: item.kind,
        sizeBytes: item.file.sizeBytes,
        date: item.createdAt.toISOString(),
        program: item.enrollment.program.title,
        subject: item.enrollment.program.subject?.name ?? null,
        tutorName: item.enrollment.program.tutorProfile.user.fullName,
        bookingId: item.bookingId,
      })),
      results: marked.map((item) => ({
        assignmentId: item.id,
        title: item.title,
        kind: item.kind,
        program: item.enrollment.program.title,
        learnerName: item.enrollment.learner.fullName,
        score: item.submission!.score,
        maxScore: item.submission!.maxScore,
        date: item.submission!.gradedAt!.toISOString(),
      })),
    };
  }

  private async mayAttach(
    user: AuthenticatedUser,
    enrollmentId: string,
    input: Attach,
  ) {
    const { enrollment, role } = await this.access.enrollment(
      user,
      enrollmentId,
    );
    this.access.requireActive(enrollment.status);
    const handingIn = input.kind === FileKind.SUBMISSION;
    if (role !== (handingIn ? 'LEARNER' : 'TUTOR')) {
      throw new ForbiddenException('you may not add this file');
    }
    if (input.assignmentId) {
      const work = await this.prisma.assignment.findFirst({
        where: { id: input.assignmentId, enrollmentId },
        include: { submission: true },
      });
      if (!work) throw new NotFoundException('assignment not found');
      if (handingIn && work.submission?.submittedAt) {
        throw new ConflictException('Bài đã nộp.');
      }
      if (handingIn && work.kind === 'TEST' && !work.submission) {
        throw new ConflictException('Bạn cần bắt đầu làm bài trước.');
      }
    } else if (handingIn || input.kind === FileKind.ASSIGNMENT) {
      throw new BadRequestException('assignmentId is required');
    }
    if (
      input.bookingId &&
      !(await this.prisma.booking.count({
        where: { id: input.bookingId, programEnrollmentId: enrollmentId },
      }))
    ) {
      throw new NotFoundException('session not found');
    }
  }

  private async attach(enrollmentId: string, fileId: string, input: Attach) {
    const data = {
      enrollmentId,
      fileId,
      kind: input.kind,
      bookingId: input.bookingId ?? null,
      assignmentId: input.assignmentId ?? null,
    };
    const link =
      (await this.prisma.learningFileLink.findFirst({ where: data })) ??
      (await this.prisma.learningFileLink.create({ data }));
    return { linkId: link.id, fileId };
  }

  /** Files of a test open to a follower only after it has been marked. */
  private async mayRead(role: ProgramRole, assignmentId: string | null) {
    if (!assignmentId || role === 'TUTOR') return;
    const work = await this.prisma.assignment.findUniqueOrThrow({
      where: { id: assignmentId },
      include: { submission: true },
    });
    if (work.kind !== 'TEST' || work.submission?.gradedAt) return;
    if (role === 'FOLLOWER' || !work.submission) {
      throw new ForbiddenException('the test has not been opened');
    }
  }

  private async link(id: string) {
    const link = await this.prisma.learningFileLink.findUnique({
      where: { id },
      include: { file: true },
    });
    if (!link) throw new NotFoundException('file not found');
    return link;
  }
}
