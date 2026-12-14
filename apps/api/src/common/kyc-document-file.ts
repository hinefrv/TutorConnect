import { existsSync } from 'fs';
import { mkdir, writeFile } from 'fs/promises';
import { dirname, extname, resolve, sep } from 'path';

function resolveApiRoot(): string {
  const cwd = process.cwd();
  if (existsSync(resolve(cwd, 'nest-cli.json'))) {
    return cwd;
  }
  if (existsSync(resolve(cwd, 'apps/api/nest-cli.json'))) {
    return resolve(cwd, 'apps/api');
  }
  return resolve(__dirname, '..', '..', '..');
}

export function resolveUploadsRoot(): string {
  return resolve(resolveApiRoot(), 'uploads');
}

export function resolvePrivateUploadsRoot(): string {
  return resolve(resolveApiRoot(), 'private-uploads');
}

function isStrictlyInside(rootDir: string, candidatePath: string): boolean {
  const normalizedRoot = resolve(rootDir);
  const normalizedCandidate = resolve(candidatePath);
  return normalizedCandidate.startsWith(`${normalizedRoot}${sep}`);
}

function escapePdfText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\x20-\x7E]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

export function buildSeedKycPdfBuffer(meta: {
  tutorLabel: string;
  documentType: string;
  fileName?: string;
}): Buffer {
  const lines = [
    'TutorConnect - Tai lieu xac minh KYC (Ho so mau)',
    `Gia su: ${meta.tutorLabel}`,
    `Loai tai lieu: ${meta.documentType}`,
    meta.fileName ? `Ten tep: ${meta.fileName}` : '',
    'Trang thai tep: Hop le de Admin kiem tra va doi chieu.',
  ].filter(Boolean);

  const textOps = lines
    .map((line, index) => {
      const fontSize = index === 0 ? 16 : 12;
      const y = 760 - index * 28;
      return `BT /F1 ${fontSize} Tf 56 ${y} Td (${escapePdfText(line)}) Tj ET`;
    })
    .join('\n');

  const streamContent = [
    '0.95 0.97 0.95 rg 40 610 515 190 re f',
    '0.11 0.26 0.20 RG 1.5 w 40 610 515 190 re S',
    '0.09 0.09 0.11 rg',
    textOps,
  ].join('\n');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }

  const xrefStart = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}

export async function ensureSeedKycPdfOnDisk(
  storageRoot: string,
  seedSubpath: string,
): Promise<string | null> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(seedSubpath);
  } catch {
    return null;
  }

  const cleaned = decoded.replace(/^\/+/, '');
  if (
    !cleaned.startsWith('seed/') ||
    extname(cleaned).toLowerCase() !== '.pdf'
  ) {
    return null;
  }

  const seedRoot = resolve(storageRoot, 'seed');
  const targetPath = resolve(storageRoot, cleaned);
  if (!isStrictlyInside(seedRoot, targetPath)) {
    return null;
  }

  if (existsSync(targetPath)) {
    return targetPath;
  }

  const segments = cleaned.split('/');
  const tutorLabel = segments[1] || 'tutor@test.local';
  const fileBase = (segments[segments.length - 1] || 'DOCUMENT.pdf').replace(
    /\.pdf$/i,
    '',
  );

  const buffer = buildSeedKycPdfBuffer({
    tutorLabel,
    documentType: fileBase,
    fileName: `${tutorLabel}-${fileBase}.pdf`,
  });

  await mkdir(dirname(targetPath), { recursive: true });
  await writeFile(targetPath, buffer);
  return targetPath;
}

export async function resolveKycDocumentDiskPath(
  storedFilePath: string,
): Promise<string | null> {
  const trimmed = storedFilePath.trim();
  if (!trimmed || /^https?:\/\//i.test(trimmed)) {
    return null;
  }

  const normalized = trimmed.replace(/\\/g, '/').replace(/^\/+/, '');
  const privateRoot = resolvePrivateUploadsRoot();
  const publicUploadsRoot = resolveUploadsRoot();

  // 1. New private storage paths: private-uploads/tutor-documents/... or private-uploads/seed/...
  if (normalized.startsWith('private-uploads/')) {
    const relative = normalized.slice('private-uploads/'.length);
    if (relative.startsWith('seed/')) {
      return ensureSeedKycPdfOnDisk(privateRoot, relative);
    }
    const candidate = resolve(privateRoot, relative);
    if (!isStrictlyInside(privateRoot, candidate)) {
      return null;
    }
    return existsSync(candidate) ? candidate : null;
  }

  // 2. Seeded KYC paths (legacy 'seed/...' or '/uploads/seed/...')
  const seedRelative = normalized.startsWith('uploads/seed/')
    ? normalized.slice('uploads/'.length)
    : normalized.startsWith('seed/')
      ? normalized
      : null;

  if (seedRelative) {
    return ensureSeedKycPdfOnDisk(privateRoot, seedRelative);
  }

  // 3. Legacy uploaded KYC paths ('/uploads/tutor-documents/...' or 'tutor-documents/...')
  const docRelative = normalized.startsWith('uploads/tutor-documents/')
    ? normalized.slice('uploads/'.length)
    : normalized.startsWith('tutor-documents/')
      ? normalized
      : null;

  if (docRelative) {
    const privateCandidate = resolve(privateRoot, docRelative);
    if (
      isStrictlyInside(
        resolve(privateRoot, 'tutor-documents'),
        privateCandidate,
      ) &&
      existsSync(privateCandidate)
    ) {
      return privateCandidate;
    }

    const legacyCandidate = resolve(publicUploadsRoot, docRelative);
    if (
      isStrictlyInside(
        resolve(publicUploadsRoot, 'tutor-documents'),
        legacyCandidate,
      ) &&
      existsSync(legacyCandidate)
    ) {
      return legacyCandidate;
    }
  }

  return null;
}

export function sanitizeDownloadFileName(fileName: string): string {
  const cleaned = fileName
    .replace(/[\r\n"\\/]/g, '_')
    .replace(/[^\x20-\x7E]/g, '_')
    .trim();
  return cleaned || 'kyc-document';
}
