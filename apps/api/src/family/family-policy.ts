import { PrismaService } from '../prisma/prisma.service';

/** The data-protection rules an administrator may tune. */
export type FamilyPolicy = {
  invitationDays: number;
  maxFollowers: number;
  /** A link to someone under 18 also needs an administrator's check. */
  verifyMinorLinks: boolean;
  /** Off hides recordings and transcripts from every follower at once. */
  followerRecordings: boolean;
};

export const DEFAULT_FAMILY_POLICY: FamilyPolicy = {
  invitationDays: 7,
  maxFollowers: 4,
  verifyMinorLinks: true,
  followerRecordings: true,
};

const KEY = 'family';

export async function readFamilyPolicy(
  prisma: PrismaService,
): Promise<FamilyPolicy> {
  const row = await prisma.systemSetting.findUnique({ where: { key: KEY } });
  return {
    ...DEFAULT_FAMILY_POLICY,
    ...(row?.value as Partial<FamilyPolicy> | undefined),
  };
}

export async function writeFamilyPolicy(
  prisma: PrismaService,
  change: Partial<FamilyPolicy>,
) {
  const value = { ...(await readFamilyPolicy(prisma)), ...change };
  await prisma.systemSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value },
    update: { value },
  });
  return value;
}
