/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
// Lessons, consent, uploads and the transcription queue against a real
// PostgreSQL, with a stand-in speech service.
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
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'fs';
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
// Enough of a WebM header to be accepted as audio.
const WEBM = Buffer.concat([
  Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
  Buffer.alloc(2000, 7),
]);

/** What the fake speech service answers next: 'ok', 'drop' or an error code. */
let sttMode = 'ok';
const sttCalls: Array<{ startAt: number; bytes: number }> = [];

function fakeStt(): Server {
  return createServer((incoming, response) => {
    let bytes = 0;
    incoming.on('data', (chunk: Buffer) => (bytes += chunk.length));
    incoming.on('end', () => {
      const url = new URL(incoming.url ?? '/', 'http://x');
      if (url.pathname === '/health') {
        response.end(JSON.stringify({ status: 'ok', model: 'fake' }));
        return;
      }
      const startAt = Number(url.searchParams.get('start_at'));
      sttCalls.push({ startAt, bytes });
      const line = (event: object) =>
        response.write(`${JSON.stringify(event)}\n`);
      const segment = (start: number, text: string) =>
        line({
          type: 'segment',
          start,
          end: start + 5,
          text,
          avg_logprob: -0.2,
          no_speech_prob: 0.1,
        });
      line({ type: 'meta', duration: 20, model: 'fake' });
      if (sttMode !== 'ok' && sttMode !== 'drop') {
        line({ type: 'error', code: sttMode });
        response.end();
        return;
      }
      if (startAt < 5) {
        segment(0, 'Câu thứ nhất của buổi học.');
        line({ type: 'progress', position: 5 });
      }
      if (sttMode === 'drop') {
        response.end(); // the service died halfway
        return;
      }
      segment(10, 'Câu thứ hai của buổi học.');
      line({ type: 'progress', position: 20 });
      line({ type: 'done', duration: 20, model: 'fake' });
      response.end();
    });
  });
}

