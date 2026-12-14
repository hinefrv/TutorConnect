import { ground, SourceLine } from './report';
import { chunk, cost, maskContacts, supportsEffort } from './summarizer';

const lines: SourceLine[] = [
  'phương trình bậc hai có dạng a x bình',
  'cộng b x cộng c bằng không với a khác không',
].map((text, index) => ({
  n: index + 1,
  segmentId: `s${index}`,
  recordingId: 'r',
  startMs: index * 5000,
  text,
}));
const item = (quote: string, refs = [1]) => ({ text: 'Một ý.', refs, quote });

describe('lesson report grounding', () => {
  it('accepts only words that were said, where they are cited', () => {
    expect(ground(item('Phương trình, bậc hai'), lines)?.segmentId).toBe('s0');
    // A sentence running over into the next segment.
    expect(ground(item('a x bình cộng b x'), lines)?.segmentId).toBe('s0');
    expect(ground(item('định lý vi ét'), lines)).toBeNull();
    expect(ground(item('phương trình bậc hai', [9]), lines)).toBeNull();
    // One or two words prove nothing.
    expect(ground(item('bậc hai'), lines)).toBeNull();
  });

  it('keeps whole lines when it splits a long lesson', () => {
    const pieces = chunk(lines, 40);
    expect(pieces).toHaveLength(2);
    expect(pieces.flat()).toEqual(lines);
  });

  it('masks contact details and prices long requests higher', () => {
    expect(maskContacts('gọi 0912 345 678 hoặc a.b@x.vn nhé')).toBe(
      'gọi [số điện thoại] hoặc [email] nhé',
    );
    expect(
      maskContacts('gọi không chín một hai ba bốn năm sáu bảy tám nhé'),
    ).toBe('gọi [số điện thoại] nhé');
    expect(maskContacts('một hai ba bốn là các số đầu')).toBe(
      'một hai ba bốn là các số đầu',
    );
    expect(maskContacts('số 123456 và năm 2026')).toBe('số 123456 và năm 2026');
    const usage = {
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    };
    expect(
      cost('claude-haiku-5-5', { ...usage, inputTokens: 1_000_000 }),
    ).toBeCloseTo(0.5);
    expect(
      cost('claude-haiku-5-5', { ...usage, inputTokens: 100_000 }),
    ).toBeCloseTo(0.01);
    expect(
      cost('claude-haiku-4-5-20251001', { ...usage, inputTokens: 1_000_000 }),
    ).toBeCloseTo(1);
    expect(supportsEffort('claude-haiku-4-5-20251001')).toBe(false);
    expect(supportsEffort('claude-sonnet-4-6')).toBe(true);
    expect(supportsEffort('claude-haiku-5-5')).toBe(true);
  });
});
