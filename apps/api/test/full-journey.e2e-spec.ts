/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
// Phase 7: one continuous journey through the whole product, using only the
// public API, with a real PostgreSQL and fake speech, embedding and Claude
// services. The one shortcut is the clock: the lesson is moved into the past
// so that it can be completed.
//
//   E2E_DATABASE_URL=postgresql://.../tutor_booking_test npm run test:e2e
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient, UserRole, UserStatus } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcrypt';
import { mkdtempSync, rmSync } from 'fs';
import { createServer, Server } from 'http';
import { AddressInfo } from 'net';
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
const HOUR = 3_600_000;
const PDF = Buffer.from('%PDF-1.4\n% e2e\n');
const WEBM = Buffer.concat([
  Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
  Buffer.alloc(2000, 7),
]);
const SPOKEN = [
  'hôm nay chúng ta học phương trình bậc hai một ẩn',
  'công thức delta bằng b bình phương trừ bốn a c',
  'bài tập về nhà là câu một và câu hai trang mười',
];
const email = (who: string) => `${who}.${run}@journey.test`;

jest.setTimeout(60_000);

suite('the whole journey, visitor to guardian (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  let fake: Server;
  let storage: string;
  let transcriber: any;
  let summariser: any;
  let claudeDown = false;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const as = (who: string | null) => {
    const auth = <T extends request.Test>(test: T) =>
      who ? test.set('authorization', `Bearer ${tokens[who]}`) : test;
    return {
      get: (path: string) => auth(http().get(path)),
      post: (path: string, body: object = {}) =>
        auth(http().post(path)).send(body),
      put: (path: string, body: object = {}) =>
        auth(http().put(path)).send(body),
      patch: (path: string, body: object = {}) =>
        auth(http().patch(path)).send(body),
    };
  };

  /** Stands in for the speech service, the embedder and Claude. */
  function services(): Server {
    return createServer((incoming, response) => {
      const chunks: Buffer[] = [];
      incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
      incoming.on('end', () => {
        const path = new URL(incoming.url ?? '/', 'http://x').pathname;
        const json = (status: number, body: object) => {
          response.writeHead(status, {
            'content-type': 'application/json',
            'x-should-retry': 'false',
          });
          response.end(JSON.stringify(body));
        };
        if (path === '/transcribe-file') {
          const events = [
            { type: 'meta', duration: 30, model: 'fake' },
            ...SPOKEN.map((text, index) => ({
              type: 'segment',
              start: index * 10,
              end: index * 10 + 8,
              text,
              avg_logprob: -0.2,
              no_speech_prob: 0.1,
            })),
            { type: 'done', duration: 30, model: 'fake' },
          ];
          response.end(events.map((e) => `${JSON.stringify(e)}\n`).join(''));
          return;
        }
        if (path === '/embed') {
          const { texts } = JSON.parse(Buffer.concat(chunks).toString());
          return json(200, {
            model: 'fake',
            vectors: texts.map(() => [1, 0, 0, 0]),
          });
        }
        if (path !== '/v1/messages') return json(404, {});
        if (claudeDown) return json(500, { type: 'error' });
        const body = JSON.parse(Buffer.concat(chunks).toString());
        const prompt: string = body.messages[0].content;
        const schema = body.output_config.format.schema.properties;
        let answer: object;
        if (schema.questions) {
          const passage = [
            ...prompt.matchAll(/<doan so="(\d+)"[^>]*>\n([\s\S]*?)\n<\/doan>/g),
          ].find((match) => match[2].includes('delta'));
          answer = {
            title: 'Ôn delta',
            questions: [
              {
                type: 'CHOICE',
                prompt: 'Biệt thức delta được tính thế nào?',
                options: ['b² - 4ac', 'b² + 4ac', '2a', '-b'],
                answer: 0,
                sampleAnswer: '',
                explanation: 'Theo bài học.',
                source: Number(passage?.[1] ?? 1),
                quote: 'delta bằng b bình phương',
              },
            ],
          };
        } else {
          const line = /^\[(\d+)\] \([\d:]+\) (.*)$/m.exec(prompt)!;
          const item = {
            text: 'Phương trình bậc hai một ẩn.',
            refs: [Number(line[1])],
            quote: line[2].split(' ').slice(0, 5).join(' '),
          };
          answer = {
            overview: [item],
            topics: [item],
            keyKnowledge: [],
            definitions: [],
            review: [],
            exercises: [],
            unclear: [],
          };
        }
        json(200, {
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          model: body.model,
          content: [{ type: 'text', text: JSON.stringify(answer) }],
          stop_reason: 'end_turn',
          usage: { input_tokens: 1000, output_tokens: 300 },
        });
      });
    });
  }

  async function register(who: string, role: 'STUDENT' | 'TUTOR') {
    const registered = await as(null)
      .post('/auth/register', {
        email: email(who),
        password: PASSWORD,
        fullName: `Journey ${who}`,
        role,
      })
      .expect(201);
    await as(null)
      .post('/auth/verify-email', {
        email: email(who),
        token: registered.body.verificationCode,
      })
      .expect(201);
    await login(who);
  }

  async function login(who: string) {
    const response = await as(null)
      .post('/auth/login', { email: email(who), password: PASSWORD })
      .expect(201);
    tokens[who] = response.body.accessToken;
    ids[who] = response.body.user.id;
  }

  async function summarise() {
    await prisma.summaryJob.updateMany({ data: { runAfter: new Date(0) } });
    await summariser.tick();
    return prisma.summaryJob.findFirst({
      where: { lesson: { bookingId: ids.booking } },
    });
  }

  beforeAll(async () => {
    storage = mkdtempSync(join(tmpdir(), 'tc-journey-'));
    fake = services();
    await new Promise<void>((done) => fake.listen(0, '127.0.0.1', done));
    const address = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
    Object.assign(process.env, {
      DATABASE_URL: databaseUrl,
      PRIVATE_STORAGE_DIR: storage,
      STT_URL: address,
      ANTHROPIC_BASE_URL: address, // never the real API from a test
      ANTHROPIC_API_KEY: 'test-key',
      ANTHROPIC_MODEL: 'claude-haiku-5-5',
      EMAIL_DEV_MODE: 'true',
      TRANSCRIPTION_WORKER: 'off',
      SUMMARY_WORKER: 'off',
      INDEX_WORKER: 'off',
    });
    delete process.env.RESEND_API_KEY; // a test never sends real email
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { AppModule } = require('../src/app.module');
    const {
      TranscriptionWorker,
    } = require('../src/lessons/transcription.worker');
    const { SummaryWorker } = require('../src/intelligence/summary.worker');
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
    transcriber = app.get(TranscriptionWorker);
    summariser = app.get(SummaryWorker);
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl }),
    });
    await prisma.transcriptionJob.deleteMany({});
    await prisma.summaryJob.deleteMany({});
    await prisma.aiUsage.deleteMany({});
    await prisma.systemSetting.deleteMany({});
    // Administrators are never self-registered.
    await prisma.user.create({
      data: {
        email: email('admin'),
        fullName: 'Journey admin',
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
        passwordHash: await bcrypt.hash(PASSWORD, 10),
      },
    });
    await login('admin');
  });

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
    fake?.close();
    if (storage) rmSync(storage, { recursive: true, force: true });
  });

  // The steps build on each other, in order.
  it('1. a tutor applies and an administrator verifies them', async () => {
    await register('tutor', 'TUTOR');
    const profile = await as('tutor')
      .post('/tutors/me', {
        headline: 'Gia sư Toán',
        bio: 'Mười năm dạy Toán THPT, tập trung đại số.',
        experienceYears: 10,
        hourlyRate: '200000',
        teachingMode: 'ONLINE',
        locationCity: 'Hà Nội',
        locationDistrict: 'Cầu Giấy',
      })
      .expect(201);
    ids.profile = profile.body.id;
    const subject = await prisma.subject.upsert({
      where: { slug: 'journey-toan' },
      create: { name: 'Toán (journey)', slug: 'journey-toan' },
      update: {},
    });
    await as('tutor')
      .patch('/tutors/me', {
        subjects: [{ subjectId: subject.id, level: 'HIGH_SCHOOL' }],
      })
      .expect(200);
    for (const type of ['NATIONAL_ID_FRONT', 'NATIONAL_ID_BACK', 'DEGREE']) {
      await http()
        .post('/tutors/documents/upload')
        .set('authorization', `Bearer ${tokens.tutor}`)
        .field('type', type)
        .attach('file', PDF, {
          filename: 'a.pdf',
          contentType: 'application/pdf',
        })
        .expect(201);
    }
    await as('tutor').post('/tutors/me/submit-verification').expect(201);
    await as('admin').patch(`/admin/tutors/${ids.profile}/approve`).expect(200);
    const startsAt = new Date(Date.now() + 5 * 60_000);
    const slot = await as('tutor')
      .post('/tutors/me/availability', {
        startsAt: startsAt.toISOString(),
        endsAt: new Date(startsAt.getTime() + HOUR).toISOString(),
      })
      .expect(201);
    ids.slot =
      slot.body.id ??
      (
        await prisma.availabilitySlot.findFirstOrThrow({
          where: { tutorProfileId: ids.profile },
        })
      ).id;
  });

  it('2. a visitor finds the tutor, signs up and becomes a member', async () => {
    const found = await as(null)
      .get(`/tutors/search?q=${encodeURIComponent('Journey tutor')}`)
      .expect(200);
    expect(found.body.items.map((t: any) => t.id)).toContain(ids.profile);
    await register('learner', 'STUDENT');
    const me = await as('learner').get('/learning/me').expect(200);
    expect(me.body).toMatchObject({
      stage: 'MEMBER',
      workspaceUnlocked: false,
    });
  });

  it('3. books, is confirmed and pays, becoming a student', async () => {
    const booking = await as('learner')
      .post('/bookings', { availabilitySlotId: ids.slot })
      .expect(201);
    ids.booking = booking.body.id;
    await as('learner').get('/learning/overview').expect(200);
    await as('tutor').patch(`/bookings/${ids.booking}/confirm`).expect(200);
    const payment = await as('learner')
      .post('/payments', { bookingId: ids.booking, provider: 'MOCK' })
      .expect(201);
    ids.payment = payment.body.id;
    await as('learner')
      .patch(`/payments/${ids.payment}/mock-confirm`)
      .expect(200);
    const me = await as('learner').get('/learning/me').expect(200);
    expect(me.body.stage).toBe('STUDENT');
  });

  it('4. holds the lesson and records only with both consents', async () => {
    await as('tutor').post(`/lessons/${ids.booking}/start`).expect(200);
    const upload = () =>
      as('tutor').post(`/lessons/${ids.booking}/recordings`, {
        source: 'UPLOAD',
        mimeType: 'audio/webm',
      });
    await as('tutor')
      .put(`/lessons/${ids.booking}/consent`, { termsVersion: '2026-12' })
      .expect(200);
    expect((await upload()).status).toBeGreaterThanOrEqual(400);
    await as('learner')
      .put(`/lessons/${ids.booking}/consent`, { termsVersion: '2026-12' })
      .expect(200);
    ids.recording = (await upload().expect(201)).body.id;
    await http()
      .put(`/recordings/${ids.recording}/parts/0`)
      .set('authorization', `Bearer ${tokens.tutor}`)
      .set('content-type', 'application/octet-stream')
      .send(WEBM)
      .expect(200);
    await as('tutor')
      .post(`/recordings/${ids.recording}/complete`, { partCount: 1 })
      .expect(200);
    await transcriber.tick();
    for (let i = 0; i < 200 && transcriber.running.size; i += 1) {
      await new Promise((done) => setTimeout(done, 25));
    }
    const view = await as('learner')
      .get(`/lesson-records/${ids.booking}`)
      .expect(200);
    expect(view.body.recordings[0].segments).toHaveLength(SPOKEN.length);
  });

  it('5. survives an AI outage, then summarises and the tutor confirms', async () => {
    claudeDown = true;
    for (const who of ['tutor', 'learner']) {
      await as(who)
        .put(`/lesson-records/${ids.booking}/ai-consent`)
        .expect(200);
    }
    const failed = await summarise();
    expect(failed?.status).not.toBe('COMPLETED');
    claudeDown = false;
    if (failed?.status === 'FAILED') {
      await as('admin').post(`/admin/ai/jobs/${failed.id}/retry`).expect(200);
    }
    expect((await summarise())?.status).toBe('COMPLETED');
    await as('tutor')
      .post(`/lesson-records/${ids.booking}/report/publish`)
      .expect(200);
    await prisma.booking.update({
      where: { id: ids.booking },
      data: {
        startsAt: new Date(Date.now() - 2 * HOUR),
        endsAt: new Date(Date.now() - HOUR),
      },
    });
    await as('tutor').patch(`/bookings/${ids.booking}/complete`).expect(200);
  });

  it('6. the student revises and takes a quiz', async () => {
    const made = await as('learner')
      .post('/study/sets', {
        kind: 'QUIZ',
        bookingIds: [ids.booking],
        count: 3,
        types: ['CHOICE'],
      })
      .expect(201);
    expect(JSON.stringify(made.body.content)).not.toContain('"answer"');
    const marked = await as('learner')
      .post(`/study/sets/${made.body.id}/attempts`, { answers: [0] })
      .expect(201);
    expect(marked.body).toMatchObject({ score: 1, maxScore: 1 });
    ids.studySet = made.body.id;
  });

  it('7. a guardian follows in the same workspace, read only', async () => {
    await register('parent', 'STUDENT');
    await as('learner')
      .put('/family/birth-date', { birthDate: '1995-01-01' })
      .expect(200);
    await as('learner')
      .post('/family/invites', {
        email: email('parent'),
        direction: 'LEARNER_INVITES',
        relationship: 'Mẹ',
      })
      .expect(201);
    const family = await as('parent').get('/family').expect(200);
    await as('parent')
      .post(`/family/invites/${family.body.received[0].id}/accept`)
      .expect(200);
    const me = await as('parent').get('/learning/me').expect(200);
    const learnerId = me.body.learners.find(
      (l: any) => l.fullName === 'Journey learner',
    ).id;
    const overview = await as('parent')
      .get(`/learning/overview?learnerId=${learnerId}`)
      .expect(200);
    expect(overview.body.bookings.map((b: any) => b.id)).toContain(ids.booking);
    await as('parent').get(`/journal?learnerId=${learnerId}`).expect(200);
    await as('parent').get(`/payments/${ids.payment}`).expect(403);
    await as('parent').get(`/study/sets/${ids.studySet}`).expect(404);
    await as('parent')
      .put(`/lesson-records/${ids.booking}/note`, { content: 'x' })
      .expect(403);
  });

  it('8. the administrator oversees everything without private content', async () => {
    const reads = [
      '/admin/summary',
      `/admin/bookings/${ids.booking}`,
      `/admin/payments?q=${ids.payment}`,
      '/admin/recordings',
      '/admin/recordings-status',
      '/admin/ai',
      '/admin/system',
      '/admin/audit-logs?changesOnly=true',
    ];
    for (const path of reads) {
      const response = await as('admin').get(path).expect(200);
      expect(JSON.stringify(response.body)).not.toContain('delta');
    }
    await as('admin').get(`/lesson-records/${ids.booking}`).expect(403);
    await as('admin')
      .get(`/recordings/${ids.recording}/transcript`)
      .expect(403);
    await as('admin').get(`/recordings/${ids.recording}/audio`).expect(403);
  });

  it('9. refunds a cancelled lesson once and refuses outsiders', async () => {
    const startsAt = new Date(Date.now() + 48 * HOUR);
    const slot = await prisma.availabilitySlot.create({
      data: {
        tutorProfileId: ids.profile,
        startsAt,
        endsAt: new Date(startsAt.getTime() + HOUR),
      },
    });
    const booking = (
      await as('learner')
        .post('/bookings', { availabilitySlotId: slot.id })
        .expect(201)
    ).body.id;
    await as('tutor').patch(`/bookings/${booking}/confirm`).expect(200);
    const payment = (
      await as('learner')
        .post('/payments', { bookingId: booking, provider: 'MOCK' })
        .expect(201)
    ).body.id;
    await as('learner').patch(`/payments/${payment}/mock-confirm`).expect(200);
    await register('stranger', 'STUDENT');
    await as('stranger').get(`/bookings/${booking}`).expect(403);
    await as('stranger').patch(`/bookings/${booking}/cancel`).expect(403);
    await as(null).get(`/bookings/${booking}`).expect(401);
    const cancel = () =>
      as('admin').patch(`/admin/bookings/${booking}/cancel`, {
        reason: 'Gia sư báo nghỉ',
      });
    const cancelled = await cancel().expect(200);
    expect(cancelled.body.payment.status).toBe('REFUNDED');
    expect((await cancel()).status).toBeGreaterThanOrEqual(400);
  });
});
