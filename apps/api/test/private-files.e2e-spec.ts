/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
// Phase 7: identity documents and chat attachments are not public files.
//
//   E2E_DATABASE_URL=postgresql://.../tutor_booking_test npm run test:e2e
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PrismaClient, UserRole, UserStatus } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcrypt';
import { mkdtempSync, readdirSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import request from 'supertest';
import { App } from 'supertest/types';
import { servePublicUploads } from '../src/common/public-uploads';

const databaseUrl = process.env.E2E_DATABASE_URL ?? '';
const usable = /\/[^/?]*test[^/?]*(\?|$)/.test(databaseUrl);
const suite = usable ? describe : describe.skip;

const PASSWORD = 'Test@123456';
const run = Date.now();
jest.setTimeout(60_000);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PDF = Buffer.from('%PDF-1.4\n% e2e\n');

suite('private files (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  let storage: string;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const get = (who: string | null, path: string) => {
    const test = http().get(path);
    return who ? test.set('authorization', `Bearer ${tokens[who]}`) : test;
  };
  const upload = (who: string, path: string) =>
    http().post(path).set('authorization', `Bearer ${tokens[who]}`);
  const local = (url: string) => url.replace(/^https?:\/\/[^/]+/, '');

  async function createUser(who: string, role: UserRole) {
    const email = `${who}.${run}@files.test`;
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
    storage = mkdtempSync(join(tmpdir(), 'tc-files-'));
    process.env.DATABASE_URL = databaseUrl;
    process.env.PRIVATE_STORAGE_DIR = storage;
    process.env.TRANSCRIPTION_WORKER = 'off';
    process.env.SUMMARY_WORKER = 'off';
    process.env.INDEX_WORKER = 'off';
    /* eslint-disable-next-line @typescript-eslint/no-require-imports */
    const { AppModule } = require('../src/app.module');
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const express = module.createNestApplication<NestExpressApplication>();
    servePublicUploads(express);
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

  describe('identity documents', () => {
    let link: string;
    let documentId: string;

    it('are stored privately and linked through the API only', async () => {
      const response = await upload('tutor', '/api/v1/tutors/documents/upload')
        .field('type', 'DEGREE')
        .attach('file', PDF, {
          filename: 'bang.pdf',
          contentType: 'application/pdf',
        })
        .expect(201);
      documentId = response.body.id;
      link = local(response.body.filePath);
      expect(link).toBe(`/api/v1/tutors/documents/${documentId}/file`);
      const row = await prisma.tutorDocument.findUniqueOrThrow({
        where: { id: documentId },
      });
      expect(row.filePath.startsWith('private:')).toBe(true);
      await http()
        .get(`/uploads/${row.filePath.slice('private:'.length)}`)
        .expect(404);
    });

    it('open for the owner and, with an audit entry, for an admin', async () => {
      const own = await get('tutor', link).expect(200);
      expect(own.headers['content-type']).toBe('application/pdf');
      expect(own.headers['cache-control']).toBe('private, no-store');
      expect(
        await prisma.adminAuditLog.count({
          where: { resourceId: documentId },
        }),
      ).toBe(0);
      await get('admin', link).expect(200);
      expect(
        await prisma.adminAuditLog.count({
          where: { resourceId: documentId, action: 'DOCUMENT_VIEWED' },
        }),
      ).toBe(1);
    });

    it('stay closed to guests, students and other tutors', async () => {
      await get(null, link).expect(401);
      await get('student', link).expect(404);
      await get('other', link).expect(404);
    });

    it('no longer leak from the old public folder', async () => {
      await http().get('/uploads/seed/a@b.c/DEGREE.pdf').expect(404);
      await http().get('/uploads/tutor-documents/x/y.pdf').expect(404);
      await http().get('/uploads/messages/y.png').expect(404);
    });
  });

  it('gives an avatar the extension of its real type', async () => {
    const response = await upload('student', '/api/v1/account/avatar')
      .attach('file', PNG, { filename: 'x.html', contentType: 'image/png' })
      .expect(201);
    const url: string = response.body.avatarUrl;
    expect(url).toMatch(/\/uploads\/avatars\/[0-9a-f-]+\.png$/);
    const served = await http().get(local(url)).expect(200);
    expect(served.headers['content-type']).toBe('image/png');
    rmSync(join('uploads', local(url).replace('/uploads/', '')), {
      force: true,
    });
    expect(readdirSync(join('uploads', 'avatars'))).not.toContain('x.html');
  });

  it('lets only participants open a chat attachment', async () => {
    const conversation = await prisma.conversation.create({
      data: {
        participants: {
          create: [{ userId: ids.student }, { userId: ids.tutor }],
        },
      },
    });
    const sent = await upload(
      'student',
      `/api/v1/messages/conversations/${conversation.id}/messages`,
    )
      .attach('files', PNG, { filename: 'bai.png', contentType: 'image/png' })
      .expect(201);
    const link: string = sent.body.attachments[0].url;
    await get('student', link).expect(200);
    await get('tutor', link).expect(200);
    await get('other', link).expect(404);
    await get('admin', link).expect(404);
    await get(null, link).expect(401);
  });
});
