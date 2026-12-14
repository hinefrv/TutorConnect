import { Response } from 'express';
import { ATTACHMENT_MAX_SIZE_BYTES } from './file-storage';

export const UPLOAD_LIMITS = {
  limits: { fileSize: ATTACHMENT_MAX_SIZE_BYTES },
};

export function sendPrivateFile(
  response: Response,
  file: { path: string; mimeType: string; fileName: string },
) {
  // Images and PDFs open in the browser; anything else is only downloaded.
  const inline = /^(image\/|application\/pdf$)/.test(file.mimeType);
  response.setHeader('content-type', file.mimeType);
  response.setHeader(
    'content-disposition',
    `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
  );
  response.setHeader('cache-control', 'private, no-store');
  response.setHeader('x-content-type-options', 'nosniff');
  response.setHeader('x-frame-options', 'SAMEORIGIN');
  response.sendFile(file.path, { dotfiles: 'allow' });
}
