/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
// Phase 4: who may follow a learner, what they see and how access ends,
// against a real PostgreSQL with a stand-in for the speech service.
//
//   E2E_DATABASE_URL=postgresql://.../tutor_booking_test npm run test:e2e
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  BookingStatus,
  PaymentStatus,
  PrismaClient,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcrypt';
import { mkdtempSync, rmSync } from 'fs';
import { createServer, Server } from 'http';
import { AddressInfo } from 'net';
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
const WEBM = Buffer.concat([
  Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
  Buffer.alloc(2000, 7),
]);

const WEBM_SIZE = WEBM.length;

/** A speech service that always hears the same two sentences. */
function fakeSpeech(): Server {
  return createServer((incoming, response) => {
    incoming.resume();
    incoming.on('end', () => {
      const line = (event: object) =>
        response.write(`${JSON.stringify(event)}\n`);
      line({ type: 'meta', duration: 20, model: 'fake' });
      ['hôm nay học phương trình bậc hai', 'bài tập trang mười'].forEach(
        (text, index) =>
          line({
            type: 'segment',
            start: index * 10,
            end: index * 10 + 8,
            text,
            avg_logprob: -0.2,
            no_speech_prob: 0.1,
          }),
      );
      line({ type: 'done', duration: 20, model: 'fake' });
      response.end();
    });
  });
}

