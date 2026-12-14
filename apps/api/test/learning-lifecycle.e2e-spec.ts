/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call */
// Visitor -> Member -> Student over the real HTTP API and a real PostgreSQL.
//
//   E2E_DATABASE_URL=postgresql://.../tutor_booking_test npm run test:e2e
//
// The database must already be migrated. The suite writes to it, so it refuses
// to run unless the database name contains "test".
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  PrismaClient,
  SubjectLevel,
  TeachingMode,
  TutorVerificationStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types';

const databaseUrl = process.env.E2E_DATABASE_URL ?? '';
const usable = /\/[^/?]*test[^/?]*(\?|$)/.test(databaseUrl);
const suite = usable ? describe : describe.skip;

const PASSWORD = 'Test@123456';
const run = Date.now();
const HOUR = 3_600_000;

suite('learning lifecycle (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  const tokens: Record<string, string> = {};
  const tutors: Record<
    string,
    { profileId: string; userId: string; slots: string[] }
  > = {};
  let subjectId: string;

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({
    get: (path: string) =>
      http().get(path).set('authorization', `Bearer ${tokens[who]}`),
    post: (path: string, body: object = {}) =>
      http()
        .post(path)
        .set('authorization', `Bearer ${tokens[who]}`)
        .send(body),
    patch: (path: string, body: object = {}) =>
      http()
        .patch(path)
        .set('authorization', `Bearer ${tokens[who]}`)
        .send(body),
  });
  const email = (who: string) => `${who}.${run}@e2e.test`;

  async function login(who: string) {
    const response = await http()
      .post('/auth/login')
      .send({ email: email(who), password: PASSWORD })
      .expect(201);
    tokens[who] = response.body.accessToken;
  }

  async function createUser(who: string, role: UserRole) {
    return prisma.user.create({
      data: {
        email: email(who),
        fullName: `E2E ${who}`,
        role,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
        passwordHash: await bcrypt.hash(PASSWORD, 10),
      },
    });
  }

  async function createTutor(who: string, offsetDays: number) {
    const user = await createUser(who, UserRole.TUTOR);
    const profile = await prisma.tutorProfile.create({
      data: {
        userId: user.id,
        hourlyRate: 200000,
        teachingMode: TeachingMode.ONLINE,
        verificationStatus: TutorVerificationStatus.APPROVED,
        subjects: { create: { subjectId, level: SubjectLevel.BASIC } },
      },
    });
    const slots: string[] = [];
    for (let index = 0; index < 6; index += 1) {
      const startsAt = new Date(
        Date.now() + (offsetDays * 24 + index * 3) * HOUR,
      );
      const slot = await prisma.availabilitySlot.create({
        data: {
          tutorProfileId: profile.id,
          startsAt,
          endsAt: new Date(startsAt.getTime() + HOUR),
        },
      });
      slots.push(slot.id);
    }
    tutors[who] = { profileId: profile.id, userId: user.id, slots };
    await login(who);
  }

  const book = (who: string, tutor: string, slot: number, extra = {}) =>
    as(who).post('/bookings', {
      availabilitySlotId: tutors[tutor].slots[slot],
      ...extra,
    });
  const me = async (who: string) =>
    (await as(who).get('/learning/me').expect(200)).body;

  beforeAll(async () => {
    process.env.DATABASE_URL = databaseUrl;
    // Required here, not imported at the top, so the app sees the test database.
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { AppModule } =
      require('../src/app.module') as typeof import('../src/app.module');
    const { RateLimitGuard } =
      require('../src/common/guards/rate-limit.guard') as typeof import('../src/common/guards/rate-limit.guard');
    /* eslint-enable @typescript-eslint/no-require-imports */
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideGuard(RateLimitGuard)
      .useValue({ canActivate: () => true })
      .compile();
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
    subjectId = (
      await prisma.subject.create({
        data: { name: `E2E ${run}`, slug: `e2e-${run}` },
      })
    ).id;
    await createTutor('math', 2);
    await createTutor('english', 9);
    await createUser('admin', UserRole.ADMIN);
    await login('admin');
    await createUser('parent', UserRole.STUDENT);
    await login('parent');
  }, 60_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    await app?.close();
  });

  it('keeps a visitor out of the workspace', async () => {
    await http().get('/learning/me').expect(401);
    await http().get('/learning/overview').expect(401);
  });

  it('starts a new registration as a member without a workspace', async () => {
    const registered = await http()
      .post('/auth/register')
      .send({
        email: email('member'),
        password: PASSWORD,
        fullName: 'E2E member',
        role: 'STUDENT',
      })
      .expect(201);
    await http()
      .post('/auth/verify-email')
      .send({
        email: email('member'),
        token: registered.body.verificationCode,
      })
      .expect(201);
    await login('member');

    expect(await me('member')).toMatchObject({
      stage: 'MEMBER',
      workspaceUnlocked: false,
      learners: [],
    });
  });

  it('does not open the workspace for an invalid request', async () => {
    await book('member', 'math', 0, {
      subjectId: '00000000-0000-4000-8000-000000000000',
    }).expect(400);
    await book('math', 'english', 0).expect(403);

    expect((await me('member')).workspaceUnlocked).toBe(false);
  });

  let firstBooking: string;

  it('opens the workspace on the first valid request', async () => {
    firstBooking = (await book('member', 'math', 0, { subjectId }).expect(201))
      .body.id;

    expect(await me('member')).toMatchObject({
      stage: 'ENROLLING',
      workspaceUnlocked: true,
    });
  });

  it('shows a declined request and keeps the history', async () => {
    await as('math').patch(`/bookings/${firstBooking}/cancel`).expect(200);

    const overview = (await as('member').get('/learning/overview')).body;
    expect(overview.enrollments[0].status).toBe('DECLINED');
    expect(overview.bookings[0].cancelledBy).toBe('TUTOR');
    expect(overview).toMatchObject({
      stage: 'MEMBER',
      workspaceUnlocked: true,
    });
  });

  let paidBooking: string;

  it('becomes a student after confirmation and payment', async () => {
    paidBooking = (await book('member', 'math', 1).expect(201)).body.id;
    await as('math').patch(`/bookings/${paidBooking}/confirm`).expect(200);
    expect((await me('member')).stage).toBe('ENROLLING');

    const payment = await as('member')
      .post('/payments', { bookingId: paidBooking, provider: 'MOCK' })
      .expect(201);
    await as('member')
      .patch(`/payments/${payment.body.id}/mock-confirm`)
      .expect(200);

    expect((await me('member')).stage).toBe('STUDENT');
  });

  it('keeps the workspace after logging in again', async () => {
    delete tokens.member;
    await login('member');
    expect(await me('member')).toMatchObject({
      stage: 'STUDENT',
      workspaceUnlocked: true,
    });
  });

  it('enrolls with a second tutor in the same account', async () => {
    const booking = await book('member', 'english', 0).expect(201);
    const overview = (await as('member').get('/learning/overview')).body;

    expect(overview.enrollments).toHaveLength(2);
    expect(overview.learners).toHaveLength(1);

    // The learner withdraws this one.
    await as('member').patch(`/bookings/${booking.body.id}/cancel`).expect(200);
    const statuses = (
      await as('member').get('/learning/overview')
    ).body.enrollments.map((item: { status: string }) => item.status);
    expect(statuses.sort()).toEqual(['ACTIVE', 'CANCELLED']);
  });

  it('lets each tutor see only their own students', async () => {
    const mine = (await as('math').get('/teaching/students').expect(200)).body;
    expect(mine).toHaveLength(1);
    expect(mine[0].status).toBe('ACTIVE');

    await as('member').get('/teaching/students').expect(403);
    await as('english').get(`/bookings/${paidBooking}`).expect(403);
  });

  it('shows a follower lessons but no money, and nothing after revoking', async () => {
    const learner = (await me('member')).learners[0];
    await as('parent')
      .get(`/learning/overview?learnerId=${learner.id}`)
      .expect(403);
    await as('parent').get(`/bookings/${paidBooking}`).expect(403);

    const parent = await prisma.user.findUniqueOrThrow({
      where: { email: email('parent') },
    });
    const grant = await prisma.accessGrant.create({
      data: { learnerId: learner.id, userId: parent.id, level: 'VIEW' },
    });

    const overview = (
      await as('parent')
        .get(`/learning/overview?learnerId=${learner.id}`)
        .expect(200)
    ).body;
    expect(overview.capabilities).toEqual(['lessons:view']);
    expect(
      overview.bookings.every((item: { payment: unknown }) => !item.payment),
    ).toBe(true);
    const lesson = (await as('parent').get(`/bookings/${paidBooking}`)).body;
    expect(lesson).toMatchObject({ viewer: 'OBSERVER', payment: null });
    await as('parent').patch(`/bookings/${paidBooking}/cancel`).expect(403);

    await prisma.accessGrant.update({
      where: { id: grant.id },
      data: { revokedAt: new Date() },
    });
    await as('parent').get(`/bookings/${paidBooking}`).expect(403);
  });

  it('restricts the admin tools to admins', async () => {
    await as('member').get('/admin/enrollments').expect(403);
    await as('math')
      .patch(`/admin/bookings/${paidBooking}/cancel`, { reason: 'x' })
      .expect(403);

    const users = (
      await as('admin')
        .get(`/admin/users?q=${encodeURIComponent(email('member'))}`)
        .expect(200)
    ).body.items;
    expect(
      users.find((user: { email: string }) => user.email === email('member'))
        .lifecycleStage,
    ).toBe('STUDENT');
    const summary = (await as('admin').get('/admin/summary').expect(200)).body;
    expect(summary.lifecycle.STUDENT).toBeGreaterThanOrEqual(1);
    const enrollments = (await as('admin').get('/admin/enrollments')).body;
    expect(enrollments.length).toBeGreaterThanOrEqual(2);
  });

  it('refunds and audits an admin cancellation', async () => {
    await as('admin')
      .patch(`/admin/bookings/${paidBooking}/cancel`, {})
      .expect(400);
    const cancelled = await as('admin')
      .patch(`/admin/bookings/${paidBooking}/cancel`, {
        reason: 'Gia sư báo nghỉ',
      })
      .expect(200);

    expect(cancelled.body).toMatchObject({
      status: 'CANCELLED',
      cancelledBy: 'ADMIN',
      payment: { status: 'REFUNDED' },
    });
    const logs = (
      await as('admin').get('/admin/audit-logs?changesOnly=true&pageSize=100')
    ).body.items;
    expect(
      logs.some(
        (log: { action: string; resourceId: string }) =>
          log.action === 'BOOKING_CANCELLED_BY_ADMIN' &&
          log.resourceId === paidBooking,
      ),
    ).toBe(true);
  });

  it('counts a finished learner as alumni', async () => {
    const booking = (await book('member', 'math', 2).expect(201)).body.id;
    await as('math').patch(`/bookings/${booking}/confirm`).expect(200);
    const payment = await as('member')
      .post('/payments', { bookingId: booking, provider: 'MOCK' })
      .expect(201);
    await as('member')
      .patch(`/payments/${payment.body.id}/mock-confirm`)
      .expect(200);
    await prisma.booking.update({
      where: { id: booking },
      data: {
        startsAt: new Date(Date.now() - 2 * HOUR),
        endsAt: new Date(Date.now() - HOUR),
      },
    });
    await as('math').patch(`/bookings/${booking}/complete`).expect(200);

    expect((await me('member')).stage).toBe('ALUMNI');
  });

  it('cuts off a suspended account and restores it', async () => {
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: email('member') },
    });
    await as('admin')
      .patch(`/admin/users/${user.id}/suspend`, { reason: 'e2e' })
      .expect(200);
    await as('member').get('/learning/me').expect(403);

    await as('admin').patch(`/admin/users/${user.id}/unsuspend`).expect(200);
    await login('member');
    expect((await me('member')).workspaceUnlocked).toBe(true);
  });
});
