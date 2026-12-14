import { emptyContent } from '../intelligence/report';
import { buildReport, periodRange, ReportLesson } from './study-report';

const lesson = (over: Partial<ReportLesson> = {}): ReportLesson => ({
  id: 'b1',
  status: 'COMPLETED',
  startsAt: new Date('2026-12-09T12:00:00Z'),
  subject: 'Toán',
  tutorName: 'Gia sư',
  startedAt: new Date('2026-12-09T12:00:00Z'),
  endedAt: new Date('2026-12-09T13:00:00Z'),
  joinedAt: new Date('2026-12-09T12:01:00Z'),
  published: null,
  payment: { status: 'PAID', amount: 200000 },
  ...over,
});

describe('periodRange', () => {
  it('runs Monday to Monday in Vietnam time', () => {
    const range = periodRange('week', '2026-12-13')!; // a Sunday
    expect(range.from.toISOString()).toBe('2026-12-06T17:00:00.000Z');
    expect(range.to.toISOString()).toBe('2026-12-13T17:00:00.000Z');
  });
  it('covers a whole calendar month', () => {
    const range = periodRange('month', '2026-12-14')!;
    expect(range.from.toISOString()).toBe('2026-11-30T17:00:00.000Z');
    expect(range.to.toISOString()).toBe('2026-12-31T17:00:00.000Z');
  });
  it('rejects a date that does not exist', () => {
    expect(periodRange('week', '2026-99-99')).toBeNull();
  });
});

describe('buildReport', () => {
  it('counts only lessons that were held, and keeps cancellations apart', () => {
    const report = buildReport(
      [
        lesson(),
        lesson({
          id: 'b2',
          status: 'CANCELLED',
          startedAt: null,
          endedAt: null,
          joinedAt: null,
          payment: { status: 'REFUNDED', amount: 200000 },
        }),
      ],
      true,
    );
    expect(report.totals).toMatchObject({
      scheduled: 1,
      held: 1,
      cancelled: 1,
      checkedIn: 1,
      minutes: 60,
    });
    expect(report.bySubject).toEqual([
      { name: 'Toán', lessons: 1, minutes: 60 },
    ]);
    expect(report.tuition).toEqual({
      paid: 200000,
      pending: 0,
      refunded: 200000,
    });
  });

  it('uses published content only, and hides tuition without permission', () => {
    const published = {
      ...emptyContent(),
      topics: [
        {
          id: 't',
          text: 'Phương trình bậc hai',
          source: 'tutor' as const,
          recordingId: null,
          segmentId: null,
          at: null,
          quote: null,
        },
      ],
      homework: 'Câu 1 trang 10',
    };
    const report = buildReport(
      [lesson({ published }), lesson({ id: 'b2' })],
      false,
    );
    expect(report.topics.map((item) => item.text)).toEqual([
      'Phương trình bậc hai',
    ]);
    expect(report.homework).toHaveLength(1);
    expect(report.totals.published).toBe(1);
    expect(report.tuition).toBeNull();
  });
});
