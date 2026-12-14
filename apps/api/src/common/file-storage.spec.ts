import { BadRequestException, NotFoundException } from '@nestjs/common';
import { rmSync } from 'fs';
import { join } from 'path';
import { saveUploadFile } from './file-storage';
import {
  ensureSeedKycPdfOnDisk,
  resolvePrivateUploadsRoot,
  resolveUploadsRoot,
} from './kyc-document-file';
import { storedFilePath } from './stored-files';

describe('file-storage & kyc-document-file security', () => {
  it('stores message uploads privately with MIME-derived extension (never client .html)', async () => {
    const saved = await saveUploadFile(
      {
        originalname: 'payload.html',
        mimetype: 'text/plain',
        size: 32,
        buffer: Buffer.from('<script>alert(1)</script>', 'utf8'),
      },
      'messages',
    );
    expect(saved.url).toMatch(/^private:files\/messages\/[0-9a-f-]+\.txt$/);
    const diskPath = await storedFilePath(saved.url);
    rmSync(diskPath, { force: true });
  });

  it('rejects SVG payload disguised as image/png via magic-byte validation', async () => {
    await expect(
      saveUploadFile(
        {
          originalname: 'vector.svg',
          mimetype: 'image/png',
          size: 16,
          buffer: Buffer.from('<svg onload=1/>', 'utf8'),
        },
        'avatars',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('forces verified MIME extension on avatars regardless of client filename', async () => {
    const saved = await saveUploadFile(
      {
        originalname: 'vector.svg',
        mimetype: 'image/png',
        size: 8,
        buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      },
      'avatars',
    );
    expect(saved.url).toMatch(/^\/uploads\/avatars\/[0-9a-f-]+\.png$/);
    rmSync(join(resolveUploadsRoot(), saved.url.replace('/uploads/', '')), {
      force: true,
    });
  });

  it('rejects malformed URI encoding and path traversal in seed KYC and storedFilePath', async () => {
    const root = resolvePrivateUploadsRoot();
    await expect(
      ensureSeedKycPdfOnDisk(root, 'seed/%E0%A4%A/doc.pdf'),
    ).resolves.toBeNull();
    await expect(
      ensureSeedKycPdfOnDisk(root, 'seed/../../etc/passwd.pdf'),
    ).resolves.toBeNull();
    await expect(
      storedFilePath('private-uploads/../../etc/passwd'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      storedFilePath('private:../../etc/passwd'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
