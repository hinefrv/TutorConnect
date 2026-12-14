/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
// Phase 5: a course from offer to the last dong, its coursework and who may see
// what, against a real PostgreSQL.
//
//   E2E_DATABASE_URL=postgresql://.../tutor_booking_test npm run test:e2e
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  BookingStatus,
  PaymentStatus,
  PayoutStatus,
  PrismaClient,
  TutorVerificationStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcrypt';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import request from 'supertest';
import { App } from 'supertest/types';

const databaseUrl = process.env.E2E_DATABASE_URL ?? '';
const usable = /\/[^/?]*test[^/?]*(\?|$)/.test(databaseUrl);
const suite = usable ? describe : describe.skip;

const PASSWORD = 'Test@123456';
const run = Date.now();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const PRICE = 5_000_000; // does not divide evenly by 24
const PDF = Buffer.from('%PDF-1.4\n% e2e\n');

suite('long-term learning (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  let storage: string;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let program: string;
  let course: string;
  let pastOffset = 0;

  const http = () => request(app.getHttpServer());
  const as = (who: string) => {
    const auth = <T extends request.Test>(test: T) =>
      test.set('authorization', `Bearer ${tokens[who]}`);
    return {
      get: (path: string) => auth(http().get(path)),
      del: (path: string) => auth(http().delete(path)),
      post: (path: string, body: object = {}) =>
        auth(http().post(path)).send(body),
      put: (path: string, body: object = {}) =>
        auth(http().put(path)).send(body),
      patch: (path: string, body: object = {}) =>
        auth(http().patch(path)).send(body),
      upload: (path: string, fields: Record<string, string>, content = PDF) => {
        const call = auth(http().post(path));
        for (const [key, value] of Object.entries(fields)) {
          void call.field(key, value);
        }
        return call.attach('file', content, {
          filename: 'tai-lieu.pdf',
          contentType: 'application/pdf',
        });
      },
    };
  };
  const detail = async (who: string, id = course) =>
    (await as(who).get(`/enrollments/${id}`).expect(200)).body;
  const statuses = (responses: Array<{ status: number }>) =>
    responses.map((item) => item.status).sort();

  async function createUser(who: string, role: UserRole) {
    const email = `${who}.${run}@course.test`;
    const user = await prisma.user.create({
      data: {
        email,
        fullName: `E2E ${who}`,
        role,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
        passwordHash: await bcrypt.hash(PASSWORD, 10),
      },
    });
    ids[who] = user.id;
    const response = await http()
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(201);
    tokens[who] = response.body.accessToken;
  }

  const offer = (overrides: object = {}) => ({
    title: 'Toán 9 trong 12 tuần',
    description: 'Ôn thi vào lớp 10',
    objectives: 'Đạt 8 điểm trở lên',
    sessionCount: 24,
    sessionMinutes: 90,
    price: PRICE,
    weekdays: [2, 5],
    startTime: '19:00',
    startDate: new Date(Date.now() + 3 * DAY).toISOString().slice(0, 10),
    outline: [
      { stage: 'Giai đoạn 1', title: 'Phương trình bậc hai' },
      { stage: 'Giai đoạn 2', title: 'Đường tròn' },
    ],
    ...overrides,
  });

  const sessions = async () =>
    prisma.booking.findMany({
      where: { programEnrollmentId: course },
      include: { payment: true },
      orderBy: { createdAt: 'asc' },
    });
  const open = async () =>
    (await sessions()).filter((item) => item.status === 'CONFIRMED');
  const wallet = async () =>
    Number(
      (
        await prisma.tutorWallet.findUnique({
          where: { tutorProfileId: ids.profile },
        })
      )?.availableBalance ?? 0,
    );

  /** Moves a session in time, as if the calendar had run on. */
  async function moveTo(bookingId: string, startsAt: Date) {
    const endsAt = new Date(startsAt.getTime() + 1.5 * HOUR);
    const booking = await prisma.booking.update({
      where: { id: bookingId },
      data: { startsAt, endsAt },
    });
    await prisma.availabilitySlot.update({
      where: { id: booking.availabilitySlotId },
      data: { startsAt, endsAt },
    });
  }
  const movePast = (bookingId: string) =>
    moveTo(bookingId, new Date(Date.now() - (++pastOffset + 1) * 2 * HOUR));

  beforeAll(async () => {
    storage = mkdtempSync(join(tmpdir(), 'tc-course-'));
    process.env.DATABASE_URL = databaseUrl;
    process.env.PRIVATE_STORAGE_DIR = storage;
    process.env.ANTHROPIC_API_KEY = 'test-key';
    process.env.ANTHROPIC_BASE_URL = 'http://127.0.0.1:1'; // never the real API
    process.env.TRANSCRIPTION_WORKER = 'off';
    process.env.SUMMARY_WORKER = 'off';
    /* eslint-disable-next-line @typescript-eslint/no-require-imports */
    const { AppModule } = require('../src/app.module');
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl }),
    });
    await prisma.systemSetting.deleteMany({});

    for (const who of ['learner', 'other', 'parent', 'stranger']) {
      await createUser(who, UserRole.STUDENT);
    }
    await createUser('tutor', UserRole.TUTOR);
    await createUser('rival', UserRole.TUTOR);
    await createUser('admin', UserRole.ADMIN);
    for (const who of ['tutor', 'rival']) {
      ids[who === 'tutor' ? 'profile' : 'rivalProfile'] = (
        await prisma.tutorProfile.create({
          data: {
            userId: ids[who],
            hourlyRate: 200000,
            verificationStatus: TutorVerificationStatus.APPROVED,
          },
        })
      ).id;
    }
  }, 90_000);

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
    if (storage) rmSync(storage, { recursive: true, force: true });
  });

  it('lets only a verified tutor offer a program, and only once published', async () => {
    await as('learner').post('/programs', offer()).expect(403);
    await as('tutor')
      .post('/programs', offer({ price: 100 }))
      .expect(400);
    program = (await as('tutor').post('/programs', offer()).expect(201)).body
      .id;
    await as('learner').post(`/programs/${program}/register`).expect(404);
    await as('rival').post(`/programs/${program}/publish`).expect(404);
    await as('tutor').post(`/programs/${program}/publish`).expect(200);
    const offers = (await as('learner').get('/programs/offers').expect(200))
      .body;
    expect(offers.map((item: any) => item.id)).toContain(program);
  });

  it('registers once and charges once, however often it is asked', async () => {
    const first = await as('learner')
      .post(`/programs/${program}/register`)
      .expect(201);
    const again = await as('learner')
      .post(`/programs/${program}/register`)
      .expect(201);
    course = first.body.id;
    expect(again.body.id).toBe(course);

    await as('stranger').post(`/enrollments/${course}/pay`).expect(404);
    await as('stranger').get(`/enrollments/${course}`).expect(403);

    // A free slot of the tutor at the time of the first lesson gets closed.
    const paid = await Promise.all([
      as('learner').post(`/enrollments/${course}/pay`),
      as('learner').post(`/enrollments/${course}/pay`),
    ]);
    expect(statuses(paid)).toEqual([200, 200]);

    const booked = await sessions();
    expect(booked).toHaveLength(24);
    expect(
      booked.every(
        (item) =>
          item.payment?.status === PaymentStatus.PAID &&
          item.payment.payoutStatus === PayoutStatus.HELD,
      ),
    ).toBe(true);
    expect(
      booked.reduce((sum, item) => sum + Number(item.payment!.amount), 0),
    ).toBe(PRICE);
    expect(await wallet()).toBe(0);
  });

  it('charges nothing when the timetable clashes', async () => {
    const theirs = (
      await as('other').post(`/programs/${program}/register`).expect(201)
    ).body.id;
    await as('other').post(`/enrollments/${theirs}/pay`).expect(409);
    const row = await prisma.programEnrollment.findUniqueOrThrow({
      where: { id: theirs },
      include: { bookings: true },
    });
    expect(row.status).toBe('REGISTERED');
    expect(row.bookings).toHaveLength(0);

    // Editing the offer lapses what was not yet paid, and only that.
    await as('tutor').put(`/programs/${program}`, offer()).expect(200);
    const after = await prisma.programEnrollment.findMany({
      where: { programId: program },
    });
    expect(after.find((item) => item.id === theirs)?.status).toBe('CANCELLED');
    expect(after.find((item) => item.id === course)?.status).toBe('ACTIVE');
  });

  it('keeps a learning path with its history, and coverage apart from mastery', async () => {
    await as('learner')
      .patch(`/enrollments/${course}/plan`, { assessment: 'Giỏi' })
      .expect(403);
    await as('learner')
      .patch(`/enrollments/${course}/plan`, { goals: 'Đỗ chuyên Toán' })
      .expect(200);
    await as('tutor')
      .patch(`/enrollments/${course}/plan`, { assessment: 'Yếu hình học' })
      .expect(200);

    const before = await detail('tutor');
    expect(before.topics).toHaveLength(2);
    ids.topic = before.topics[0].id;
    ids.session = before.sessions[0].bookingId;
    await as('tutor')
      .put(`/enrollments/${course}/sessions/${ids.session}/topics`, {
        topicIds: [ids.topic],
      })
      .expect(200);
    await as('learner')
      .patch(`/enrollments/${course}/topics/${ids.topic}`, {
        status: 'COVERED',
      })
      .expect(403);
    const after = (
      await as('tutor')
        .patch(`/enrollments/${course}/topics/${ids.topic}`, {
          status: 'COVERED',
        })
        .expect(200)
    ).body;
    expect(after.stats.topicsCovered).toBe(1);
    expect(after.topics[0].result).toBeNull();
    expect(after.changes.length).toBeGreaterThanOrEqual(3);
    expect(after.sessions[0].topicIds).toEqual([ids.topic]);
  });

  it('runs a timed test: sealed until started, marked once, key after marking', async () => {
    const question = async (body: object) =>
      (await as('tutor').post('/questions', body).expect(201)).body.id;
    await as('tutor')
      .post('/questions', {
        type: 'CHOICE',
        prompt: 'Thiếu đáp án',
        options: ['a', 'b'],
        points: 1,
      })
      .expect(400);
    const choice = await question({
      type: 'CHOICE',
      prompt: '2 + 2 = ?',
      options: ['3', '4'],
      answer: 1,
      points: 4,
    });
    const essay = await question({
      type: 'ESSAY',
      prompt: 'Chứng minh',
      points: 6,
    });
    await as('rival')
      .post(`/enrollments/${course}/assignments`, {
        kind: 'HOMEWORK',
        title: 'Chen ngang',
      })
      .expect(403);
    const test = (
      await as('tutor')
        .post(`/enrollments/${course}/assignments`, {
          kind: 'TEST',
          title: 'Kiểm tra chương 1',
          topicId: ids.topic,
          timeLimitMinutes: 30,
          questionIds: [choice, essay],
        })
        .expect(201)
    ).body.id;
    ids.test = test;

    const sealed = (await as('learner').get(`/assignments/${test}`).expect(200))
      .body;
    expect(sealed.items).toEqual([]);
    expect(sealed.questionCount).toBe(2);
    await as('learner').post(`/assignments/${test}/submit`).expect(409);
    await as('tutor').post(`/assignments/${test}/start`).expect(403);
    await as('stranger').get(`/assignments/${test}`).expect(403);

    const started = (
      await as('learner').post(`/assignments/${test}/start`).expect(200)
    ).body;
    expect(started.items).toHaveLength(2);
    expect(started.items.every((item: any) => item.answer === null)).toBe(true);
    const restarted = (
      await as('learner').post(`/assignments/${test}/start`).expect(200)
    ).body;
    expect(restarted.endsAt).toBe(started.endsAt);

    const answers = { [choice]: 1, [essay]: 'Vì vậy...', nonsense: 9 };
    const sent = await Promise.all([
      as('learner').post(`/assignments/${test}/submit`, { answers }),
      as('learner').post(`/assignments/${test}/submit`, { answers }),
    ]);
    expect(sent.map((item) => item.status)).toContain(200);
    await as('learner')
      .put(`/assignments/${test}/answers`, { answers })
      .expect(409);
    const waiting = (await as('learner').get(`/assignments/${test}`)).body;
    expect(waiting.submission.gradedAt).toBeNull();
    expect(waiting.submission.score).toBeNull();
    expect(Object.keys(waiting.submission.answers)).toHaveLength(2);

    await as('learner')
      .put(`/assignments/${test}/grade`, { scores: { [essay]: 6 } })
      .expect(403);
    await as('tutor').put(`/assignments/${test}/grade`, {}).expect(400);
    await as('tutor')
      .put(`/assignments/${test}/grade`, { scores: { [essay]: 7 } })
      .expect(400);
    await as('tutor')
      .put(`/assignments/${test}/grade`, {
        scores: { [essay]: 3 },
        feedback: 'Trình bày lại bước 2',
      })
      .expect(200);
    const marked = (await as('learner').get(`/assignments/${test}`)).body;
    expect(marked.submission).toMatchObject({ score: 7, maxScore: 10 });
    expect(marked.items[0].answer).toBe(1);
    const path = await detail('learner');
    expect(path.topics[0].result).toEqual({ percent: 70, count: 1 });
    expect(path.stats.averagePercent).toBe(70);
    await as('tutor').del(`/assignments/${test}`).expect(409);
    ids.choice = choice;
  });

  it('closes a test when the time is up, keeping what was saved', async () => {
    const test = (
      await as('tutor')
        .post(`/enrollments/${course}/assignments`, {
          kind: 'TEST',
          title: 'Kiểm tra 15 phút',
          timeLimitMinutes: 15,
          questionIds: [ids.choice],
        })
        .expect(201)
    ).body.id;
    await as('learner').post(`/assignments/${test}/start`).expect(200);
    await as('learner')
      .put(`/assignments/${test}/answers`, { answers: { [ids.choice]: 0 } })
      .expect(200);
    await prisma.submission.update({
      where: { assignmentId: test },
      data: { startedAt: new Date(Date.now() - HOUR) },
    });
    await as('learner')
      .put(`/assignments/${test}/answers`, { answers: { [ids.choice]: 1 } })
      .expect(409);
    const closed = (await as('learner').get(`/assignments/${test}`)).body;
    expect(closed.submission.submittedAt).not.toBeNull();
    expect(closed.submission.score).toBe(0);
  });

  it('shares files by reference and keeps lesson plans with the tutor', async () => {
    const path = `/enrollments/${course}/files`;
    const material = (
      await as('tutor').upload(path, { kind: 'MATERIAL' }).expect(201)
    ).body;
    const plan = (
      await as('tutor').upload(path, { kind: 'LESSON_PLAN' }).expect(201)
    ).body;
    expect(plan.fileId).toBe(material.fileId);
    expect(
      await prisma.learningFile.count({ where: { ownerId: ids.tutor } }),
    ).toBe(1);
    await as('learner').upload(path, { kind: 'MATERIAL' }).expect(403);
    await as('stranger').upload(path, { kind: 'MATERIAL' }).expect(403);
    await as('tutor')
      .upload(path, { kind: 'MATERIAL' }, Buffer.from('<script>'))
      .expect(400);

    const file = await as('learner')
      .get(`/learning-files/${material.linkId}`)
      .expect(200);
    expect(file.headers['content-disposition']).toContain('attachment');
    await as('learner').get(`/learning-files/${plan.linkId}`).expect(403);
    await as('stranger').get(`/learning-files/${material.linkId}`).expect(403);
    await as('admin').get(`/learning-files/${material.linkId}`).expect(403);
    expect(
      (await detail('learner')).files.map((item: any) => item.kind),
    ).toEqual(['MATERIAL']);
    await as('learner').del(`/learning-files/${material.linkId}`).expect(403);

    const homework = (
      await as('tutor')
        .post(`/enrollments/${course}/assignments`, {
          kind: 'HOMEWORK',
          title: 'Bài tập buổi 1',
          bookingId: ids.session,
        })
        .expect(201)
    ).body.id;
    await as('learner')
      .upload(path, { kind: 'SUBMISSION', assignmentId: homework })
      .expect(201);
    await as('learner')
      .post(`/assignments/${homework}/submit`, { text: 'Em gửi bài' })
      .expect(200);
    await as('learner')
      .upload(path, { kind: 'SUBMISSION', assignmentId: homework })
      .expect(409);
    await as('tutor')
      .put(`/assignments/${homework}/grade`, { score: 8 })
      .expect(200);

    const library = (await as('learner').get('/library').expect(200)).body;
    expect(library.files.map((item: any) => item.kind).sort()).toEqual([
      'MATERIAL',
      'SUBMISSION',
    ]);
    expect(library.results.length).toBeGreaterThanOrEqual(3);
  });

  it('lets a follower watch, without money, answers or changes', async () => {
    const learner = await prisma.learnerProfile.findUniqueOrThrow({
      where: { userId: ids.learner },
    });
    ids.learnerProfile = learner.id;
    await prisma.accessGrant.create({
      data: { learnerId: learner.id, userId: ids.parent, level: 'VIEW' },
    });
    const seen = await detail('parent');
    expect(seen.role).toBe('FOLLOWER');
    expect(seen.money).toBeNull();
    expect(seen.canPay).toBe(false);
    const mine = (
      await as('parent')
        .get(`/programs/mine?learnerId=${learner.id}`)
        .expect(200)
    ).body;
    expect(mine.enrollments[0].price).toBeNull();

    await as('parent').post(`/assignments/${ids.test}/start`).expect(403);
    await as('parent').post(`/assignments/${ids.test}/submit`).expect(403);
    await as('parent')
      .patch(`/enrollments/${course}/plan`, { goals: 'x' })
      .expect(403);
    await as('parent')
      .post(`/enrollments/${course}/cancel`, { reason: 'Không muốn học' })
      .expect(403);
    await as('parent')
      .upload(`/enrollments/${course}/files`, { kind: 'MATERIAL' })
      .expect(403);

    await prisma.accessGrant.updateMany({
      where: { userId: ids.parent },
      data: { revokedAt: new Date() },
    });
    await as('parent').get(`/enrollments/${course}`).expect(403);
  });

  it('pays the tutor once per lesson, even when completed twice at once', async () => {
    const [first, second, third] = await open();
    for (const booking of [first, second, third]) {
      await movePast(booking.id);
    }
    const done = await Promise.all([
      as('tutor').patch(`/bookings/${first.id}/complete`),
      as('tutor').patch(`/bookings/${first.id}/complete`),
    ]);
    expect(statuses(done)).toEqual([200, 400]);
    await as('tutor').patch(`/bookings/${second.id}/complete`).expect(200);
    await as('tutor').patch(`/bookings/${third.id}/complete`).expect(200);
    const earned = [first, second, third].reduce(
      (sum, item) => sum + Number(item.payment!.tutorPayoutAmount),
      0,
    );
    expect(await wallet()).toBeCloseTo(earned, 2);
  });

  it('handles late cancellations and make-up lessons', async () => {
    const [late, moved] = await open();
    await as('learner')
      .post(`/program-sessions/${moved.id}/reschedule`, {
        startsAt: new Date(Date.now() + 400 * DAY).toISOString(),
      })
      .expect(404);
    await as('tutor')
      .post(`/program-sessions/${moved.id}/reschedule`, {
        startsAt: (await open())[2].startsAt.toISOString(),
      })
      .expect(409);
    await as('tutor')
      .post(`/program-sessions/${moved.id}/reschedule`, {
        startsAt: new Date(Date.now() + 400 * DAY).toISOString(),
      })
      .expect(200);

    const before = await wallet();
    // Both now start in two and four hours: inside the notice period.
    await moveTo(late.id, new Date(Date.now() + 2 * HOUR));
    await moveTo(moved.id, new Date(Date.now() + 4 * HOUR));

    const twice = await Promise.all([
      as('learner').patch(`/bookings/${late.id}/cancel`, { reason: 'Ốm' }),
      as('learner').patch(`/bookings/${late.id}/cancel`, { reason: 'Ốm' }),
    ]);
    expect(statuses(twice)).toEqual([200, 400]);
    expect(await wallet()).toBeCloseTo(
      before + Number(late.payment!.tutorPayoutAmount),
      2,
    );
    // The tutor had moved this one, so dropping it costs nothing.
    await as('learner')
      .patch(`/bookings/${moved.id}/cancel`, { reason: 'Không đi được' })
      .expect(200);
    const view = await detail('learner');
    expect(view.stats).toMatchObject({
      completed: 3,
      forfeited: 1,
      refunded: 1,
      upcoming: 19,
    });
  });

  it('refunds a single lesson once, however many admins click', async () => {
    const [booking] = await open();
    const refunds = await Promise.all([
      as('admin').patch(`/admin/payments/${booking.payment!.id}/refund`, {
        reason: 'Gia sư vắng mặt',
      }),
      as('admin').patch(`/admin/payments/${booking.payment!.id}/refund`, {
        reason: 'Gia sư vắng mặt',
      }),
    ]);
    expect(refunds.filter((item) => item.status === 200)).toHaveLength(1);
  });

  it('ends a course with every dong accounted for', async () => {
    const ending = await Promise.all([
      as('learner').post(`/enrollments/${course}/cancel`, {
        reason: 'Chuyển nhà đi xa',
      }),
      as('learner').post(`/enrollments/${course}/cancel`, {
        reason: 'Chuyển nhà đi xa',
      }),
    ]);
    expect(statuses(ending)).toEqual([200, 409]);

    const rows = await sessions();
    expect(
      rows.filter((item) => item.status === BookingStatus.CONFIRMED),
    ).toHaveLength(0);
    const view = await detail('learner');
    expect(view.money.paid + view.money.refunded).toBe(PRICE);
    const released = rows
      .filter((item) => item.payment?.payoutStatus === PayoutStatus.RELEASED)
      .reduce((sum, item) => sum + Number(item.payment!.tutorPayoutAmount), 0);
    expect(await wallet()).toBeCloseTo(released, 2);
    expect(
      rows.filter((item) => item.payment?.payoutStatus === PayoutStatus.HELD),
    ).toHaveLength(0);
    await as('tutor')
      .post(`/enrollments/${course}/assignments`, {
        kind: 'HOMEWORK',
        title: 'Sau khi huỷ',
      })
      .expect(403);
  });

  it('gives admins operations and money, not the learning content', async () => {
    await as('learner')
      .post(`/enrollments/${course}/disputes`, {
        message: 'Tôi muốn xem lại buổi bị tính phí',
      })
      .expect(201);
    await as('learner').get('/admin/programs').expect(403);
    await as('admin').get(`/enrollments/${course}`).expect(403);
    await as('admin').get(`/assignments/${ids.test}`).expect(403);

    const body = (await as('admin').get('/admin/programs').expect(200)).body;
    const row = body.enrollments.find((item: any) => item.id === course);
    expect(row.paid + row.refunded).toBe(PRICE);
    expect(row.held).toBe(0);
    expect(body.stats.completionRate).not.toBeNull();
    expect(JSON.stringify(body)).not.toContain('Trình bày lại bước 2');
    expect(
      await prisma.adminAuditLog.count({
        where: { actorId: ids.admin, action: 'PROGRAMS_VIEWED' },
      }),
    ).toBeGreaterThan(0);

    const dispute = body.disputes.find(
      (item: any) => item.enrollmentId === course,
    );
    await as('admin')
      .post(`/admin/programs/disputes/${dispute.id}/resolve`, {
        reason: 'Buổi đó được huỷ sát giờ theo chính sách',
      })
      .expect(200);
    expect((await detail('learner')).disputes[0].resolution).toContain(
      'sát giờ',
    );

    const name = `Môn e2e ${run}`;
    await as('admin').post('/admin/programs/subjects', { name }).expect(201);
    await as('admin').post('/admin/programs/subjects', { name }).expect(409);
    await as('admin')
      .patch('/admin/programs/policy', { cancelNoticeHours: 12 })
      .expect(200);
    await as('admin')
      .post(`/admin/programs/${program}/archive`, {
        reason: 'Nội dung không còn phù hợp',
      })
      .expect(200);
    await as('other').post(`/programs/${program}/register`).expect(404);
  });
});
