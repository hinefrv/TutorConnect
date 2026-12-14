import { BadRequestException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { existsSync } from 'fs';
import { mkdir, writeFile } from 'fs/promises';
import { dirname, join, resolve, sep } from 'path';
import { storageRoot } from '../lessons/private-storage';
import {
  ensureSeedKycPdfOnDisk,
  resolvePrivateUploadsRoot,
  resolveUploadsRoot,
} from './kyc-document-file';

/**
 * Where uploaded files live. Only avatars are public. Everything else sits in
 * private storage and is streamed by an endpoint that checks who is asking.
 */
const PRIVATE_PREFIX = 'private:';

// The stored extension comes from the verified type, never from the client's
// file name: a picture named "x.html" must not be served as a web page.
const EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'application/pdf': '.pdf',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':
    '.pptx',
  'text/plain': '.txt',
};

export function extensionFor(mimeType: string) {
  const extension = EXTENSIONS[mimeType];
  if (!extension) throw new BadRequestException('unsupported file type');
  return extension;
}

function inside(root: string, path: string) {
  const target = resolve(root, path);
  if (!target.startsWith(`${root}${sep}`)) {
    throw new NotFoundException('file not found');
  }
  return target;
}

/** Saves a private file and returns the reference kept in the database. */
export async function savePrivate(
  folder: string,
  mimeType: string,
  buffer: Buffer,
) {
  const safeFolder = folder.replace(/[^a-zA-Z0-9/_-]/g, '_');
  const relative = `files/${safeFolder}/${randomUUID()}${extensionFor(mimeType)}`;
  const target = inside(storageRoot(), relative);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, buffer);
  return `${PRIVATE_PREFIX}${relative}`;
}

/**
 * Disk path of a stored reference. Rows written before private storage hold
 * "/uploads/..." (or "seed/..."); those still resolve, but are no longer public.
 */
export async function storedFilePath(reference: string) {
  if (reference.startsWith(PRIVATE_PREFIX)) {
    const path = inside(storageRoot(), reference.slice(PRIVATE_PREFIX.length));
    if (!existsSync(path)) throw new NotFoundException('file not found');
    return path;
  }
  const normalized = reference.replace(/\\/g, '/').replace(/^\/+/, '');
  if (normalized.startsWith('private-uploads/')) {
    const privateRoot = resolvePrivateUploadsRoot();
    const relative = normalized.slice('private-uploads/'.length);
    const path = inside(privateRoot, relative);
    if (relative.startsWith('seed/')) {
      await ensureSeedKycPdfOnDisk(privateRoot, relative);
    }
    if (!existsSync(path)) throw new NotFoundException('file not found');
    return path;
  }
  const uploads = resolveUploadsRoot();
  const relative = normalized.replace(/^uploads\//, '');
  const path = inside(uploads, relative);
  if (relative.startsWith(join('seed', '/').replace(/\\/g, '/'))) {
    await ensureSeedKycPdfOnDisk(uploads, relative);
  }
  if (!existsSync(path)) throw new NotFoundException('file not found');
  return path;
}
