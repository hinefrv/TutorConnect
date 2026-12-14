/** Chunking and ranking. Pure functions, so retrieval can be measured. */

export type Locator = {
  recordingId?: string;
  startMs?: number;
  endMs?: number;
  page?: number;
  section?: string;
};
export type Chunk = { text: string; locator: Locator };

/** Roughly 200 tokens of Vietnamese: well inside the embedding model's limit. */
export const CHUNK_CHARS = 700;

/**
 * Groups spoken lines into passages that keep their timestamp. The last line of
 * one passage opens the next, so an explanation cut in two is found by either.
 */
export function chunkLines(
  lines: Array<{ startMs: number; endMs: number; text: string }>,
  recordingId: string,
  limit = CHUNK_CHARS,
): Chunk[] {
  const chunks: Chunk[] = [];
  let group: typeof lines = [];
  const size = () => group.reduce((sum, line) => sum + line.text.length + 1, 0);
  const flush = () => {
    if (!group.length) return;
    chunks.push({
      text: group.map((line) => line.text).join(' '),
      locator: {
        recordingId,
        startMs: group[0].startMs,
        endMs: group[group.length - 1].endMs,
      },
    });
  };
  let fresh = 0;
  for (const line of lines) {
    if (fresh && size() + line.text.length > limit) {
      flush();
      const last = group[group.length - 1];
      group = last.text.length < limit / 2 ? [last] : [];
      fresh = 0;
    }
    group.push(line);
    fresh += 1;
  }
  if (fresh) flush();
  return chunks;
}

/** Splits prose at paragraph, then sentence, boundaries. */
export function chunkText(
  text: string,
  locator: Locator = {},
  limit = CHUNK_CHARS,
): Chunk[] {
  const pieces = text
    .split(/\n+|(?<=[.!?])\s+/)
    .map((piece) => piece.trim())
    .filter(Boolean)
    .flatMap((piece) =>
      piece.length <= limit
        ? [piece]
        : (piece.match(new RegExp(`.{1,${limit}}(\\s|$)|.{1,${limit}}`, 'g')) ??
          []),
    );
  const chunks: Chunk[] = [];
  let current = '';
  for (const piece of pieces) {
    if (current && current.length + piece.length + 1 > limit) {
      chunks.push({ text: current, locator });
      current = '';
    }
    current = current ? `${current} ${piece.trim()}` : piece.trim();
  }
  if (current) chunks.push({ text: current, locator });
  return chunks;
}

/** Lower case without diacritics: learners often type without them. */
export const fold = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();

const STOPWORDS = new Set(
  (
    'la gi cua va cac nhung mot nhu the nao cho toi em anh chi co khong duoc trong ve ' +
    'thi ma voi de o da se dang hay ra sao bai phan noi hoi giup cach lam khi nay do kia ' +
    'thay gia su hoc buoi a u vay roi nhe day ay con lai tu den'
  ).split(' '),
);

export const words = (value: string) =>
  fold(value)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

export const contentWords = (value: string) =>
  words(value).filter((word) => !STOPWORDS.has(word));

/** Vietnamese compounds are pairs of syllables, so pairs count as terms too. */
const terms = (value: string) => {
  const list = words(value);
  return [
    ...list.filter((word) => !STOPWORDS.has(word)),
    ...list.slice(1).map((word, i) => `${list[i]}_${word}`),
  ];
};

export function bm25(query: string, texts: string[]) {
  const documents = texts.map(terms);
  const average =
    documents.reduce((sum, item) => sum + item.length, 0) /
    (documents.length || 1);
  const counts = documents.map((list) => {
    const map = new Map<string, number>();
    for (const term of list) map.set(term, (map.get(term) ?? 0) + 1);
    return map;
  });
  const wanted = [...new Set(terms(query))];
  const weights = wanted.map((term) => {
    const found = counts.filter((map) => map.has(term)).length;
    return Math.log(1 + (texts.length - found + 0.5) / (found + 0.5));
  });
  return counts.map((map, i) =>
    wanted.reduce((sum, term, t) => {
      const frequency = map.get(term) ?? 0;
      return (
        sum +
        (weights[t] * frequency * 2.2) /
          (frequency +
            1.2 * (0.25 + (0.75 * documents[i].length) / (average || 1)))
      );
    }, 0),
  );
}

/** Share of the query's meaningful words that the passage contains. */
export function coverage(query: string, text: string) {
  const wanted = [...new Set(contentWords(query))];
  if (!wanted.length) return 0;
  const present = new Set(words(text));
  return wanted.filter((word) => present.has(word)).length / wanted.length;
}

/** For unit vectors the dot product is the cosine. */
export const dot = (a: number[], b: number[]) =>
  a.length === b.length
    ? a.reduce((sum, value, i) => sum + value * b[i], 0)
    : 0;

export type Gate = { minCosine: number; minCoverage: number };
/** Calibrated with eval/retrieval-eval.ts; see the Phase 6 report. */
export const DEFAULT_GATE: Gate = { minCosine: 0.86, minCoverage: 0.6 };

/**
 * Fuses the keyword and the meaning rankings (reciprocal rank fusion) and
 * returns nothing when no passage is close enough to count as evidence.
 */
export function rank(
  query: string,
  queryVector: number[] | null,
  passages: Array<{ text: string; embedding: number[] }>,
  limit: number,
  gate: Gate = DEFAULT_GATE,
) {
  const lexical = bm25(
    query,
    passages.map((item) => item.text),
  );
  const scored = passages.map((item, index) => ({
    index,
    lexical: lexical[index],
    cosine:
      queryVector && item.embedding.length
        ? dot(queryVector, item.embedding)
        : 0,
    covered: coverage(query, item.text),
    score: 0,
  }));
  for (const key of ['lexical', 'cosine'] as const) {
    [...scored]
      .filter((item) => item[key] > 0)
      .sort((a, b) => b[key] - a[key])
      .forEach((item, position) => (item.score += 1 / (60 + position)));
  }
  return scored
    .filter(
      (item) =>
        item.cosine >= gate.minCosine ||
        (item.covered >= gate.minCoverage && item.lexical > 0),
    )
    .sort((a, b) => b.score - a.score || b.cosine - a.cosine)
    .slice(0, limit);
}
