/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
// Phase 7: the administration of the platform, and who is kept out of it.
//
//   E2E_DATABASE_URL=postgresql://.../tutor_booking_test npm run test:e2e
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PrismaClient, UserRole, UserStatus } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcrypt';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import request from 'supertest';
import { App } from 'supertest/types';
import { RateLimitGuard } from '../src/common/guards/rate-limit.guard';

const databaseUrl = process.env.E2E_DATABASE_URL ?? '';
const usable = /\/[^/?]*test[^/?]*(\?|$)/.test(databaseUrl);
const suite = usable ? describe : describe.skip;

const PASSWORD = 'Test@123456';
const run = Date.now();
jest.setTimeout(60_000);

suite('administration (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  let storage: string;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const as = (who: string | null) => {
    const auth = <T extends request.Test>(test: T) =>
      who ? test.set('authorization', `Bearer ${tokens[who]}`) : test;
    return {
      get: (path: string) => auth(http().get(`/api/v1${path}`)),
      post: (path: string, body: object = {}) =>
        auth(http().post(`/api/v1${path}`)).send(body),
      put: (path: string, body: object = {}) =>
        auth(http().put(`/api/v1${path}`)).send(body),
      patch: (path: string, body: object = {}) =>
        auth(http().patch(`/api/v1${path}`)).send(body),
    };
  };

  async function createUser(who: string, role: UserRole) {
    const email = `${who}.${run}@admin7.test`;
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
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD })
      .expect(201);
    tokens[who] = response.body.accessToken;
  }

  beforeAll(async () => {
    storage = mkdtempSync(join(tmpdir(), 'tc-admin-'));
    process.env.DATABASE_URL = databaseUrl;
    process.env.PRIVATE_STORAGE_DIR = storage;
    process.env.TRANSCRIPTION_WORKER = 'off';
    process.env.SUMMARY_WORKER = 'off';
    process.env.INDEX_WORKER = 'off';
    /* eslint-disable-next-line @typescript-eslint/no-require-imports */
    const { AppModule } = require('../src/app.module');
    const module = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideGuard(RateLimitGuard)
      .useValue({ canActivate: () => true })
      .compile();
    const express = module.createNestApplication<NestExpressApplication>();
    express.setGlobalPrefix('api/v1');
    express.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    app = express;
    await app.init();
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl }),
    });
    await createUser('tutor', UserRole.TUTOR);
    await createUser('other', UserRole.TUTOR);
    await createUser('student', UserRole.STUDENT);
    await createUser('admin', UserRole.ADMIN);
  });

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
    rmSync(storage, { recursive: true, force: true });
  });

  it('is closed to everyone but administrators', async () => {
    const paths = [
      '/admin/users',
      '/admin/payments',
      '/admin/reviews',
      '/admin/audit-logs',
      '/admin/system',
      '/admin/system/events',
      '/admin/system/platform-fee',
    ];
    for (const path of paths) {
      await as(null).get(path).expect(401);
      await as('student').get(path).expect(403);
      await as('tutor').get(path).expect(403);
      await as('admin').get(path).expect(200);
    }
    await as('tutor')
      .post('/admin/system/announcements', {
        audience: 'ALL',
        title: 'x',
        body: 'y',
      })
      .expect(403);
    await as('student')
      .put('/admin/system/platform-fee', { percent: 0 })
      .expect(403);
  });

  it('pages and filters accounts on the server', async () => {
    const found = await as('admin')
      .get(`/admin/users?q=${run}@admin7&pageSize=2&page=2`)
      .expect(200);
    expect(found.body).toMatchObject({ total: 4, page: 2, pageSize: 2 });
    expect(found.body.items).toHaveLength(2);
    const tutors = await as('admin')
      .get(`/admin/users?q=${run}@admin7&role=TUTOR`)
      .expect(200);
    expect(tutors.body.total).toBe(2);
    await prisma.learnerProfile.create({
      data: { managerId: ids.student, fullName: 'Con của phụ huynh' },
    });
    const parents = await as('admin')
      .get(`/admin/users?q=${run}@admin7&segment=PARENT`)
      .expect(200);
    const parentIds = (parents.body as { items: { id: string }[] }).items.map(
      (user) => user.id,
    );
    expect(parentIds).toEqual([ids.student]);
    await as('admin').get('/admin/users?pageSize=1000').expect(400);
    await as('admin').get('/admin/users?segment=EVERYONE').expect(400);
  });

  it('hides and restores a review, keeping the average honest', async () => {
    const profile = await prisma.tutorProfile.create({
      data: { userId: ids.tutor, ratingAvg: 1 },
    });
    const startsAt = new Date(Date.now() - 7_200_000);
    const endsAt = new Date(Date.now() - 3_600_000);
    const slot = await prisma.availabilitySlot.create({
      data: { tutorProfileId: profile.id, startsAt, endsAt, isBooked: true },
    });
    const booking = await prisma.booking.create({
      data: {
        studentId: ids.student,
        tutorProfileId: profile.id,
        availabilitySlotId: slot.id,
        startsAt,
        endsAt,
        status: 'COMPLETED',
      },
    });
    const review = await prisma.review.create({
      data: {
        bookingId: booking.id,
        studentId: ids.student,
        tutorProfileId: profile.id,
        rating: 1,
        comment: `spam ${run}`,
      },
    });
    const rating = async () =>
      Number(
        (
          await prisma.tutorProfile.findUniqueOrThrow({
            where: { id: profile.id },
          })
        ).ratingAvg,
      );

    await as('admin').patch(`/admin/reviews/${review.id}/hide`, {}).expect(400);
    await as('admin')
      .patch(`/admin/reviews/${review.id}/hide`, { reason: 'spam' })
      .expect(200);
    expect(await rating()).toBe(0);
    const publicList = await as(null)
      .get(`/tutors/${profile.id}/reviews`)
      .expect(200);
    expect(publicList.body).toHaveLength(0);
    const hidden = await as('admin')
      .get(`/admin/reviews?visibility=HIDDEN&q=${run}`)
      .expect(200);
    expect(hidden.body.total).toBe(1);
    await as('admin').patch(`/admin/reviews/${review.id}/restore`).expect(200);
    expect(await rating()).toBe(1);
  });

  it('records refused sign-ins without the password or unknown address', async () => {
    await http()
      .post('/api/v1/auth/login')
      .send({ email: `tutor.${run}@admin7.test`, password: 'Wrong@123456' })
      .expect(401);
    const events = await as('admin')
      .get('/admin/system/events?kind=LOGIN_FAILED&pageSize=100')
      .expect(200);
    expect(events.body.items[0]).toMatchObject({
      account: `tutor.${run}@admin7.test`,
      message: 'wrong password',
    });
    expect(JSON.stringify(events.body)).not.toContain('Wrong@123456');
  });

  it('reports system state without secrets or private content', async () => {
    const overview = await as('admin').get('/admin/system').expect(200);
    expect(overview.body.services.database).toBe('ok');
    expect(overview.body.storage.freeDiskBytes).toBeGreaterThan(0);
    expect(JSON.stringify(overview.body)).not.toMatch(/sk-ant|password/i);
  });

  it('sends an announcement to the chosen audience only', async () => {
    const title = `Bảo trì ${run}`;
    await as('admin')
      .post('/admin/system/announcements', {
        audience: 'TUTOR',
        title,
        body: 'Tối nay 22:00.',
      })
      .expect(201);
    const to = async (userId: string) =>
      prisma.notification.count({ where: { userId, title } });
    expect(await to(ids.tutor)).toBe(1);
    expect(await to(ids.student)).toBe(0);
  });

  it('applies a new platform fee and validates its range', async () => {
    await as('admin')
      .put('/admin/system/platform-fee', { percent: 80 })
      .expect(400);
    await as('admin')
      .put('/admin/system/platform-fee', { percent: 10 })
      .expect(200);
    const fee = await as('admin').get('/admin/system/platform-fee').expect(200);
    expect(fee.body).toEqual({ percent: 10 });
    // Other suites expect the default.
    await prisma.systemSetting.delete({ where: { key: 'platformFee' } });
  });
});
