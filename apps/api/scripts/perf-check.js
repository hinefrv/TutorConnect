// Fills an empty test database with synthetic rows, starts the built API and
// measures latency. Never point it at a database holding real data.
//
//   PERF_DATABASE_URL=postgresql://.../tutor_booking_perf_test node scripts/perf-check.js
const { spawn, execSync } = require('child_process');
const { randomUUID } = require('crypto');
const bcrypt = require('bcrypt');
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');

const url = process.env.PERF_DATABASE_URL ?? '';
if (!/\/[^/?]*perf[^/?]*test[^/?]*(\?|$)/.test(url)) {
  throw new Error('PERF_DATABASE_URL must name a database containing "perf" and "test"');
}
const PORT = 3111;
const BASE = `http://127.0.0.1:${PORT}/api/v1`;
const PASSWORD = 'Test@123456';
const USERS = 5000;
const TUTORS = 500;
const BOOKINGS = 20000;
const HOUR = 3_600_000;
const env = {
  ...process.env,
  DATABASE_URL: url,
  PORT: String(PORT),
  ANTHROPIC_API_KEY: 'test-key',
  ANTHROPIC_BASE_URL: 'http://127.0.0.1:9',
  RESEND_API_KEY: '',
  TRANSCRIPTION_WORKER: 'off',
  SUMMARY_WORKER: 'off',
  INDEX_WORKER: 'off',
};

async function seed(prisma) {
  if (await prisma.user.count()) return;
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const users = Array.from({ length: USERS }, (_, i) => ({
    id: randomUUID(),
    email: `user${i}@perf.test`,
    passwordHash,
    fullName: `Người dùng ${i}`,
    role: i === 0 ? 'ADMIN' : i <= TUTORS ? 'TUTOR' : 'STUDENT',
    status: 'ACTIVE',
  }));
  await prisma.user.createMany({ data: users });
  const profiles = users.slice(1, TUTORS + 1).map((user) => ({
    id: randomUUID(),
    userId: user.id,
    verificationStatus: 'APPROVED',
    hourlyRate: 200000,
    teachingMode: 'ONLINE',
  }));
  await prisma.tutorProfile.createMany({ data: profiles });
  const students = users.slice(TUTORS + 1);
  const origin = Date.now() - 200 * 24 * HOUR;
  const slots = [];
  const bookings = [];
  const payments = [];
  for (let i = 0; i < BOOKINGS; i += 1) {
    const startsAt = new Date(origin + i * (HOUR / 2));
    const endsAt = new Date(startsAt.getTime() + HOUR);
    const tutorProfileId = profiles[i % TUTORS].id;
    const studentId = students[i % students.length].id;
    const slot = { id: randomUUID(), tutorProfileId, startsAt, endsAt, isBooked: true };
    const booking = {
      id: randomUUID(), studentId, tutorProfileId, availabilitySlotId: slot.id,
      startsAt, endsAt, grossAmountSnapshot: 200000, status: 'CONFIRMED',
    };
    slots.push(slot);
    bookings.push(booking);
    if (i % 2 === 0) {
      payments.push({
        bookingId: booking.id, payerId: studentId, amount: 200000,
        platformFeeAmount: 30000, tutorPayoutAmount: 170000, status: 'PAID', paidAt: startsAt,
      });
    }
  }
  for (const [model, rows] of [['availabilitySlot', slots], ['booking', bookings], ['payment', payments]]) {
    for (let i = 0; i < rows.length; i += 2000) {
      await prisma[model].createMany({ data: rows.slice(i, i + 2000) });
    }
  }
  await prisma.notification.createMany({
    data: students.map((user) => ({ userId: user.id, type: 'SYSTEM_ANNOUNCEMENT', title: 'Thử', body: 'Thử' })),
  });
}

async function call(path, token) {
  const started = performance.now();
  const response = await fetch(BASE + path, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  await response.arrayBuffer();
  return { ms: performance.now() - started, ok: response.ok, status: response.status };
}

async function measure(label, path, token, total, concurrency) {
  const results = [];
  let next = 0;
  const started = performance.now();
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < total) {
      next += 1;
      results.push(await call(path, token));
    }
  }));
  const seconds = (performance.now() - started) / 1000;
  const sorted = results.map((item) => item.ms).sort((a, b) => a - b);
  const at = (share) => sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))];
  console.log(
    `| ${label} | ${concurrency} | ${total} | ${at(0.5).toFixed(0)} | ${at(0.95).toFixed(0)} | ${(total / seconds).toFixed(0)} | ${results.filter((item) => !item.ok).length} |`,
  );
}

async function login(email) {
  const response = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  return (await response.json()).accessToken;
}

async function main() {
  execSync('npx prisma migrate deploy', { env, stdio: 'ignore' });
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  await seed(prisma);
  await prisma.$executeRawUnsafe('ANALYZE');
  await prisma.$disconnect();

  const server = spawn(process.execPath, ['dist/src/main.js'], { env, stdio: 'ignore' });
  try {
    for (let i = 0; ; i += 1) {
      const up = await fetch(`${BASE}/tutors/search?pageSize=1`).then((r) => r.ok, () => false);
      if (up) break;
      if (i > 60) throw new Error('API did not start');
      await new Promise((done) => setTimeout(done, 500));
    }
    const admin = await login('user0@perf.test');
    const student = await login(`user${TUTORS + 1}@perf.test`);
    console.log(`${USERS} users, ${TUTORS} tutors, ${BOOKINGS} bookings, ${BOOKINGS / 2} payments`);
    console.log('| Request | Concurrency | Requests | p50 ms | p95 ms | req/s | Errors |');
    console.log('|---|---|---|---|---|---|---|');
    const cases = [
      ['Tutor list', '/tutors/search?page=1&pageSize=12', null],
      ['Tutor text search', '/tutors/search?q=nguoi%20dung%2012', null],
      ['My bookings', '/bookings/me', student],
      ['Notifications', '/notifications/me', student],
      ['Admin summary', '/admin/summary', admin],
      ['Admin users page 1', '/admin/users?page=1&pageSize=20', admin],
      ['Admin bookings page 500', '/admin/bookings?page=500&pageSize=20', admin],
      ['Admin system', '/admin/system', admin],
    ];
    for (const [label, path, token] of cases) {
      for (const concurrency of [1, 20]) await measure(label, path, token, 200, concurrency);
    }
    const memory = process.platform === 'win32'
      ? execSync(`tasklist /FI "PID eq ${server.pid}" /FO CSV /NH`).toString().trim()
      : execSync(`ps -o rss= -p ${server.pid}`).toString().trim();
    console.log(`API process memory after the run: ${memory}`);
  } finally {
    server.kill();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
