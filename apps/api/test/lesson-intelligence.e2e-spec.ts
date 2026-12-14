/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
// Phase 3 from recording to the learner's journal, against a real PostgreSQL,
// with stand-ins for the speech service and the Claude API.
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
const SPOKEN = [
  'hôm nay chúng ta học phương trình bậc hai một ẩn',
  'công thức delta bằng b bình phương trừ bốn a c',
  'bài tập về nhà là câu một và câu hai trang mười',
  'số điện thoại của thầy là 0912 345 678 nhé',
];

/** What the stand-in Claude does next. */
let aiMode: 'ok' | 'refusal' | 'fail' | 'invented' = 'ok';
const aiCalls: Array<{ body: any; prompt: string }> = [];

/** Cites two real lines, and adds two claims the transcript does not bear out. */
function answer(prompt: string) {
  const lines = [...prompt.matchAll(/^\[(\d+)\] \([\d:]+\) (.*)$/gm)].map(
    (match) => ({ n: Number(match[1]), text: match[2] }),
  );
  const cite = (index: number, text: string) => ({
    text,
    refs: [lines[index].n],
    quote: lines[index].text.split(' ').slice(0, 5).join(' '),
  });
  const invented = [
    {
      text: 'Gia sư giảng rất hay và học viên chăm chú.',
      refs: [1],
      quote: 'học viên rất tập trung nghe',
    },
    {
      text: 'Định lý Vi-ét.',
      refs: [999],
      quote: lines[0].text,
    },
  ];
  const empty = aiMode === 'invented';
  return {
    overview: empty
      ? invented
      : [cite(0, 'Buổi học về phương trình bậc hai.'), ...invented],
    topics: empty ? [] : [cite(0, 'Phương trình bậc hai một ẩn.')],
    keyKnowledge: [],
    definitions: empty ? [] : [cite(1, 'Công thức tính delta.')],
    review: [],
    exercises: empty ? [] : [cite(2, 'Làm câu 1 và 2 trang 10.')],
    unclear: [],
  };
}

function fakeServers(): Server {
  return createServer((incoming, response) => {
    const chunks: Buffer[] = [];
    incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
    incoming.on('end', () => {
      const url = new URL(incoming.url ?? '/', 'http://x');
      if (url.pathname === '/transcribe-file') {
        const line = (event: object) =>
          response.write(`${JSON.stringify(event)}\n`);
        line({ type: 'meta', duration: 40, model: 'fake' });
        SPOKEN.forEach((text, index) =>
          line({
            type: 'segment',
            start: index * 10,
            end: index * 10 + 8,
            text,
            avg_logprob: -0.2,
            no_speech_prob: 0.1,
          }),
        );
        line({ type: 'done', duration: 40, model: 'fake' });
        response.end();
        return;
      }
      if (url.pathname !== '/v1/messages') {
        response.writeHead(404).end();
        return;
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const prompt: string = body.messages[0].content;
      aiCalls.push({ body, prompt });
      if (aiMode === 'fail') {
        response.writeHead(500, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({
            type: 'error',
            error: { type: 'api_error', message: 'down' },
          }),
        );
        return;
      }
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({
          id: 'msg_test',
          type: 'message',
          role: 'assistant',
          model: body.model,
          content:
            aiMode === 'refusal'
              ? []
              : [{ type: 'text', text: JSON.stringify(answer(prompt)) }],
          stop_reason: aiMode === 'refusal' ? 'refusal' : 'end_turn',
          usage: { input_tokens: 1000, output_tokens: 500 },
        }),
      );
    });
  });
}

