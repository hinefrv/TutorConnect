import { BadRequestException } from '@nestjs/common';
import { saveUploadFile } from './file-storage';
import {
  ensureSeedKycPdfOnDisk,
  resolvePrivateUploadsRoot,
} from './kyc-document-file';

describe('file-storage & kyc-document-file security', () => {
  it('blocks HTML payload disguised as text/plain to prevent stored XSS', async () => {
    await expect(
      saveUploadFile(
        {
          originalname: 'payload.html',
          mimetype: 'text/plain',
          size: 32,
          buffer: Buffer.from('<script>alert(1)</script>', 'utf8'),
        },
        'messages',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('blocks SVG extension disguised as image/png', async () => {
    await expect(
      saveUploadFile(
        {
          originalname: 'vector.svg',
          mimetype: 'image/png',
          size: 8,
          buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        },
        'avatars',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects malformed URI encoding and path traversal in seed KYC helper without crashing', async () => {
    const root = resolvePrivateUploadsRoot();
    await expect(
      ensureSeedKycPdfOnDisk(root, 'seed/%E0%A4%A/doc.pdf'),
    ).resolves.toBeNull();
    await expect(
      ensureSeedKycPdfOnDisk(root, 'seed/../../etc/passwd.pdf'),
    ).resolves.toBeNull();
  });
});
