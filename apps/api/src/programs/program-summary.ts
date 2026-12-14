import {
  BookingStatus,
  PaymentStatus,
  Prisma,
  ProgramEnrollmentStatus,
} from '@prisma/client';

export type SessionFacts = {
  status: BookingStatus;
  payment: {
    status: PaymentStatus;
    amount: Prisma.Decimal | number;
  } | null;
};

/** What the sessions say about a course, whatever was stored. */
export function summarise(
  status: ProgramEnrollmentStatus,
  bookings: SessionFacts[],
) {
  const completed = bookings.filter(
    (item) => item.status === BookingStatus.COMPLETED,
  ).length;
  const upcoming = bookings.filter(
    (item) =>
      item.status === BookingStatus.PENDING ||
      item.status === BookingStatus.CONFIRMED,
  ).length;
  // Cancelled too late to be refunded: the session is spent.
  const forfeited = bookings.filter(
    (item) =>
      item.status === BookingStatus.CANCELLED &&
      item.payment?.status === PaymentStatus.PAID,
  ).length;
  const money = (wanted: PaymentStatus) =>
    bookings.reduce(
      (sum, item) =>
        sum +
        (item.payment?.status === wanted ? Number(item.payment.amount) : 0),
      0,
    );
  const state: ProgramEnrollmentStatus | 'COMPLETED' =
    status === ProgramEnrollmentStatus.ACTIVE && !upcoming
      ? completed
        ? 'COMPLETED'
        : 'CANCELLED'
      : status;
  return {
    state,
    completed,
    upcoming,
    forfeited,
    refundedSessions: bookings.length - completed - upcoming - forfeited,
    paid: money(PaymentStatus.PAID),
    refunded: money(PaymentStatus.REFUNDED),
  };
}
