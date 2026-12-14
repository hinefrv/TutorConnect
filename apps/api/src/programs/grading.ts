/** A question as it was when it was assigned. */
export type Item = {
  id: string;
  type: 'CHOICE' | 'ESSAY';
  prompt: string;
  options: string[];
  answer: number | null;
  points: number;
};

export type Answers = Record<string, number | string>;
export type Scores = Record<string, number>;

/** Keeps only answers that fit a question of this piece of work. */
export function cleanAnswers(items: Item[], answers: unknown): Answers {
  const given = (answers ?? {}) as Record<string, unknown>;
  const clean: Answers = {};
  for (const item of items) {
    const value = given[item.id];
    if (
      item.type === 'CHOICE' &&
      typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= 0 &&
      value < item.options.length
    ) {
      clean[item.id] = value;
    }
    if (item.type === 'ESSAY' && typeof value === 'string') {
      clean[item.id] = value.slice(0, 10_000);
    }
  }
  return clean;
}

/**
 * Marks the multiple-choice questions. The work is finished only when nothing
 * is left for the tutor to read.
 */
export function autoGrade(items: Item[], answers: Answers) {
  const scores: Scores = {};
  for (const item of items) {
    if (item.type !== 'CHOICE') continue;
    scores[item.id] = answers[item.id] === item.answer ? item.points : 0;
  }
  const complete =
    items.length > 0 && items.every((item) => item.type === 'CHOICE');
  return {
    scores,
    complete,
    score: total(scores),
    maxScore: items.reduce((sum, item) => sum + item.points, 0),
  };
}

export const total = (scores: Scores) =>
  Object.values(scores).reduce((sum, value) => sum + value, 0);

/** Results per topic, from marked work only. */
export function topicResults(
  work: Array<{
    topicId: string | null;
    score: number | null;
    maxScore: number | null;
    gradedAt: Date | null;
  }>,
) {
  const sums = new Map<string, { score: number; max: number; count: number }>();
  for (const item of work) {
    if (!item.topicId || !item.gradedAt || !item.maxScore) continue;
    const sum = sums.get(item.topicId) ?? { score: 0, max: 0, count: 0 };
    sum.score += item.score ?? 0;
    sum.max += item.maxScore;
    sum.count += 1;
    sums.set(item.topicId, sum);
  }
  return new Map(
    [...sums].map(([topicId, sum]) => [
      topicId,
      { percent: Math.round((sum.score / sum.max) * 100), count: sum.count },
    ]),
  );
}
