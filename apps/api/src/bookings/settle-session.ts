import { BadRequestException } from '@nestjs/common';
import {
  BookingStatus,
  PaymentStatus,
  PayoutStatus,
  Prisma,
} from '@prisma/client';

type Settled = {
  id: string;
  tutorProfileId: string;
  availabilitySlotId: string;
};

/** Moves a held payout into the tutor's wallet, at most once. */
export async function releasePayout(
  tx: Prisma.TransactionClient,
  booking: Settled,
) {
  const payment = await tx.payment.findUnique({
    where: { bookingId: booking.id },
  });
  if (!payment) return;
  const { count } = await tx.payment.updateMany({
    where: {
      id: payment.id,
      status: PaymentStatus.PAID,
      payoutStatus: PayoutStatus.HELD,
    },
    data: {
      payoutStatus: PayoutStatus.RELEASED,
      revenueReleasedAt: new Date(),
    },
  });
  if (!count) return;
  await tx.tutorWallet.upsert({
    where: { tutorProfileId: booking.tutorProfileId },
    create: {
      tutorProfileId: booking.tutorProfileId,
      availableBalance: payment.tutorPayoutAmount,
      currency: payment.currency,
    },
    update: { availableBalance: { increment: payment.tutorPayoutAmount } },
  });
}

/**
 * Cancels one lesson. A charged cancellation keeps the payment and releases it
 * to the tutor; otherwise a paid lesson is refunded in full.
 */
export async function cancelSession(
  tx: Prisma.TransactionClient,
  booking: Settled,
  input: { actorId: string; reason?: string; charge: boolean },
) {
  // Only one of two simultaneous cancellations gets past this line.
  const { count } = await tx.booking.updateMany({
    where: {
      id: booking.id,
      status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
    },
    data: {
      status: BookingStatus.CANCELLED,
      cancellationReason: input.reason,
      cancelledById: input.actorId,
      cancelledAt: new Date(),
    },
  });
  if (!count) throw new BadRequestException('booking cannot be cancelled');
  await tx.availabilitySlot.update({
    where: { id: booking.availabilitySlotId },
    data: { isBooked: false },
  });

  const payment = await tx.payment.findUnique({
    where: { bookingId: booking.id },
  });
  if (payment?.status === PaymentStatus.PAID) {
    if (input.charge) {
      await releasePayout(tx, booking);
      return;
    }
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: PaymentStatus.REFUNDED,
        payoutStatus: PayoutStatus.REFUNDED,
        refundedAt: new Date(),
        refundReason: input.reason ?? 'booking cancelled before completion',
      },
    });
  } else if (payment?.status === PaymentStatus.PENDING) {
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: PaymentStatus.CANCELLED,
        payoutStatus: PayoutStatus.CANCELLED,
      },
    });
  }
}
