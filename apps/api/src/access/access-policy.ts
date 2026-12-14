import { AccessLevel } from '@prisma/client';

export type LearnerCapability =
  | 'lessons:view'
  | 'lessons:manage'
  | 'records:view'
  | 'payments:view'
  | 'payments:manage';

/** What a learner may choose to share on top of the schedule and journal. */
export const SHARE_SCOPES = ['recordings', 'payments'] as const;
export type ShareScope = (typeof SHARE_SCOPES)[number];

const FULL: LearnerCapability[] = [
  'lessons:view',
  'lessons:manage',
  'records:view',
  'payments:view',
  'payments:manage',
];

export type LearnerAccessFacts = {
  userId: string | null;
  managerId: string;
  grants: Array<{
    userId: string;
    level: AccessLevel;
    scopes?: string[];
    revokedAt: Date | null;
  }>;
};

/**
 * What one account may do with one learner's data. Every read of learning data
 * goes through here; an account with no relationship gets nothing.
 */
export function learnerCapabilities(
  viewerId: string,
  learner: LearnerAccessFacts,
): LearnerCapability[] {
  if (learner.userId === viewerId) return [...FULL];
  if (learner.managerId === viewerId) {
    // A manager acts for a learner who has no account. Once the learner has
    // one, the manager follows and does not study in their place.
    return learner.userId === null
      ? [...FULL]
      : ['lessons:view', 'records:view', 'payments:view'];
  }

  const grant = learner.grants.find(
    (item) => item.userId === viewerId && !item.revokedAt,
  );
  if (!grant) return [];
  if (grant.level === AccessLevel.MANAGE) return [...FULL];

  const capabilities: LearnerCapability[] = ['lessons:view'];
  if (grant.scopes?.includes('recordings')) capabilities.push('records:view');
  if (grant.scopes?.includes('payments')) capabilities.push('payments:view');
  return capabilities;
}

/** Age in whole years; null when the birth date was never given. */
export function isMinor(birthDate: Date | null, now = new Date()) {
  if (!birthDate) return null;
  const adult = new Date(birthDate);
  adult.setUTCFullYear(adult.getUTCFullYear() + 18);
  return adult.getTime() > now.getTime();
}