suite('lesson recording (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  let stt: Server;
  let storage: string;
  let worker: any;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let bookingId: string;
  let unpaidBookingId: string;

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
      part: (id: string, index: number, data: Buffer) =>
        auth(http().put(`/recordings/${id}/parts/${index}`))
          .set('content-type', 'application/octet-stream')
          .send(data),
    };
  };

  async function createUser(who: string, role: UserRole) {
    const email = `${who}.${run}@lesson.test`;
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

  async function createBooking(profileId: string, paid: boolean) {
    const startsAt = new Date(Date.now() + 5 * 60_000);
    const endsAt = new Date(startsAt.getTime() + HOUR);
    const slot = await prisma.availabilitySlot.create({
      data: { tutorProfileId: profileId, startsAt, endsAt },
    });
    const booking = await prisma.booking.create({
      data: {
        studentId: ids.student,
        tutorProfileId: profileId,
        availabilitySlotId: slot.id,
        startsAt,
        endsAt,
        status: BookingStatus.CONFIRMED,
        ...(paid
          ? {
              payment: {
                create: {
                  payerId: ids.student,
                  amount: 200000,
                  status: PaymentStatus.PAID,
                },
              },
            }
          : {}),
      },
    });
    return booking.id;
  }

  /** Runs the queue once and waits until this recording's job settles. */
  async function work(recordingId: string) {
    await prisma.transcriptionJob.updateMany({
      where: { recordingId },
      data: { runAfter: new Date(0) },
    });
    await worker.tick();
    for (let i = 0; i < 200; i += 1) {
      if (!worker.running.size) break;
      await new Promise((done) => setTimeout(done, 25));
    }
    return prisma.transcriptionJob.findUnique({ where: { recordingId } });
  }

  async function upload(who: string, data = WEBM, extra = {}) {
    const created = await as(who)
      .post(`/lessons/${bookingId}/recordings`, {
        source: 'UPLOAD',
        mimeType: 'audio/webm;codecs=opus',
        ...extra,
      })
      .expect(201);
    const id: string = created.body.id;
    await as(who).part(id, 0, data).expect(200);
    await as(who)
      .post(`/recordings/${id}/complete`, { partCount: 1 })
      .expect(200);
    return id;
  }

  const consent = (who: string) =>
    as(who).put(`/lessons/${bookingId}/consent`, { termsVersion: '2026-12' });

  beforeAll(async () => {
    storage = mkdtempSync(join(tmpdir(), 'tc-lesson-'));
    stt = fakeStt();
    await new Promise<void>((done) => stt.listen(0, '127.0.0.1', done));
    process.env.DATABASE_URL = databaseUrl;
    process.env.PRIVATE_STORAGE_DIR = storage;
    process.env.STT_URL = `http://127.0.0.1:${(stt.address() as AddressInfo).port}`;
    process.env.TRANSCRIPTION_WORKER = 'off'; // the test drives it by hand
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
    worker = app.get(TranscriptionWorker);
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl }),
    });
    // Jobs left by earlier runs must not be picked up by this one.
    await prisma.transcriptionJob.deleteMany({});
    await prisma.systemSetting.deleteMany({});

    await createUser('student', UserRole.STUDENT);
    await createUser('outsider', UserRole.STUDENT);
    await createUser('follower', UserRole.STUDENT);
    await createUser('tutor', UserRole.TUTOR);
    await createUser('admin', UserRole.ADMIN);
    const profile = await prisma.tutorProfile.create({
      data: { userId: ids.tutor, hourlyRate: 200000 },
    });
    bookingId = await createBooking(profile.id, true);
    unpaidBookingId = await createBooking(profile.id, false);
    const learner = await prisma.learnerProfile.create({
      data: {
        managerId: ids.student,
        userId: ids.student,
        fullName: 'E2E student',
      },
    });
    await prisma.booking.update({
      where: { id: bookingId },
      data: { learnerId: learner.id },
    });
    await prisma.accessGrant.create({
      data: { learnerId: learner.id, userId: ids.follower, level: 'VIEW' },
    });
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
    stt?.close();
    if (storage) rmSync(storage, { recursive: true, force: true });
  });

  it('shows a lesson only to people connected to it', async () => {
    await as('outsider').get(`/lessons/${bookingId}`).expect(403);
    await as('admin').get(`/lessons/${bookingId}`).expect(403);
    const follower = await as('follower')
      .get(`/lessons/${bookingId}`)
      .expect(200);
    expect(follower.body.viewer).toBe('FOLLOWER');
    expect(follower.body.booking.paymentStatus).toBeNull();
    expect(follower.body.recordings).toEqual([]);
    await consent('follower').expect(403);
  });

  it('starts a lesson only for the tutor of a paid booking', async () => {
    await as('student').post(`/lessons/${bookingId}/start`).expect(403);
    await as('tutor').post(`/lessons/${unpaidBookingId}/start`).expect(400);
    const started = await as('tutor')
      .post(`/lessons/${bookingId}/start`)
      .expect(200);
    expect(started.body.session.state).toBe('IN_PROGRESS');
    await as('student').post(`/lessons/${bookingId}/join`).expect(200);
  });

  it('refuses audio until both sides consent', async () => {
    const create = () =>
      as('tutor').post(`/lessons/${bookingId}/recordings`, {
        source: 'LIVE',
        mimeType: 'audio/webm',
      });
    await create().expect(403);
    await consent('tutor').expect(200);
    await create().expect(403);
    await as('student')
      .put(`/lessons/${bookingId}/consent`, { termsVersion: 'old' })
      .expect(409);
    const both = await consent('student').expect(200);
    expect(both.body.consent).toMatchObject({ tutor: true, learner: true });
  });

  it('accepts parts idempotently and only a complete recording', async () => {
    const created = await as('tutor')
      .post(`/lessons/${bookingId}/recordings`, {
        source: 'LIVE',
        mimeType: 'audio/webm',
      })
      .expect(201);
    const id: string = created.body.id;
    await as('tutor').part(id, 1, Buffer.alloc(100, 1)).expect(200);
    await as('tutor')
      .post(`/recordings/${id}/complete`, { partCount: 2 })
      .expect(409);
    await as('student').part(id, 0, WEBM).expect(403); // not their upload
    await as('tutor').part(id, 0, WEBM).expect(200);
    const again = await as('tutor').part(id, 0, WEBM).expect(200);
    expect(again.body.duplicate).toBe(true);
    await as('tutor').part(id, 0, Buffer.alloc(10, 9)).expect(409);
    const held = await as('tutor').get(`/recordings/${id}/parts`).expect(200);
    expect(held.body.parts.map((p: { index: number }) => p.index)).toEqual([
      0, 1,
    ]);
    const finish = () =>
      as('tutor').post(`/recordings/${id}/complete`, {
        partCount: 2,
        markers: [12, 3, 12],
      });
    await finish().expect(200);
    await finish().expect(200);
    expect(
      await prisma.transcriptionJob.count({ where: { recordingId: id } }),
    ).toBe(1);
    const audio = await as('student')
      .get(`/recordings/${id}/audio`)
      .expect(200);
    expect(Number(audio.headers['content-length'])).toBe(WEBM.length + 100);
    await as('admin').get(`/recordings/${id}/audio`).expect(403);
    await as('follower').get(`/recordings/${id}/transcript`).expect(403);
    await http().get(`/recordings/${id}/audio`).expect(401);
    ids.recording = id;
  });

  it('rejects a file that is not audio', async () => {
    const created = await as('student')
      .post(`/lessons/${bookingId}/recordings`, {
        source: 'UPLOAD',
        mimeType: 'audio/mpeg',
      })
      .expect(201);
    await as('student')
      .part(created.body.id, 0, Buffer.from('not audio at all, just text'))
      .expect(200);
    await as('student')
      .post(`/recordings/${created.body.id}/complete`, { partCount: 1 })
      .expect(415);
  });

  it('resumes from where the speech service stopped, without duplicates', async () => {
    const id = ids.recording;
    sttMode = 'drop';
    const first = await work(id);
    expect(first).toMatchObject({ status: 'QUEUED', progressSeconds: 5 });
    sttMode = 'ok';
    const second = await work(id);
    expect(second?.status).toBe('COMPLETED');
    expect(sttCalls.at(-1)).toMatchObject({
      startAt: 5,
      bytes: WEBM.length + 100,
    });
    const transcript = await as('student')
      .get(`/recordings/${id}/transcript`)
      .expect(200);
    expect(transcript.body.segments.map((s: any) => s.startMs)).toEqual([
      0, 10000,
    ]);
    expect(transcript.body.markers).toEqual([3, 12]);
    const notices = await as('student').get('/notifications/me').expect(200);
    expect(notices.body.items[0]).toMatchObject({
      type: 'TRANSCRIPT_READY',
      actionUrl: `/bookings/${bookingId}/session`,
    });
  });

  it('takes over a job whose worker died, and fails a bad file for good', async () => {
    const id = await upload('student');
    await prisma.transcriptionJob.update({
      where: { recordingId: id },
      data: {
        status: 'PROCESSING',
        lockToken: 'dead-process',
        lockedUntil: new Date(Date.now() - 1000),
        attempts: 1,
      },
    });
    expect((await work(id))?.status).toBe('COMPLETED');

    const silent = await upload('student');
    sttMode = 'no_speech';
    expect(await work(silent)).toMatchObject({
      status: 'FAILED',
      errorCode: 'no_speech',
    });
    sttMode = 'ok';
    await as('student').post(`/recordings/${silent}/retry`).expect(200);
    expect((await work(silent))?.status).toBe('COMPLETED');
  });

  it('gives the administrator operations, never content', async () => {
    const list = await as('admin').get('/admin/recordings').expect(200);
    expect(list.body.length).toBeGreaterThan(0);
    expect(JSON.stringify(list.body)).not.toContain('Câu thứ');
    const status = await as('admin')
      .get('/admin/recordings-status')
      .expect(200);
    expect(status.body.asr).toMatchObject({ ok: true, model: 'fake' });
    expect(status.body.queue.completed).toBeGreaterThan(0);
    await as('tutor').get('/admin/recordings').expect(403);
    await as('admin')
      .patch('/admin/recording-settings', { maxMinutes: 100000 })
      .expect(400);
    await as('admin')
      .patch('/admin/recording-settings', { maxUploadMb: 1 })
      .expect(200);
    const created = await as('tutor')
      .post(`/lessons/${bookingId}/recordings`, {
        source: 'UPLOAD',
        mimeType: 'audio/webm',
      })
      .expect(201);
    await as('tutor')
      .part(created.body.id, 0, Buffer.alloc(1024 * 1024 + 1))
      .expect(413);
    await as('admin')
      .patch('/admin/recording-settings', { maxUploadMb: 500 })
      .expect(200);
    const queued = await upload('tutor');
    await as('admin').post(`/admin/recordings/${queued}/cancel`).expect(200);
    await as('admin').post(`/admin/recordings/${queued}/retry`).expect(200);
    ids.queued = queued;
  });

  it('stops everything when consent is withdrawn', async () => {
    await as('student').del(`/lessons/${bookingId}/consent`).expect(200);
    const job = await prisma.transcriptionJob.findUnique({
      where: { recordingId: ids.queued },
    });
    expect(job).toMatchObject({
      status: 'CANCELLED',
      errorCode: 'consent_revoked',
    });
    await as('tutor')
      .post(`/lessons/${bookingId}/recordings`, {
        source: 'UPLOAD',
        mimeType: 'audio/webm',
      })
      .expect(403);
    await as('admin').post(`/admin/recordings/${ids.queued}/retry`).expect(409);
    await as('tutor').post(`/recordings/${ids.queued}/retry`).expect(403);
  });

  it('deletes audio and transcript on request and after retention', async () => {
    const id = ids.recording;
    const folder = join(storage, 'recordings', id);
    expect(existsSync(folder)).toBe(true);
    await as('student').del(`/recordings/${id}`).expect(200);
    expect(existsSync(folder)).toBe(false);
    expect(
      await prisma.transcriptSegment.count({ where: { recordingId: id } }),
    ).toBe(0);
    await as('tutor').get(`/recordings/${id}/transcript`).expect(404);

    const removed = await worker.sweep(Date.now() + 40 * 24 * HOUR);
    expect(removed).toBeGreaterThan(0);
    const left = await prisma.recording.count({
      where: {
        lesson: { bookingId },
        audioDeletedAt: null,
        status: 'UPLOADED',
      },
    });
    // Only the job that is still waiting keeps its audio.
    expect(left).toBe(0);
  });

  it('never involves a language model', () => {
    const sources = [
      join(__dirname, '../src/lessons'),
      join(__dirname, '../src/speech'),
      join(__dirname, '../../stt'),
    ].flatMap((folder) =>
      readdirSync(folder)
        .filter(
          (name) => /\.(ts|py|txt)$/.test(name) && !name.includes('.spec.'),
        )
        .map((name) => readFileSync(join(folder, name), 'utf8')),
    );
    expect(sources.length).toBeGreaterThan(8);
    for (const source of sources) {
      expect(source).not.toMatch(/anthropic|claude|openai/i);
    }
  });
});
