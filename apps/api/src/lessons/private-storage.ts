import { createHash } from 'crypto';
import { createReadStream, createWriteStream } from 'fs';
import { mkdir, open, rename, rm, stat, statfs, unlink } from 'fs/promises';
import { join, resolve } from 'path';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';

/**
 * Lesson audio lives outside `uploads/`, which is served to anyone. Nothing
 * here has a URL: audio leaves only through an authorised controller.
 */
export function storageRoot() {
  return resolve(process.env.PRIVATE_STORAGE_DIR || 'private');
}

// Ids are database UUIDs (validated at the controller), never file names.
const folder = (recordingId: string) =>
  join(storageRoot(), 'recordings', recordingId);
const partPath = (recordingId: string, index: number) =>
  join(folder(recordingId), `part-${String(index).padStart(5, '0')}`);
export const audioPath = (recordingId: string) =>
  join(folder(recordingId), 'audio');

export class PartTooLarge extends Error {}

/** Streams one part to a temporary file while hashing it. */
export async function receivePart(
  recordingId: string,
  source: Readable,
  maxBytes: number,
) {
  await mkdir(folder(recordingId), { recursive: true });
  const temporary = join(
    folder(recordingId),
    `incoming-${process.pid}-${Math.random().toString(36).slice(2)}`,
  );
  const hash = createHash('sha256');
  let size = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length;
      if (size > maxBytes) return done(new PartTooLarge());
      hash.update(chunk);
      done(null, chunk);
    },
  });

  try {
    await pipeline(source, meter, createWriteStream(temporary));
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }

  return {
    size,
    sha256: hash.digest('hex'),
    keep: (index: number) => rename(temporary, partPath(recordingId, index)),
    discard: () => rm(temporary, { force: true }),
  };
}

/** Joins the parts in order. Safe to run again after a crash. */
export async function assemble(recordingId: string, partCount: number) {
  const target = audioPath(recordingId);
  const temporary = `${target}.joining`;
  const output = createWriteStream(temporary);
  for (let index = 0; index < partCount; index += 1) {
    await pipeline(createReadStream(partPath(recordingId, index)), output, {
      end: false,
    });
  }
  await new Promise<void>((done, fail) => {
    output.on('error', fail);
    output.end(done);
  });
  await rename(temporary, target);
  await removeParts(recordingId, partCount);
  return (await stat(target)).size;
}

async function removeParts(recordingId: string, partCount: number) {
  for (let index = 0; index < partCount; index += 1) {
    await unlink(partPath(recordingId, index)).catch(() => undefined);
  }
}

export async function readHead(recordingId: string) {
  const handle = await open(audioPath(recordingId), 'r');
  try {
    const head = Buffer.alloc(32);
    await handle.read(head, 0, head.length, 0);
    return head;
  } finally {
    await handle.close();
  }
}

export function removeRecordingFiles(recordingId: string) {
  return rm(folder(recordingId), { recursive: true, force: true });
}

export async function freeDiskBytes() {
  await mkdir(storageRoot(), { recursive: true });
  const info = await statfs(storageRoot());
  return info.bavail * info.bsize;
}
