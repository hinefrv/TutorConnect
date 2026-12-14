import { SUGGESTION_MARKER } from './assistant.prompt';

/**
 * Streams answer text while holding back the trailing follow-up suggestion line,
 * including a marker that is split across chunks.
 */
export class SuggestionFilter {
  private full = '';
  private sent = 0;
  private needsBreak = false;

  constructor(private readonly write: (text: string) => void) {}

  push(delta: string) {
    if (this.needsBreak && delta.trim()) {
      this.needsBreak = false;
      this.full += '\n\n';
    }
    this.full += delta;
    this.flush(false);
  }

  /** Starts the next text on its own paragraph (used between tool rounds). */
  separate() {
    this.needsBreak = this.sent > 0;
  }

  finish() {
    this.flush(true);
    const [visible, ...rest] = this.full.split(SUGGESTION_MARKER);
    const suggestions = rest
      .join(' ')
      .split(/[|\n]/)
      .map((item) => item.trim())
      .filter((item) => item && item.length <= 80)
      .slice(0, 3);

    return { visible, suggestions };
  }

  private flush(final: boolean) {
    const marker = this.full.indexOf(SUGGESTION_MARKER);
    let end = marker >= 0 ? marker : this.full.length;

    if (marker < 0 && !final) {
      for (let size = SUGGESTION_MARKER.length - 1; size > 0; size--) {
        if (this.full.endsWith(SUGGESTION_MARKER.slice(0, size))) {
          end -= size;
          break;
        }
      }
    }

    if (end > this.sent) {
      this.write(this.full.slice(this.sent, end));
      this.sent = end;
    }
  }
}
