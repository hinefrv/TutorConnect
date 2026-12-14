import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { isSupportedAudio } from './audio-format';
import {
  CloudSttError,
  isCloudSttEnabled,
  transcribeWithCloudStt,
} from './cloud-stt';

export const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
/** One recording is processed at a time by default; a few more may wait. */
const MAX_PENDING = 3;

export type Transcript = { text: string; language: string; duration: number };

const FAILURES: Record<string, [HttpStatus, string]> = {
  no_speech: [
    HttpStatus.UNPROCESSABLE_ENTITY,
    'Không nghe thấy tiếng nói. Bạn thử nói rõ và gần micro hơn nhé.',
  ],
  too_long: [
    HttpStatus.PAYLOAD_TOO_LARGE,
    'Đoạn ghi âm quá dài. Bạn ghi tối đa 60 giây nhé.',
  ],
  too_large: [
    HttpStatus.PAYLOAD_TOO_LARGE,
    'Tệp ghi âm quá lớn. Bạn ghi ngắn hơn nhé.',
  ],
  unreadable: [
    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    'Không đọc được bản ghi âm. Bạn thử ghi lại nhé.',
  ],
  busy: [
    HttpStatus.TOO_MANY_REQUESTS,
    'Hệ thống đang nhận diện nhiều bản ghi. Bạn thử lại sau ít giây nhé.',
  ],
  timeout: [
    HttpStatus.GATEWAY_TIMEOUT,
    'Nhận diện quá lâu. Bạn thử đoạn ngắn hơn nhé.',
  ],
  unavailable: [
    HttpStatus.SERVICE_UNAVAILABLE,
    'Nhận diện giọng nói đang tạm ngưng. Bạn vẫn có thể gõ câu hỏi.',
  ],
};

export function speechError(code: string) {
  const [status, message] = FAILURES[code] ?? FAILURES.unavailable;
  return new HttpException({ message }, status);
}

/**
 * Forwards audio to the local Faster Whisper service. It deliberately has no
 * connection to the assistant: transcribing never calls the language model.
 */
@Injectable()
export class SpeechService {
  private readonly logger = new Logger(SpeechService.name);
  private pending = 0;

  async transcribe(audio: Buffer): Promise<Transcript> {
    if (!isSupportedAudio(audio)) throw speechError('unreadable');
    if (this.pending >= MAX_PENDING) throw speechError('busy');

    const url = process.env.STT_URL?.trim() || 'http://127.0.0.1:8001';
    const timeoutMs = Number(process.env.STT_TIMEOUT_MS) || 90_000;
    this.pending += 1;
    try {
      if (isCloudSttEnabled()) {
        const result = await transcribeWithCloudStt(
          audio,
          AbortSignal.timeout(timeoutMs),
        );
        return {
          text: result.text,
          language: result.language,
          duration: result.duration,
        };
      }
      const response = await fetch(`${url}/transcribe`, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: new Uint8Array(audio),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = (await response.json().catch(() => null)) as
        | (Partial<Transcript> & { detail?: string })
        | null;
      if (!response.ok) throw speechError(body?.detail ?? 'unavailable');
      if (typeof body?.text !== 'string') throw speechError('unavailable');
      return {
        text: body.text,
        language: body.language ?? 'vi',
        duration: body.duration ?? 0,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof CloudSttError) {
        this.logger.warn(`Cloud speech request failed: ${error.code}`);
        throw speechError(error.code);
      }
      const name = error instanceof Error ? error.name : 'Error';
      this.logger.warn(`Speech service request failed: ${name}`);
      throw speechError(name === 'TimeoutError' ? 'timeout' : 'unavailable');
    } finally {
      this.pending -= 1;
    }
  }
}
