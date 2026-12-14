import { BookingStatus, PaymentStatus, UserRole } from '@prisma/client';
import { learnerCapabilities } from '../access/access-policy';
import {
  enrollmentStatus,
  LifecycleBooking,
  lifecycleStage,
} from './lifecycle';

const now = new Date('2026-06-10T00:00:00Z');
const future = new Date('2026-06-11T00:00:00Z');
const past = new Date('2026-06-09T00:00:00Z');

function booking(
  status: BookingStatus,
  extra: Partial<LifecycleBooking> = {},
): LifecycleBooking {
  return {
    status,
    startsAt: future,
    endsAt: future,
    createdAt: past,
    payment: null,
    cancelledBy: null,
    ...extra,
  };
}

const paid = { payment: { status: PaymentStatus.PAID } };

describe('enrollmentStatus', () => {
  it.each([
    ['REQUESTED', [booking('PENDING')]],
    ['AWAITING_PAYMENT', [booking('CONFIRMED')]],
    ['ACTIVE', [booking('CONFIRMED', paid)]],
    ['ACTIVE', [booking('COMPLETED'), booking('PENDING')]],
    ['COMPLETED', [booking('COMPLETED'), booking('CANCELLED')]],
    [
      'DECLINED',
      [booking('CANCELLED', { cancelledBy: { role: UserRole.TUTOR } })],
    ],
    [
      'CANCELLED',
      [booking('CANCELLED', { cancelledBy: { role: UserRole.STUDENT } })],
    ],
    ['EXPIRED', [booking('PENDING', { startsAt: past })]],
    ['EXPIRED', [booking('CONFIRMED', { startsAt: past })]],
    // Paid but not yet marked complete by the tutor is still running.
    ['ACTIVE', [booking('CONFIRMED', { ...paid, startsAt: past })]],
  ] as const)('is %s', (expected, bookings) => {
    expect(enrollmentStatus([...bookings], now)).toBe(expected);
  });
});

describe('lifecycleStage', () => {
  it.each([
    ['MEMBER', []],
    ['MEMBER', ['DECLINED', 'CANCELLED']],
    ['ENROLLING', ['REQUESTED', 'DECLINED']],
    ['ENROLLING', ['AWAITING_PAYMENT']],
    ['STUDENT', ['ACTIVE', 'REQUESTED']],
    ['STUDENT', ['COMPLETED', 'REQUESTED']],
    ['ALUMNI', ['COMPLETED', 'DECLINED']],
  ] as const)('is %s', (expected, statuses) => {
    expect(lifecycleStage([...statuses])).toBe(expected);
  });
});

describe('learnerCapabilities', () => {
  const learner = {
    userId: null,
    managerId: 'mother',
    grants: [
      { userId: 'father', level: 'VIEW' as const, revokedAt: null },
      { userId: 'former', level: 'MANAGE' as const, revokedAt: past },
    ],
  };

  it('gives the manager everything and a follower lessons only', () => {
    expect(learnerCapabilities('mother', learner)).toContain('payments:manage');
    expect(learnerCapabilities('father', learner)).toEqual(['lessons:view']);
  });

  it('gives strangers and revoked grants nothing', () => {
    expect(learnerCapabilities('stranger', learner)).toEqual([]);
    expect(learnerCapabilities('former', learner)).toEqual([]);
  });
});
