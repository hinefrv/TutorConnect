/** The shape of a lesson report and the rules that keep it tied to the lesson. */
export const SECTIONS = [
  'overview',
  'topics',
  'keyKnowledge',
  'definitions',
  'review',
  'exercises',
  'unclear',
] as const;
export type Section = (typeof SECTIONS)[number];

export type ReportItem = {
  id: string;
  text: string;
  source: 'ai' | 'tutor';
  recordingId: string | null;
  segmentId: string | null;
  /** Seconds into that recording. */
  at: number | null;
  quote: string | null;
};

export type ReportContent = Record<Section, ReportItem[]> & {
  tutorComment: string;
  homework: string;
  nextPlan: string;
};

export const emptyContent = (): ReportContent => ({
  overview: [],
  topics: [],
  keyKnowledge: [],
  definitions: [],
  review: [],
  exercises: [],
  unclear: [],
  tutorComment: '',
  homework: '',
  nextPlan: '',
});

export type SourceLine = {
  /** Number the model cites. */
  n: number;
  segmentId: string;
  recordingId: string;
  startMs: number;
  text: string;
};

export type RawItem = { text: string; refs: number[]; quote: string };
export type RawSummary = Record<Section, RawItem[]>;

const simplify = (value: string) =>
  value
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Where an item comes from, or null when the transcript does not bear it out.
 * The quote must be found word for word in a cited line (or across it and its
 * neighbour, since sentences run over segment boundaries).
 */
export function ground(item: RawItem, lines: SourceLine[]) {
  const quote = simplify(item.quote ?? '');
  if (quote.split(' ').length < 3 || !item.text?.trim()) return null;
  for (const ref of item.refs ?? []) {
    const index = lines.findIndex((line) => line.n === ref);
    if (index < 0) continue;
    for (const window of [
      [index, index + 1],
      [index - 1, index + 1],
      [index, index + 2],
    ]) {
      const slice = lines.slice(Math.max(0, window[0]), window[1]);
      if (simplify(slice.map((line) => line.text).join(' ')).includes(quote)) {
        return lines[index];
      }
    }
  }
  return null;
}

/** Keeps only the items the transcript supports, and says how many it dropped. */
export function toContent(
  raw: RawSummary,
  lines: SourceLine[],
  newId: () => string,
) {
  const content = emptyContent();
  let dropped = 0;
  for (const section of SECTIONS) {
    const seen = new Set<string>();
    for (const item of raw[section] ?? []) {
      const line = ground(item, lines);
      if (!line) {
        dropped += 1;
        continue;
      }
      const key = simplify(item.text);
      if (seen.has(key)) continue;
      seen.add(key);
      content[section].push({
        id: newId(),
        text: item.text.trim(),
        source: 'ai',
        recordingId: line.recordingId,
        segmentId: line.segmentId,
        at: Math.floor(line.startMs / 1000),
        quote: item.quote.trim(),
      });
    }
  }
  return { content, dropped };
}

/** New machine text replaces old machine text; what the tutor wrote stays. */
export function mergeDraft(
  current: ReportContent,
  generated: ReportContent,
): ReportContent {
  const next = { ...current };
  for (const section of SECTIONS) {
    next[section] = [
      ...generated[section],
      ...current[section].filter((item) => item.source === 'tutor'),
    ];
  }
  return next;
}

/**
 * Applies the tutor's edit. Links to the transcript are copied from what is
 * already stored, so a request cannot invent a source for its own words.
 */
export function applyEdit(
  current: ReportContent,
  edit: Partial<Record<Section, Array<{ id: string; text: string }>>> & {
    tutorComment?: string;
    homework?: string;
    nextPlan?: string;
  },
  newId: () => string,
): ReportContent {
  const next = { ...current };
  for (const section of SECTIONS) {
    const items = edit[section];
    if (!items) continue;
    next[section] = items
      .filter((item) => item.text.trim())
      .map((item) => {
        const known = current[section].find((entry) => entry.id === item.id);
        const text = item.text.trim();
        if (!known) {
          return {
            id: newId(),
            text,
            source: 'tutor' as const,
            recordingId: null,
            segmentId: null,
            at: null,
            quote: null,
          };
        }
        return {
          ...known,
          text,
          source: text === known.text ? known.source : ('tutor' as const),
        };
      });
  }
  next.tutorComment = edit.tutorComment?.trim() ?? current.tutorComment;
  next.homework = edit.homework?.trim() ?? current.homework;
  next.nextPlan = edit.nextPlan?.trim() ?? current.nextPlan;
  return next;
}

/** Removes every trace of a deleted recording: links and quoted words. */
export function scrubRecording(
  content: ReportContent,
  recordingId: string,
): ReportContent {
  const next = { ...content };
  for (const section of SECTIONS) {
    next[section] = content[section].map((item) =>
      item.recordingId === recordingId
        ? {
            ...item,
            recordingId: null,
            segmentId: null,
            at: null,
            quote: null,
          }
        : item,
    );
  }
  return next;
}

/** For readers who may see the report but not the recording behind it. */
export function withoutSources(content: ReportContent): ReportContent {
  const next = { ...content };
  for (const section of SECTIONS) {
    next[section] = content[section].map((item) => ({
      ...item,
      recordingId: null,
      segmentId: null,
      at: null,
      quote: null,
    }));
  }
  return next;
}
