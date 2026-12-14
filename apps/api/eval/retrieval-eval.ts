/**
 * Measures retrieval on a labelled Vietnamese set with the real local model.
 * No cloud calls. Needs the speech service running (it serves /embed).
 *
 *   npx ts-node --transpile-only eval/retrieval-eval.ts
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { embed } from '../src/knowledge/local-models';
import { DEFAULT_GATE, Gate, rank } from '../src/knowledge/text-search';

type Question = { q: string; answer: number | null };

async function main() {
  const set = JSON.parse(
    readFileSync(join(__dirname, 'retrieval-set.json'), 'utf8'),
  ) as { passages: string[]; questions: Question[] };

  const started = Date.now();
  const passages = await embed(set.passages, 'passage');
  if (!passages) throw new Error('the speech service is not answering /embed');
  const indexMs = Date.now() - started;
  const vectors: number[][] = [];
  const times: number[] = [];
  for (const { q } of set.questions) {
    const from = Date.now();
    vectors.push((await embed([q], 'query'))!.vectors[0]);
    times.push(Date.now() - from);
  }
  times.sort((a, b) => a - b);

  const rows = set.passages.map((text, i) => ({
    text,
    embedding: passages.vectors[i],
  }));
  // Every other question tunes the gate, the rest report on it.
  const tune = (_: Question, i: number) => i % 2 === 0;
  const test = (_: Question, i: number) => i % 2 === 1;

  function measure(
    gate: Gate,
    mode: 'hybrid' | 'keyword' | 'meaning',
    part: (q: Question, i: number) => boolean,
  ) {
    let answerable = 0;
    let first = 0;
    let top5 = 0;
    let reciprocal = 0;
    let unanswerable = 0;
    let rejected = 0;
    set.questions.forEach((question, i) => {
      if (!part(question, i)) return;
      const found = rank(
        question.q,
        mode === 'keyword' ? null : vectors[i],
        rows.map((row) => (mode === 'meaning' ? { ...row, text: '' } : row)),
        5,
        gate,
      );
      if (question.answer === null) {
        unanswerable += 1;
        if (!found.length) rejected += 1;
        return;
      }
      answerable += 1;
      const at = found.findIndex((item) => item.index === question.answer);
      if (at === 0) first += 1;
      if (at >= 0) {
        top5 += 1;
        reciprocal += 1 / (at + 1);
      }
    });
    return {
      recallAt1: first / answerable,
      recallAt5: top5 / answerable,
      mrr: reciprocal / answerable,
      rejection: rejected / unanswerable,
      answerable,
      unanswerable,
    };
  }

  const percent = (value: number) => `${(value * 100).toFixed(1)}%`;
  const line = (name: string, m: ReturnType<typeof measure>) =>
    console.log(
      `${name.padEnd(34)} R@1 ${percent(m.recallAt1).padStart(6)}  R@5 ${percent(m.recallAt5).padStart(6)}  MRR ${m.mrr.toFixed(3)}  rejects ${percent(m.rejection).padStart(6)}`,
    );

  console.log(
    `${set.passages.length} passages, ${set.questions.length} questions; index ${indexMs} ms; query embed p50 ${times[Math.floor(times.length / 2)]} ms, p95 ${times[Math.ceil(times.length * 0.95) - 1]} ms\n`,
  );

  console.log('Gate search on the tuning half:');
  const candidates: Array<Gate & { score: number }> = [];
  for (const minCosine of [0.8, 0.82, 0.83, 0.84, 0.85, 0.86, 0.87, 0.88]) {
    for (const minCoverage of [0.5, 0.6, 0.7, 0.8, 1]) {
      const m = measure({ minCosine, minCoverage }, 'hybrid', tune);
      candidates.push({
        minCosine,
        minCoverage,
        score: m.recallAt5 + m.rejection,
      });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  for (const gate of candidates.slice(0, 5)) {
    line(
      `  cos>=${gate.minCosine} cov>=${gate.minCoverage}`,
      measure(gate, 'hybrid', tune),
    );
  }

  console.log(
    `\nHeld-out half with the configured gate (cos>=${DEFAULT_GATE.minCosine}, cov>=${DEFAULT_GATE.minCoverage}):`,
  );
  line('  hybrid', measure(DEFAULT_GATE, 'hybrid', test));
  line(
    '  keywords only (service down)',
    measure(DEFAULT_GATE, 'keyword', test),
  );
  line('  meaning only', measure(DEFAULT_GATE, 'meaning', test));
  const open = { minCosine: 0, minCoverage: 0 };
  console.log('\nRanking alone, no evidence gate:');
  line('  hybrid', measure(open, 'hybrid', test));
  line('  keywords only', measure(open, 'keyword', test));
  line('  meaning only', measure(open, 'meaning', test));
}

void main();
