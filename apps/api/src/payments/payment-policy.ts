import { Prisma } from '@prisma/client';

export const PLATFORM_FEE_RATE = new Prisma.Decimal('0.15');

export const PLATFORM_FEE_KEY = 'platformFee';

/** The rate an administrator set, or the default. Stored as a percentage. */
export async function platformFeeRate(db: {
  systemSetting?: Prisma.TransactionClient['systemSetting'];
}) {
  const row = await db.systemSetting?.findUnique({
    where: { key: PLATFORM_FEE_KEY },
  });
  const percent = (row?.value as { percent?: unknown } | undefined)?.percent;
  return typeof percent === 'number' && percent >= 0 && percent <= 50
    ? new Prisma.Decimal(percent).div(100)
    : PLATFORM_FEE_RATE;
}

export function calculatePaymentSplit(
  amount: Prisma.Decimal.Value,
  rate: Prisma.Decimal = PLATFORM_FEE_RATE,
) {
  const grossAmount = new Prisma.Decimal(amount);
  const platformFeeAmount = grossAmount.mul(rate).toDecimalPlaces(2);

  return {
    platformFeeAmount,
    tutorPayoutAmount: grossAmount.sub(platformFeeAmount).toDecimalPlaces(2),
  };
}

export function calculateBookingGrossAmount(
  hourlyRate: Prisma.Decimal.Value,
  startsAt: Date,
  endsAt: Date,
) {
  const minutes = Math.max(
    0,
    Math.round((endsAt.getTime() - startsAt.getTime()) / 60000),
  );

  return new Prisma.Decimal(hourlyRate).mul(minutes).div(60).toDecimalPlaces(2);
}
