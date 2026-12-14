import {
  BookingStatus,
  PaymentStatus,
  ProgramEnrollmentStatus,
} from '@prisma/client';
import { autoGrade, cleanAnswers, Item, topicResults } from './grading';
import { isLate, scheduleDates, sessionAmounts } from './program-policy';
import { summarise } from './program-summary';

describe('course schedule and money', () => {
  // Monday 2026-12-14, 08:00 in Vietnam.
  const now = new Date('2026-12-14T01:00:00Z');

  it('books the chosen weekdays in Vietnam time, a day ahead at least', () => {
    const dates = scheduleDates(
      {
        startDate: new Date('2026-12-01T00:00:00Z'),
        weekdays: [1, 4],
        startTime: '07:00',
        count: 3,
      },
      now,
    );

    // Today's and Thursday's 07:00: today is too soon.
    expect(dates.map((date) => date.toISOString())).toEqual([
      '2026-12-17T00:00:00.000Z',
      '2026-12-21T00:00:00.000Z',
      '2026-12-24T00:00:00.000Z',
    ]);
  });

  it('splits a price so the parts add up', () => {
    const parts = sessionAmounts(5_000_000, 24).map(Number);

    expect(parts).toHaveLength(24);
    expect(parts.reduce((sum, part) => sum + part, 0)).toBe(5_000_000);
    expect(new Set(parts.slice(0, -1))).toEqual(new Set([208_333]));
  });

  it('counts a cancellation as late inside the notice period only', () => {
    const at = (hours: number) => new Date(now.getTime() + hours * 3_600_000);

    expect(isLate(at(23), 24, now)).toBe(true);
    expect(isLate(at(25), 24, now)).toBe(false);
    expect(isLate(at(1), 0, now)).toBe(false);
  });

  it('derives the state of a course from its sessions', () => {
    const session = (status: BookingStatus, paid: PaymentStatus) => ({
      status,
      payment: { status: paid, amount: 100 },
    });
    const done = summarise(ProgramEnrollmentStatus.ACTIVE, [
      session(BookingStatus.COMPLETED, PaymentStatus.PAID),
      session(BookingStatus.CANCELLED, PaymentStatus.PAID),
      session(BookingStatus.CANCELLED, PaymentStatus.REFUNDED),
    ]);

    expect(done).toMatchObject({
      state: 'COMPLETED',
      completed: 1,
      forfeited: 1,
      refundedSessions: 1,
      paid: 200,
      refunded: 100,
    });
    expect(
      summarise(ProgramEnrollmentStatus.ACTIVE, [
        session(BookingStatus.CANCELLED, PaymentStatus.REFUNDED),
      ]).state,
    ).toBe('CANCELLED');
  });
});

describe('marking', () => {
  const choice: Item = {
    id: 'a',
    type: 'CHOICE',
    prompt: '?',
    options: ['x', 'y'],
    answer: 1,
    points: 3,
  };
  const essay: Item = {
    ...choice,
    id: 'b',
    type: 'ESSAY',
    options: [],
    answer: null,
  };

  it('drops answers that fit no question', () => {
    expect(cleanAnswers([choice, essay], { a: 2, b: 5, c: 'z', d: 0 })).toEqual(
      {},
    );
  });

  it('finishes a multiple-choice paper but waits on an essay', () => {
    expect(autoGrade([choice], { a: 1 })).toMatchObject({
      complete: true,
      score: 3,
      maxScore: 3,
    });
    expect(autoGrade([choice, essay], { a: 0 })).toMatchObject({
      complete: false,
      score: 0,
    });
    expect(autoGrade([], {}).complete).toBe(false);
  });

  it('adds up marked work per topic', () => {
    const at = new Date();
    const results = topicResults([
      { topicId: 't', score: 3, maxScore: 10, gradedAt: at },
      { topicId: 't', score: 9, maxScore: 10, gradedAt: at },
      { topicId: 't', score: null, maxScore: null, gradedAt: null },
      { topicId: null, score: 1, maxScore: 1, gradedAt: at },
    ]);

    expect([...results]).toEqual([['t', { percent: 60, count: 2 }]]);
  });
});
