import { isMinor, learnerCapabilities } from './access-policy';

const learner = (over: object = {}) => ({
  userId: 'learner' as string | null,
  managerId: 'learner',
  grants: [] as Array<{
    userId: string;
    level: 'VIEW' | 'MANAGE';
    scopes?: string[];
    revokedAt: Date | null;
  }>,
  ...over,
});
const link = (scopes: string[] = [], revokedAt: Date | null = null) => ({
  userId: 'parent',
  level: 'VIEW' as const,
  scopes,
  revokedAt,
});

describe('learnerCapabilities', () => {
  it('gives an unrelated account nothing', () => {
    expect(learnerCapabilities('stranger', learner())).toEqual([]);
  });

  it('gives a follower the schedule, plus only what was shared', () => {
    const can = (scopes: string[]) =>
      learnerCapabilities('parent', learner({ grants: [link(scopes)] }));
    expect(can([])).toEqual(['lessons:view']);
    expect(can(['recordings'])).toEqual(['lessons:view', 'records:view']);
    expect(can(['payments'])).toEqual(['lessons:view', 'payments:view']);
  });

  it('gives nothing once the link is revoked', () => {
    const revoked = learner({ grants: [link(['recordings'], new Date())] });
    expect(learnerCapabilities('parent', revoked)).toEqual([]);
  });

  it('lets a manager act only for a learner without an account', () => {
    const child = learner({ userId: null, managerId: 'parent' });
    expect(learnerCapabilities('parent', child)).toContain('lessons:manage');
    const grown = learner({ managerId: 'parent' });
    expect(learnerCapabilities('parent', grown)).not.toContain(
      'lessons:manage',
    );
  });
});

describe('isMinor', () => {
  const now = new Date('2026-12-14T00:00:00Z');
  it('turns adult on the eighteenth birthday', () => {
    expect(isMinor(new Date('2008-12-15'), now)).toBe(true);
    expect(isMinor(new Date('2008-12-14'), now)).toBe(false);
  });
  it('does not guess without a birth date', () => {
    expect(isMinor(null, now)).toBeNull();
  });
});
