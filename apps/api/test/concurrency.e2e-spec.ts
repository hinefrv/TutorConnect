/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
// Phase 7: the same money or the same hour asked for twice at once.
//
//   E2E_DATABASE_URL=postgresql://.../tutor_booking_test npm run test:e2e
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient, UserRole, UserStatus } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { App } from 'supertest/types';
import { RateLimitGuard } from '../src/common/guards/rate-limit.guard';

const databaseUrl = process.env.E2E_DATABASE_URL ?? '';
const usable = /\/[^/?]*test[^/?]*(\?|$)/.test(databaseUrl);
const suite = usable ? describe : describe.skip;

const PASSWORD = 'Test@123456';
const run = Date.now();
const HOUR = 3_600_000;

jest.setTimeout(60_000);

suite('concurrent requests (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  const tokens: string[] = [];
  let tutorToken = '';
  let profileId = '';

  const http = () => request(app.getHttpServer());
  const post = (token: string, path: string, body: object) =>
    http().post(path).set('authorization', `Bearer ${token}`).send(body);

  async function account(who: string, role: UserRole) {
    const user = await prisma.user.create({
      data: {
        email: `${who}.${run}@race.test`,
        passwordHash: await bcrypt.hash(PASSWORD, 4),
        fullName: `Race ${who}`,
        role,
        status: UserStatus.ACTIVE,
      },
    });
    const login = await http()
      .post('/auth/login')
      .send({ email: user.email, password: PASSWORD })
      .expect(201);
    return { id: user.id, token: login.body.accessToken as string };
  }

  async function slot(inHours: number) {
    const startsAt = new Date(Date.now() + inHours * HOUR);
    const created = await prisma.availabilitySlot.create({
      data: {
        tutorProfileId: profileId,
        startsAt,
        endsAt: new Date(startsAt.getTime() + HOUR),
      },
    });
    return created.id;
  }

  beforeAll(async () => {
    Object.assign(process.env, {
      DATABASE_URL: databaseUrl,
      ANTHROPIC_API_KEY: 'test-key',
      ANTHROPIC_BASE_URL: 'http://127.0.0.1:9',
      TRANSCRIPTION_WORKER: 'off',
      SUMMARY_WORKER: 'off',
      INDEX_WORKER: 'off',
    });
    delete process.env.RESEND_API_KEY;
    /* eslint-disable-next-line @typescript-eslint/no-require-imports */
    const { AppModule } = require('../src/app.module');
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

    const tutor = await account('tutor', UserRole.TUTOR);
    tutorToken = tutor.token;
    const profile = await prisma.tutorProfile.create({
      data: {
        userId: tutor.id,
        verificationStatus: 'APPROVED',
        hourlyRate: 200000,
        teachingMode: 'ONLINE',
      },
    });
    profileId = profile.id;
    for (let i = 0; i < 6; i += 1) {
      tokens.push((await account(`student${i}`, UserRole.STUDENT)).token);
    }
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await app?.close();
  });

  it('gives one slot to exactly one of six students', async () => {
    const id = await slot(48);
    const results = await Promise.all(
      tokens.map((token) =>
        post(token, '/bookings', { availabilitySlotId: id }),
      ),
    );
    const statuses = results.map((item) => item.status).sort();
    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    expect(statuses.every((status) => status < 500)).toBe(true);
    expect(
      await prisma.booking.count({ where: { availabilitySlotId: id } }),
    ).toBe(1);
  });

  it('does not let one student hold two lessons in the same hour', async () => {
    const ids = [await slot(72), await slot(72.5)];
    const results = await Promise.all(
      ids.map((id) => post(tokens[0], '/bookings', { availabilitySlotId: id })),
    );
    expect(results.filter((item) => item.status === 201)).toHaveLength(1);
    expect(results.every((item) => item.status < 500)).toBe(true);
  });

  it('keeps one payment and one confirmation when clicked twice', async () => {
    const booking = await post(tokens[1], '/bookings', {
      availabilitySlotId: await slot(96),
    }).expect(201);
    await http()
      .patch(`/bookings/${booking.body.id}/confirm`)
      .set('authorization', `Bearer ${tutorToken}`)
      .expect(200);
    const body = { bookingId: booking.body.id, provider: 'MOCK' };
    const created = await Promise.all(
      [1, 2, 3].map(() => post(tokens[1], '/payments', body)),
    );
    expect(created.map((item) => item.status)).toEqual([201, 201, 201]);
    const payments = await prisma.payment.findMany({
      where: { bookingId: booking.body.id },
    });
    expect(payments).toHaveLength(1);

    const confirmed = await Promise.all(
      [1, 2, 3].map(() =>
        http()
          .patch(`/payments/${payments[0].id}/mock-confirm`)
          .set('authorization', `Bearer ${tokens[1]}`),
      ),
    );
    expect(confirmed.some((item) => item.status === 200)).toBe(true);
    expect(confirmed.every((item) => item.status < 500)).toBe(true);
    expect(
      await prisma.notification.count({
        where: {
          type: 'PAYMENT_PAID',
          actionUrl: `/payments/${payments[0].id}`,
        },
      }),
    ).toBe(1);
  });

  it('never overdraws a wallet', async () => {
    await prisma.tutorWallet.upsert({
      where: { tutorProfileId: profileId },
      create: { tutorProfileId: profileId, availableBalance: 500000 },
      update: { availableBalance: 500000 },
    });
    const results = await Promise.all(
      [1, 2, 3, 4].map(() =>
        post(tutorToken, '/wallet/withdrawals', {
          amount: '400000',
          bankName: 'Test Bank',
          bankAccountNumber: '0123456789',
          bankAccountName: 'RACE TUTOR',
        }),
      ),
    );
    expect(results.filter((item) => item.status === 201)).toHaveLength(1);
    const wallet = await prisma.tutorWallet.findUniqueOrThrow({
      where: { tutorProfileId: profileId },
    });
    expect(Number(wallet.availableBalance)).toBe(100000);
  });
});