suite('lesson intelligence (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  let fake: Server;
  let storage: string;
  let transcriber: any;
  let summariser: any;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let bookingId: string;
  let lessonId: string;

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
  const record = async (who: string) =>
    (await as(who).get(`/lesson-records/${bookingId}`).expect(200)).body;

  async function createUser(who: string, role: UserRole) {
    const email = `${who}.${run}@insight.test`;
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

  /** Runs the summary queue once, whatever its retry delay says. */
  async function summarise() {
    await prisma.summaryJob.updateMany({ data: { runAfter: new Date(0) } });
    await summariser.tick();
    return prisma.summaryJob.findUnique({ where: { lessonId } });
  }

  beforeAll(async () => {
    storage = mkdtempSync(join(tmpdir(), 'tc-insight-'));
    fake = fakeServers();
    await new Promise<void>((done) => fake.listen(0, '127.0.0.1', done));
    const address = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
    process.env.DATABASE_URL = databaseUrl;
    process.env.PRIVATE_STORAGE_DIR = storage;
    process.env.STT_URL = address;
    process.env.ANTHROPIC_BASE_URL = address; // never the real API from a test
    process.env.ANTHROPIC_API_KEY = 'test-key';
    process.env.ANTHROPIC_MODEL = 'claude-haiku-5-5';
    process.env.TRANSCRIPTION_WORKER = 'off';
    process.env.SUMMARY_WORKER = 'off';
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { AppModule } = require('../src/app.module');
    const {
      TranscriptionWorker,
    } = require('../src/lessons/transcription.worker');
    const { SummaryWorker } = require('../src/intelligence/summary.worker');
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
    summariser = app.get(SummaryWorker);
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl }),
    });
    await prisma.transcriptionJob.deleteMany({});
    await prisma.summaryJob.deleteMany({});
    await prisma.aiUsage.deleteMany({});
    await prisma.systemSetting.deleteMany({});

    await createUser('student', UserRole.STUDENT);
    await createUser('outsider', UserRole.STUDENT);
    await createUser('follower', UserRole.STUDENT);
    await createUser('tutor', UserRole.TUTOR);
    await createUser('admin', UserRole.ADMIN);
    const profile = await prisma.tutorProfile.create({
      data: { userId: ids.tutor, hourlyRate: 200000 },
    });
    const learner = await prisma.learnerProfile.create({
      data: {
        managerId: ids.student,
        userId: ids.student,
        fullName: 'E2E student',
      },
    });
    await prisma.accessGrant.create({
      data: { learnerId: learner.id, userId: ids.follower, level: 'VIEW' },
    });
    const startsAt = new Date(Date.now() + 5 * 60_000);
    const endsAt = new Date(startsAt.getTime() + HOUR);
    const slot = await prisma.availabilitySlot.create({
      data: { tutorProfileId: profile.id, startsAt, endsAt },
    });
    const booking = await prisma.booking.create({
      data: {
        studentId: ids.student,
        learnerId: learner.id,
        tutorProfileId: profile.id,
        availabilitySlotId: slot.id,
        startsAt,
        endsAt,
        status: BookingStatus.CONFIRMED,
        payment: {
          create: {
            payerId: ids.student,
            amount: 200000,
            status: PaymentStatus.PAID,
          },
        },
      },
    });
    bookingId = booking.id;

    // Lesson, consent, upload, transcript: the Phase 2 path.
    await as('tutor').post(`/lessons/${bookingId}/start`).expect(200);
    for (const who of ['tutor', 'student']) {
      await as(who)
        .put(`/lessons/${bookingId}/consent`, { termsVersion: '2026-12' })
        .expect(200);
    }
    const created = await as('tutor')
      .post(`/lessons/${bookingId}/recordings`, {
        source: 'UPLOAD',
        mimeType: 'audio/webm',
      })
      .expect(201);
    ids.recording = created.body.id;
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
    lessonId = (
      await prisma.lessonRecord.findUniqueOrThrow({ where: { bookingId } })
    ).id;
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
    fake?.close();
    if (storage) rmSync(storage, { recursive: true, force: true });
  });

  it('opens a journal entry with the transcript and sends nothing out', async () => {
    const view = await record('tutor');
    expect(view.recordings[0].segments).toHaveLength(4);
    expect(view.report.draft.overview).toEqual([]);
    // Consent to recording is not consent to an AI service.
    expect(view.ai).toMatchObject({
      tutorAgreed: false,
      learnerAgreed: false,
      job: null,
    });
    await as('tutor').post(`/lesson-records/${bookingId}/summary`).expect(403);
    await summarise();
    expect(aiCalls).toHaveLength(0);
  });

  it('keeps records from outsiders, followers and administrators', async () => {
    await as('outsider').get(`/lesson-records/${bookingId}`).expect(403);
    await as('admin').get(`/lesson-records/${bookingId}`).expect(403);
    const follower = await record('follower');
    expect(follower.recordings).toEqual([]);
    expect(follower.note).toBeNull();
    expect(follower.report.draft).toBeNull();
    expect(JSON.stringify(follower)).not.toContain('delta');
    // A learner sees the transcript, but no draft before publication.
    const student = await record('student');
    expect(student.report.draft).toBeNull();
    expect(student.report.published).toBeNull();
  });

  it('summarises only once both sides agree, keeping what is sourced', async () => {
    await as('tutor')
      .put(`/lesson-records/${bookingId}/ai-consent`)
      .expect(200);
    await summarise();
    expect(aiCalls).toHaveLength(0);
    await as('student')
      .put(`/lesson-records/${bookingId}/ai-consent`)
      .expect(200);
    const job = await summarise();
    expect(job).toMatchObject({ status: 'COMPLETED', errorCode: null });
    expect(aiCalls).toHaveLength(1);
    // Contact details never leave the server.
    expect(aiCalls[0].prompt).toContain('[số điện thoại]');
    expect(aiCalls[0].prompt).not.toContain('0912');

    const view = await record('tutor');
    const { draft } = view.report;
    expect(draft.overview.map((item: any) => item.text)).toEqual([
      'Buổi học về phương trình bậc hai.',
    ]);
    expect(draft.definitions[0]).toMatchObject({
      source: 'ai',
      at: 10,
      recordingId: ids.recording,
      segmentId: view.recordings[0].segments[1].id,
    });
    const usage = await prisma.aiUsage.findMany({ where: { lessonId } });
    expect(usage).toHaveLength(1);
    // 1000 × $0.10 + 500 × $0.50 per million.
    expect(usage[0].costUsd).toBeCloseTo(0.00035, 8);
  });

  it('does not pay twice for the same transcript', async () => {
    await record('tutor');
    await record('tutor');
    await as('tutor').post(`/lesson-records/${bookingId}/summary`).expect(200);
    expect((await summarise())?.status).toBe('COMPLETED');
    expect(aiCalls).toHaveLength(1);
  });

  it('lets the tutor correct the transcript and keeps the original', async () => {
    const view = await record('tutor');
    const segment = view.recordings[0].segments[1];
    ids.segment = segment.id;
    const corrected = 'công thức delta bằng b bình trừ bốn a c';
    await as('student')
      .put(`/transcript-segments/${segment.id}`, { text: corrected })
      .expect(403);
    await as('admin')
      .get(`/transcript-segments/${segment.id}/edits`)
      .expect(403);
    await as('tutor')
      .put(`/transcript-segments/${segment.id}`, { text: corrected })
      .expect(200);
    await as('student')
      .put(`/transcript-segments/${segment.id}/highlight`, {
        highlighted: true,
      })
      .expect(200);
    const after = (await record('student')).recordings[0].segments[1];
    expect(after).toMatchObject({
      text: corrected,
      original: SPOKEN[1],
      edits: 1,
      highlighted: true,
    });
    const history = await as('student')
      .get(`/transcript-segments/${segment.id}/edits`)
      .expect(200);
    expect(history.body).toMatchObject({
      original: SPOKEN[1],
      edits: [{ before: SPOKEN[1], after: corrected }],
    });
  });

  it('keeps personal notes private', async () => {
    await as('student')
      .put(`/lesson-records/${bookingId}/note`, { content: 'ghi chú của em' })
      .expect(200);
    expect((await record('student')).note).toBe('ghi chú của em');
    expect((await record('tutor')).note).toBe('');
    await as('follower')
      .put(`/lesson-records/${bookingId}/note`, { content: 'x' })
      .expect(403);
  });

  it('publishes only when the tutor confirms, and tells the learner', async () => {
    await as('student')
      .post(`/lesson-records/${bookingId}/report/publish`)
      .expect(403);
    const before = (await record('tutor')).report.draft;
    await as('tutor')
      .put(`/lesson-records/${bookingId}/report`, {
        topics: [
          ...before.topics.map((item: any) => ({
            id: item.id,
            text: item.text,
          })),
          { id: 'new', text: 'Ý tutor tự thêm.' },
        ],
        tutorComment: 'Cần luyện thêm phần delta.',
        homework: 'Câu 3 trang 10',
        nextPlan: 'Định lý Vi-ét',
      })
      .expect(200);
    const saved = (await record('tutor')).report.draft;
    expect(saved.topics.at(-1)).toMatchObject({
      source: 'tutor',
      segmentId: null,
      at: null,
    });
    await as('tutor')
      .post(`/lesson-records/${bookingId}/report/publish`)
      .expect(200);
    const student = await record('student');
    expect(student.report.published.homework).toBe('Câu 3 trang 10');
    const follower = await record('follower');
    expect(follower.report.published.homework).toBe('Câu 3 trang 10');
    expect(JSON.stringify(follower.report.published)).not.toContain('delta b');
    expect(follower.report.published.definitions[0]).toMatchObject({
      quote: null,
      recordingId: null,
    });
    const notices = await as('student').get('/notifications/me').expect(200);
    expect(notices.body.items[0]).toMatchObject({
      type: 'LESSON_REPORT_PUBLISHED',
      actionUrl: `/bookings/${bookingId}/record`,
    });
    const journal = await as('student').get('/journal').expect(200);
    expect(journal.body).toMatchObject([
      { bookingId, role: 'LEARNER', status: 'PUBLISHED' },
    ]);
    const outsider = await as('outsider').get('/journal').expect(200);
    expect(outsider.body).toEqual([]);
  });

  it('reports failures to the admin without content, and retries', async () => {
    // A changed transcript is worth a new call.
    await as('tutor')
      .put(`/transcript-segments/${ids.segment}`, {
        text: 'công thức delta bằng b bình trừ bốn ac',
      })
      .expect(200);
    aiMode = 'refusal';
    await as('tutor').post(`/lesson-records/${bookingId}/summary`).expect(200);
    expect(await summarise()).toMatchObject({
      status: 'FAILED',
      errorCode: 'refused',
      attempts: 1,
    });

    const overview = await as('admin').get('/admin/ai').expect(200);
    expect(overview.body.jobs.failed).toBe(1);
    expect(overview.body.usage.monthCalls).toBe(2);
    expect(overview.body.lessons.published).toBeGreaterThan(0);
    expect(JSON.stringify(overview.body)).not.toContain('delta');
    await as('tutor').get('/admin/ai').expect(403);

    aiMode = 'invented';
    await as('admin').post(`/admin/ai/jobs/${lessonId}/retry`).expect(200);
    expect(await summarise()).toMatchObject({
      status: 'QUEUED',
      errorCode: 'ungrounded',
    });
    aiMode = 'fail';
    expect(await summarise()).toMatchObject({
      status: 'QUEUED',
      errorCode: 'unavailable',
    });
    expect(await summarise()).toMatchObject({
      status: 'FAILED',
      attempts: 3,
    });
    aiMode = 'ok';
    await as('admin').post(`/admin/ai/jobs/${lessonId}/retry`).expect(200);
    expect((await summarise())?.status).toBe('COMPLETED');
    // What the tutor wrote survives a new summary; publication is unchanged.
    const view = await record('tutor');
    expect(view.report.draft.topics.map((item: any) => item.text)).toContain(
      'Ý tutor tự thêm.',
    );
    expect(view.report.unpublishedChanges).toBe(true);
  }, 30_000);

  it('stops at the budget and the daily limit', async () => {
    const calls = aiCalls.length;
    const changed = (text: string) =>
      as('tutor')
        .put(`/transcript-segments/${ids.segment}`, { text })
        .expect(200);
    await as('admin')
      .patch('/admin/ai/settings', { monthlyBudgetUsd: 0 })
      .expect(200);
    await changed('bản sửa thứ ba');
    await as('tutor').post(`/lesson-records/${bookingId}/summary`).expect(200);
    expect(await summarise()).toMatchObject({
      status: 'FAILED',
      errorCode: 'budget',
    });
    await as('admin')
      .patch('/admin/ai/settings', {
        monthlyBudgetUsd: 5,
        dailyLessonsPerTutor: 0,
      })
      .expect(200);
    await as('tutor').post(`/lesson-records/${bookingId}/summary`).expect(200);
    expect(await summarise()).toMatchObject({ errorCode: 'quota' });
    await as('admin')
      .patch('/admin/ai/settings', { enabled: false })
      .expect(200);
    await as('tutor').post(`/lesson-records/${bookingId}/summary`).expect(409);
    expect(aiCalls).toHaveLength(calls);
    await as('admin')
      .patch('/admin/ai/settings', {
        enabled: true,
        dailyLessonsPerTutor: 10,
      })
      .expect(200);
    await as('admin')
      .patch('/admin/ai/settings', { monthlyBudgetUsd: -1 })
      .expect(400);
  });

  it('cancels and blocks once AI consent is withdrawn', async () => {
    const calls = aiCalls.length;
    await as('tutor').post(`/lesson-records/${bookingId}/summary`).expect(200);
    await as('student')
      .del(`/lesson-records/${bookingId}/ai-consent`)
      .expect(200);
    expect(await summarise()).toMatchObject({
      status: 'CANCELLED',
      errorCode: 'consent',
    });
    await as('tutor').post(`/lesson-records/${bookingId}/summary`).expect(403);
    await as('admin').post(`/admin/ai/jobs/${lessonId}/retry`).expect(409);
    expect(aiCalls).toHaveLength(calls);
  });

  it('removes quotes along with a deleted recording', async () => {
    await as('student').del(`/recordings/${ids.recording}`).expect(200);
    const view = await record('tutor');
    expect(view.recordings).toEqual([]);
    for (const content of [view.report.draft, view.report.published]) {
      expect(content.definitions[0]).toMatchObject({
        quote: null,
        segmentId: null,
      });
    }
  });
});
