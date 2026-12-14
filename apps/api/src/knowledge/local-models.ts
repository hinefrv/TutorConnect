/** The local Python service: embeddings and document text. */
import { cloudSttModel, isCloudSttEnabled } from '../speech/cloud-stt';

const base = () => process.env.STT_URL?.trim() || 'http://127.0.0.1:8001';

export type Embedded = { model: string; vectors: number[][] };

/** Null when the service cannot answer: search then works by keywords only. */
export async function embed(
  texts: string[],
  kind: 'query' | 'passage',
): Promise<Embedded | null> {
  if (!texts.length) return { model: '', vectors: [] };
  const all: Embedded = { model: '', vectors: [] };
  try {
    for (let start = 0; start < texts.length; start += 64) {
      const response = await fetch(`${base()}/embed`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ texts: texts.slice(start, start + 64), kind }),
        // The first call may have to load the model.
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) return null;
      const body = (await response.json()) as Embedded;
      all.model = body.model;
      all.vectors.push(...body.vectors);
    }
  } catch {
    return null;
  }
  return all.vectors.length === texts.length ? all : null;
}

/**
 * Text of a PDF or DOCX by page. An empty list means the file holds no text we
 * can read; null means the service is away and it should be tried again.
 */
export async function extractText(file: Buffer): Promise<string[] | null> {
  try {
    const response = await fetch(`${base()}/extract-text`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: new Uint8Array(file),
      signal: AbortSignal.timeout(60_000),
    });
    if (response.status === 422 || response.status === 413) return [];
    if (!response.ok) return null;
    return ((await response.json()) as { pages: string[] }).pages;
  } catch {
    return null;
  }
}

export async function serviceHealth() {
  if (isCloudSttEnabled()) {
    return {
      status: 'ok',
      model: `${cloudSttModel()} (cloud)`,
      file_jobs_done: 0,
      file_jobs_failed: 0,
    };
  }
  try {
    const response = await fetch(`${base()}/health`, {
      signal: AbortSignal.timeout(3000),
    });
    return response.ok
      ? ((await response.json()) as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
