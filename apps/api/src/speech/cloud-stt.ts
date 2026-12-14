import { detectAudioFormat } from './audio-format';

export const DEFAULT_CLOUD_STT_URL =
  'https://api.groq.com/openai/v1/audio/transcriptions';
export const DEFAULT_CLOUD_STT_MODEL = 'whisper-large-v3-turbo';
export const CLOUD_STT_MAX_BYTES = 25 * 1024 * 1024;

export type CloudSttSegment = {
  start: number;
  end: number;
  text: string;
  avg_logprob: number | null;
  no_speech_prob: number | null;
};

export type CloudSttResult = {
  text: string;
  language: string;
  duration: number;
  model: string;
  segments: CloudSttSegment[];
};

export class CloudSttError extends Error {
  constructor(
    readonly code:
      | 'no_speech'
      | 'too_large'
      | 'unreadable'
      | 'busy'
      | 'timeout'
      | 'unavailable',
  ) {
    super(code);
  }
}

export function isCloudSttEnabled(): boolean {
  return Boolean(process.env.STT_API_KEY?.trim());
}

export function cloudSttUrl(): string {
  return process.env.STT_API_URL?.trim() || DEFAULT_CLOUD_STT_URL;
}

export function cloudSttModel(): string {
  return process.env.STT_CLOUD_MODEL?.trim() || DEFAULT_CLOUD_STT_MODEL;
}

type RawVerboseSegment = {
  start?: number;
  end?: number;
  text?: string;
  avg_logprob?: number;
  no_speech_prob?: number;
};

type RawVerboseResponse = {
  text?: string;
  language?: string;
  duration?: number;
  segments?: RawVerboseSegment[];
};

/**
 * Calls an OpenAI-compatible cloud Whisper endpoint (Groq by default).
 * Uses Node's built-in fetch/FormData/Blob so no extra runtime dependency is needed.
 */
export async function transcribeWithCloudStt(
  audio: Buffer,
  signal?: AbortSignal,
): Promise<CloudSttResult> {
  const apiKey = process.env.STT_API_KEY?.trim();
  if (!apiKey) throw new CloudSttError('unavailable');
  if (audio.length > CLOUD_STT_MAX_BYTES) throw new CloudSttError('too_large');

  const format = detectAudioFormat(audio);
  if (!format) throw new CloudSttError('unreadable');

  const model = cloudSttModel();
  const language = process.env.STT_LANGUAGE?.trim() || 'vi';
  const form = new FormData();
  form.append(
    'file',
    new Blob([new Uint8Array(audio)], { type: format.mime }),
    `recording.${format.ext}`,
  );
  form.append('model', model);
  form.append('language', language);
  form.append('response_format', 'verbose_json');
  form.append('temperature', '0');

  let response: Response;
  try {
    response = await fetch(cloudSttUrl(), {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}` },
      body: form,
      signal,
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : 'Error';
    throw new CloudSttError(
      name === 'TimeoutError' ? 'timeout' : 'unavailable',
    );
  }

  if (!response.ok) {
    if (response.status === 429) throw new CloudSttError('busy');
    if (response.status === 413) throw new CloudSttError('too_large');
    if (response.status === 400 || response.status === 415) {
      throw new CloudSttError('unreadable');
    }
    throw new CloudSttError('unavailable');
  }

  const body = (await response
    .json()
    .catch(() => null)) as RawVerboseResponse | null;
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text) throw new CloudSttError('no_speech');

  const duration =
    typeof body?.duration === 'number' && Number.isFinite(body.duration)
      ? body.duration
      : 0;
  const rawSegments = Array.isArray(body?.segments) ? body.segments : [];
  const segments: CloudSttSegment[] = rawSegments
    .map((segment) => ({
      start: typeof segment.start === 'number' ? segment.start : 0,
      end: typeof segment.end === 'number' ? segment.end : duration,
      text: typeof segment.text === 'string' ? segment.text.trim() : '',
      avg_logprob:
        typeof segment.avg_logprob === 'number' ? segment.avg_logprob : null,
      no_speech_prob:
        typeof segment.no_speech_prob === 'number'
          ? segment.no_speech_prob
          : null,
    }))
    .filter((segment) => segment.text.length > 0);

  if (!segments.length) {
    segments.push({
      start: 0,
      end: duration,
      text,
      avg_logprob: null,
      no_speech_prob: null,
    });
  }

  return {
    text,
    language: language || body?.language || 'vi',
    duration,
    model,
    segments,
  };
}