suite('family learning access (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  let fake: Server;
  let storage: string;
  let transcriber: any;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const emails: Record<string, string> = {};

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
    };
  };
  const family = async (who: string) =>
    (await as(who).get('/family').expect(200)).body;

  async function createUser(who: string, role: UserRole) {
    const email = `${who}.${run}@family.test`;
    emails[who] = email;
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

  /** A paid lesson that was held, recorded, transcribed and published. */
  async function heldLesson(learner: string) {
    const profile = await prisma.learnerProfile.upsert({
      where: { userId: ids[learner] },
      create: {
        managerId: ids[learner],
        userId: ids[learner],
        fullName: `E2E ${learner}`,
      },
      update: {},
    });
    const startsAt = new Date(Date.now() + 5 * 60_000);
    const endsAt = new Date(startsAt.getTime() + HOUR);
    const slot = await prisma.availabilitySlot.create({
      data: { tutorProfileId: ids.profile, startsAt, endsAt },
    });
    const enrollment = await prisma.enrollment.upsert({
      where: {
        learnerId_tutorProfileId: {
          learnerId: profile.id,
          tutorProfileId: ids.profile,
        },
      },
      create: { learnerId: profile.id, tutorProfileId: ids.profile },
      update: {},
    });
    const booking = await prisma.booking.create({
      data: {
        studentId: ids[learner],
        learnerId: profile.id,
        enrollmentId: enrollment.id,
        tutorProfileId: ids.profile,
        availabilitySlotId: slot.id,
        startsAt,
        endsAt,
        status: BookingStatus.CONFIRMED,
        payment: {
          create: {
            payerId: ids[learner],
            amount: 200000,
            status: PaymentStatus.PAID,
          },
        },
      },
    });
    await as('tutor').post(`/lessons/${booking.id}/start`).expect(200);
    for (const who of ['tutor', learner]) {
      await as(who)
        .put(`/lessons/${booking.id}/consent`, { termsVersion: '2026-12' })
        .expect(200);
    }
    const created = await as('tutor')
      .post(`/lessons/${booking.id}/recordings`, {
        source: 'UPLOAD',
        mimeType: 'audio/webm',
      })
      .expect(201);
    const recording: string = created.body.id;
    await http()
      .put(`/recordings/${recording}/parts/0`)
      .set('authorization', `Bearer ${tokens.tutor}`)
      .set('content-type', 'application/octet-stream')
      .send(WEBM)
      .expect(200);
    await as('tutor')
      .post(`/recordings/${recording}/complete`, { partCount: 1 })
      .expect(200);
    await transcriber.tick();
    for (let i = 0; i < 200 && transcriber.running.size; i += 1) {
      await new Promise((done) => setTimeout(done, 25));
    }
    await as('tutor')
      .put(`/lesson-records/${booking.id}/report`, {
        topics: [{ id: 'new', text: 'Phương trình bậc hai' }],
        homework: 'Câu 1 trang 10',
        tutorComment: 'Cần luyện thêm.',
      })
      .expect(200);
    await as('tutor')
      .post(`/lesson-records/${booking.id}/report/publish`)
      .expect(200);
    await as(learner)
      .put(`/lesson-records/${booking.id}/note`, { content: 'ghi chú riêng' })
      .expect(200);
    const segment = await prisma.transcriptSegment.findFirstOrThrow({
      where: { recordingId: recording },
    });
    return {
      booking: booking.id,
      learner: profile.id,
      recording,
      segment: segment.id,
    };
  }

  let adult: Awaited<ReturnType<typeof heldLesson>>;
  let child: Awaited<ReturnType<typeof heldLesson>>;

  const invite = (who: string, to: string, body: object = {}) =>
    as(who).post('/family/invites', {
      email: emails[to] ?? to,
      direction: 'LEARNER_INVITES',
      relationship: 'Mẹ',
      ...body,
    });
  const pending = async (who: string) => (await family(who)).received[0].id;
  const audio = (who: string, recording: string) =>
    as(who).get(`/recordings/${recording}/audio`);

  beforeAll(async () => {
    storage = mkdtempSync(join(tmpdir(), 'tc-family-'));
    fake = fakeSpeech();
    await new Promise<void>((done) => fake.listen(0, '127.0.0.1', done));
    const address = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
    process.env.DATABASE_URL = databaseUrl;
    process.env.PRIVATE_STORAGE_DIR = storage;
    process.env.STT_URL = address;
    process.env.ANTHROPIC_BASE_URL = address; // never the real API from a test
    process.env.ANTHROPIC_API_KEY = 'test-key';
    process.env.TRANSCRIPTION_WORKER = 'off';
    process.env.SUMMARY_WORKER = 'off';
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { AppModule } = require('../src/app.module');
    const {
      TranscriptionWorker,
    } = require('../src/lessons/transcription.worker');
    /* eslint-enable @typescript-eslint/no-require-imports */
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
    transcriber = app.get(TranscriptionWorker);
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl }),
    });
    await prisma.transcriptionJob.deleteMany({});
    await prisma.summaryJob.deleteMany({});
    await prisma.systemSetting.deleteMany({});

    for (const who of ['adult', 'child', 'parent', 'stranger']) {
      await createUser(who, UserRole.STUDENT);
    }
    await createUser('tutor', UserRole.TUTOR);
    await createUser('admin', UserRole.ADMIN);
    ids.profile = (
      await prisma.tutorProfile.create({
        data: { userId: ids.tutor, hourlyRate: 200000 },
      })
    ).id;
    adult = await heldLesson('adult');
    child = await heldLesson('child');
  }, 90_000);

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
    fake?.close();
    if (storage) rmSync(storage, { recursive: true, force: true });
  });

  it('gives an unlinked account nothing, by any identifier', async () => {
    await as('parent')
      .get(`/learning/overview?learnerId=${adult.learner}`)
      .expect(403);
    await as('parent')
      .get(`/learning/reports?period=week&learnerId=${adult.learner}`)
      .expect(403);
    await as('parent').get(`/journal?learnerId=${adult.learner}`).expect(403);
    await as('parent').get(`/lesson-records/${adult.booking}`).expect(403);
    await as('parent').get(`/bookings/${adult.booking}`).expect(403);
    await as('parent')
      .get(`/recordings/${adult.recording}/transcript`)
      .expect(403);
    await audio('parent', adult.recording).expect(403);
  });

  it('needs a birth date, set once, before anyone is linked', async () => {
    await invite('adult', 'parent').expect(409);
    await as('adult')
      .put('/family/birth-date', { birthDate: '1990-01-01' })
      .expect(200);
    await as('adult')
      .put('/family/birth-date', { birthDate: '2015-01-01' })
      .expect(409);
    await as('child')
      .put('/family/birth-date', { birthDate: '2012-05-20' })
      .expect(200);
  });

  it('answers the same for an address with and without an account', async () => {
    const known = await invite('adult', 'parent').expect(201);
    const unknown = await invite('adult', `nobody.${run}@family.test`).expect(
      201,
    );
    const shape = (body: any) => Object.keys(body.sent[0]).sort();
    expect(shape(known.body)).toEqual(shape(unknown.body));
    await invite('adult', 'adult').expect(400);
  });

  it('lets only the invited address accept', async () => {
    const id = await pending('parent');
    await as('stranger').post(`/family/invites/${id}/accept`).expect(404);
    await as('adult').post(`/family/invites/${id}/accept`).expect(404);
    await as('parent').post(`/family/invites/${id}/accept`).expect(200);
    await as('parent').post(`/family/invites/${id}/accept`).expect(409);
  });

  it('shows a follower the schedule and published journal only', async () => {
    const overview = await as('parent')
      .get(`/learning/overview?learnerId=${adult.learner}`)
      .expect(200);
    expect(overview.body.capabilities).toEqual(['lessons:view']);
    expect(overview.body.bookings[0].payment).toBeNull();

    const record = await as('parent')
      .get(`/lesson-records/${adult.booking}`)
      .expect(200);
    expect(record.body).toMatchObject({
      viewer: 'FOLLOWER',
      canReadRecords: false,
      recordings: [],
      note: null,
      ai: null,
    });
    expect(record.body.report.draft).toBeNull();
    expect(record.body.report.published.topics[0].text).toBe(
      'Phương trình bậc hai',
    );
    await audio('parent', adult.recording).expect(403);
  });

  it("refuses every action in the learner's place", async () => {
    const lesson = `/lessons/${adult.booking}`;
    await as('parent').post(`${lesson}/join`).expect(403);
    await as('parent')
      .put(`${lesson}/consent`, { termsVersion: '2026-12' })
      .expect(403);
    await as('parent').del(`${lesson}/consent`).expect(403);
    await as('parent')
      .post(`${lesson}/recordings`, { source: 'LIVE', mimeType: 'audio/webm' })
      .expect(403);
    await as('parent')
      .put(`/lesson-records/${adult.booking}/note`, { content: 'x' })
      .expect(403);
    await as('parent')
      .put(`/transcript-segments/${adult.segment}`, { text: 'x' })
      .expect(403);
    await as('parent')
      .put(`/transcript-segments/${adult.segment}/highlight`, {
        highlighted: true,
      })
      .expect((response) => expect([403, 404]).toContain(response.status));
    await as('parent').del(`/recordings/${adult.recording}`).expect(403);
    await as('parent')
      .del(`/lesson-records/${adult.booking}/ai-consent`)
      .expect(403);
  });

  it('opens audio only when an adult shares it, and closes it at once', async () => {
    const link = (await family('adult')).followers[0].id;
    await as('parent')
      .patch(`/family/links/${link}`, { scopes: ['recordings'] })
      .expect(403);
    await as('adult')
      .patch(`/family/links/${link}`, { scopes: ['recordings', 'payments'] })
      .expect(200);
    const file = await audio('parent', adult.recording).expect(200);
    expect(Number(file.headers['content-length'])).toBe(WEBM_SIZE);
    expect(file.headers['cache-control']).toContain('no-store');
    // The address alone opens nothing.
    await http().get(`/recordings/${adult.recording}/audio`).expect(401);
    await audio('stranger', adult.recording).expect(403);
    await as('parent')
      .get(`/recordings/${adult.recording}/transcript`)
      .expect(200);
    const overview = await as('parent')
      .get(`/learning/overview?learnerId=${adult.learner}`)
      .expect(200);
    expect(overview.body.bookings[0].payment.status).toBe('PAID');
    const history = (await family('adult')).history.map((e: any) => e.action);
    expect(history).toContain('RECORDS_OPENED');

    await as('adult')
      .patch(`/family/links/${link}`, { scopes: [] })
      .expect(200);
    await audio('parent', adult.recording).expect(403);
  });

  it('reports from stored data, with tuition only when shared', async () => {
    const report = await as('parent')
      .get(`/learning/reports?period=month&learnerId=${adult.learner}`)
      .expect(200);
    expect(report.body.totals).toMatchObject({ held: 1, published: 1 });
    expect(report.body.tuition).toBeNull();
    const own = await as('adult')
      .get('/learning/reports?period=month')
      .expect(200);
    expect(own.body.tuition).not.toBeNull();
    await as('adult').get('/learning/reports?period=year').expect(400);
  });

  it('ends all access on revocation', async () => {
    const link = (await family('adult')).followers[0].id;
    await as('stranger').del(`/family/links/${link}`).expect(404);
    await as('adult').del(`/family/links/${link}`).expect(200);
    await as('parent').get(`/lesson-records/${adult.booking}`).expect(403);
    await as('parent')
      .get(`/learning/overview?learnerId=${adult.learner}`)
      .expect(403);
  });

  it('holds a link to a minor until an administrator verifies it', async () => {
    await invite('parent', 'child', {
      direction: 'GUARDIAN_REQUESTS',
      scopes: ['recordings'],
    }).expect(201);
    const id = await pending('child');
    // The requester cannot choose what is shared; the learner's side does.
    await as('child')
      .post(`/family/invites/${id}/accept`, { scopes: ['recordings'] })
      .expect(200);
    await as('parent').get(`/lesson-records/${child.booking}`).expect(403);

    const verify = `/admin/family/invites/${id}/verify`;
    const reason = { reason: 'Đã đối chiếu giấy khai sinh của học viên.' };
    await as('parent').post(verify, reason).expect(403);
    await as('admin').post(verify, { reason: 'ok' }).expect(400);
    await as('admin').post(verify, reason).expect(200);
    await audio('parent', child.recording).expect(200);
    // One child's link says nothing about another learner.
    await audio('parent', adult.recording).expect(403);
  });

  it('keeps a minor from dropping or narrowing a guardian', async () => {
    const link = (await family('child')).followers[0];
    expect(link).toMatchObject({ verified: true, removable: false });
    await as('child').del(`/family/links/${link.id}`).expect(409);
    await as('child')
      .patch(`/family/links/${link.id}`, { scopes: [] })
      .expect(409);
    await as('child')
      .post('/family/support', { message: 'Em muốn gỡ liên kết này.' })
      .expect(201);
  });

  it('lets an administrator remove a link but never create one', async () => {
    const overview = (await as('admin').get('/admin/family').expect(200)).body;
    await as('parent').get('/admin/family').expect(403);
    await as('admin')
      .post('/admin/family/links', {
        learnerId: adult.learner,
        userId: ids.stranger,
      })
      .expect(404);
    // Without an agreed invitation there is nothing to verify.
    const unagreed = overview.invites.find(
      (item: any) => item.status === 'PENDING',
    );
    await as('admin')
      .post(`/admin/family/invites/${unagreed.id}/verify`, {
        reason: 'Không có căn cứ nào cả.',
      })
      .expect(409);
    const link = overview.links.find(
      (item: any) => item.guardian.id === ids.parent && !item.revokedAt,
    );
    await as('admin')
      .post(`/admin/family/links/${link.id}/revoke`, {
        reason: 'Theo yêu cầu hỗ trợ của học viên.',
      })
      .expect(200);
    await audio('parent', child.recording).expect(403);
    // Being an administrator opens no recording.
    await audio('admin', child.recording).expect(403);
  });

  it('can switch off recordings for every follower', async () => {
    await invite('adult', 'parent', { scopes: ['recordings'] }).expect(201);
    await as('parent')
      .post(`/family/invites/${await pending('parent')}/accept`)
      .expect(200);
    await audio('parent', adult.recording).expect(200);
    await as('admin')
      .patch('/admin/family/policy', { followerRecordings: false })
      .expect(200);
    await audio('parent', adult.recording).expect(403);
    await audio('adult', adult.recording).expect(200);
    await prisma.systemSetting.deleteMany({ where: { key: 'family' } });
  });
});
