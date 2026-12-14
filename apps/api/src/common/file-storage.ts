import {
  BadRequestException,
  InternalServerErrorException,
} from '@nestjs/common';
import { AttachmentKind } from '@prisma/client';
import { randomUUID } from 'crypto';
import { mkdir, writeFile } from 'fs/promises';
import { extname, join, resolve, sep } from 'path';
import { resolveUploadsRoot } from './kyc-document-file';

export type MultipartFile = {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
};

export const IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export const DOCUMENT_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
]);

export const ATTACHMENT_MAX_SIZE_BYTES = 10 * 1024 * 1024;
export const ATTACHMENT_MAX_FILES = 5;

export function classifyAttachment(file: MultipartFile) {
  if (IMAGE_MIME_TYPES.has(file.mimetype)) return AttachmentKind.IMAGE;
  if (DOCUMENT_MIME_TYPES.has(file.mimetype)) return AttachmentKind.DOCUMENT;
  throw new BadRequestException('unsupported file type');
}

export function assertFileSize(
  file: MultipartFile,
  maxSize = ATTACHMENT_MAX_SIZE_BYTES,
) {
  if (!file) {
    throw new BadRequestException('file is required');
  }

  if (file.size > maxSize) {
    throw new BadRequestException('file is too large');
  }
}

type Signature = {
  mimeType: string;
  offset: number;
  bytes: number[];
};

// Magic-byte signatures used to confirm a file's real content matches its
// declared MIME type. This defends against renamed/spoofed uploads where the
// extension or Content-Type lies about the actual payload.
const FILE_SIGNATURES: Signature[] = [
  { mimeType: 'image/png', offset: 0, bytes: [0x89, 0x50, 0x4e, 0x47] },
  { mimeType: 'image/jpeg', offset: 0, bytes: [0xff, 0xd8, 0xff] },
  { mimeType: 'image/gif', offset: 0, bytes: [0x47, 0x49, 0x46, 0x38] },
  // WEBP: "RIFF"...."WEBP"
  { mimeType: 'image/webp', offset: 0, bytes: [0x52, 0x49, 0x46, 0x46] },
  { mimeType: 'application/pdf', offset: 0, bytes: [0x25, 0x50, 0x44, 0x46] },
  // ZIP container (docx/xlsx/pptx): "PK\x03\x04"
  { mimeType: 'zip', offset: 0, bytes: [0x50, 0x4b, 0x03, 0x04] },
];

const ZIP_BASED_MIME_TYPES = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

function matchesSignature(buffer: Buffer, signature: Signature) {
  return signature.bytes.every(
    (byte, index) => buffer[signature.offset + index] === byte,
  );
}

/**
 * Verify that the file's binary content matches its declared MIME type.
 *
 * Types without a reliable magic number (legacy Office binary formats,
 * text/plain) are allowed through after the MIME + size checks. Modern Office
 * formats are validated as ZIP containers.
 */
export function assertContentMatchesMime(file: MultipartFile) {
  const expected = ZIP_BASED_MIME_TYPES.has(file.mimetype)
    ? 'zip'
    : file.mimetype;

  const signature = FILE_SIGNATURES.find((item) => item.mimeType === expected);

  // No signature on record for this type: rely on the earlier MIME + size
  // checks rather than rejecting valid but unsigned formats.
  if (!signature) {
    return;
  }

  if (!matchesSignature(file.buffer, signature)) {
    throw new BadRequestException('file content does not match its type');
  }
}

export function safeOriginalName(name: string) {
  return name.replace(/[^\p{L}\p{N}._ -]+/gu, '').trim() || 'file';
}

const MIME_TO_SAFE_EXTENSION: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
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

const EXTENSION_ALIASES: Record<string, string[]> = {
  '.jpg': ['.jpg', '.jpeg'],
};

function resolveSafeAttachmentExtension(file: MultipartFile) {
  const expected = MIME_TO_SAFE_EXTENSION[file.mimetype];
  if (!expected) {
    throw new BadRequestException('unsupported file type');
  }

  const provided = extname(file.originalname).toLowerCase();
  const allowed = EXTENSION_ALIASES[expected] ?? [expected];
  if (provided && !allowed.includes(provided)) {
    throw new BadRequestException('file extension does not match file type');
  }

  return expected;
}

export async function saveUploadFile(
  file: MultipartFile,
  folder: 'avatars' | 'messages',
) {
  assertFileSize(file);
  const kind = classifyAttachment(file);
  assertContentMatchesMime(file);
  const extension = resolveSafeAttachmentExtension(file);
  const uploadRoot = resolveUploadsRoot();
  const targetDir = resolve(uploadRoot, folder);
  const storedName = `${randomUUID()}${extension}`;
  const targetPath = resolve(join(targetDir, storedName));

  if (!targetPath.startsWith(`${targetDir}${sep}`)) {
    throw new BadRequestException('invalid upload path');
  }

  await mkdir(targetDir, { recursive: true });

  try {
    await writeFile(targetPath, file.buffer);
  } catch {
    throw new InternalServerErrorException('could not save uploaded file');
  }

  return {
    fileName: safeOriginalName(file.originalname),
    kind,
    mimeType: file.mimetype,
    size: file.size,
    url: `/uploads/${folder}/${storedName}`,
  };
}
