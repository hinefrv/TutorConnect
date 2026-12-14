import { BookingStatus, PaymentStatus, UserRole } from '@prisma/client';

export type EnrollmentStatus =
  | 'ACTIVE'
  | 'AWAITING_PAYMENT'
  | 'REQUESTED'
  | 'COMPLETED'
  | 'DECLINED'
  | 'EXPIRED'
  | 'CANCELLED';

export type LifecycleStage = 'MEMBER' | 'ENROLLING' | 'STUDENT' | 'ALUMNI';

export type LifecycleBooking = {
  status: BookingStatus;
  startsAt: Date;
  endsAt: Date;
  createdAt: Date;
  payment: { status: PaymentStatus } | null;
  cancelledBy: { role: UserRole } | null;
};

/** A request the tutor never answered, or accepted but never paid, in time. */
export function isExpired(booking: LifecycleBooking, now: Date) {
  if (booking.startsAt > now) return false;
  if (booking.status === BookingStatus.PENDING) return true;
  return (
    booking.status === BookingStatus.CONFIRMED &&
    booking.payment?.status !== PaymentStatus.PAID
  );
}

/** The status of one learner-tutor enrollment, derived from its bookings. */
export function enrollmentStatus(
  bookings: LifecycleBooking[],
  now = new Date(),
): EnrollmentStatus {
  const open = bookings.filter(
    (booking) =>
      (booking.status === BookingStatus.PENDING ||
        booking.status === BookingStatus.CONFIRMED) &&
      !isExpired(booking, now),
  );
  const completed = bookings.some(
    (booking) => booking.status === BookingStatus.COMPLETED,
  );
  const paid = open.some(
    (booking) =>
      booking.status === BookingStatus.CONFIRMED &&
      booking.payment?.status === PaymentStatus.PAID,
  );

  if (paid || (completed && open.length)) return 'ACTIVE';
  if (open.some((booking) => booking.status === BookingStatus.CONFIRMED)) {
    return 'AWAITING_PAYMENT';
  }
  if (open.length) return 'REQUESTED';
  if (completed) return 'COMPLETED';

  const latest = [...bookings].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
  )[0];
  if (latest && isExpired(latest, now)) return 'EXPIRED';
  if (latest?.cancelledBy?.role === UserRole.TUTOR) return 'DECLINED';
  return 'CANCELLED';
}

export function lifecycleStage(statuses: EnrollmentStatus[]): LifecycleStage {
  const completed = statuses.includes('COMPLETED');
  const open =
    statuses.includes('REQUESTED') || statuses.includes('AWAITING_PAYMENT');

  if (statuses.includes('ACTIVE') || (open && completed)) return 'STUDENT';
  if (open) return 'ENROLLING';
  if (completed) return 'ALUMNI';
  return 'MEMBER';
}
