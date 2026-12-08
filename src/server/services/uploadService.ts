import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const MAX_ICON_UPLOAD_BYTES = 512 * 1024; // 512 KB

export interface ValidatedUpload {
  extension: 'png' | 'jpg' | 'webp' | 'gif' | 'ico';
  mimeType: string;
  buffer: Buffer;
}

const MIME_BY_EXT: Record<ValidatedUpload['extension'], string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  ico: 'image/x-icon',
};

const ALLOWED_CLIENT_MIMES_BY_EXT: Record<ValidatedUpload['extension'], Set<string>> = {
  png: new Set(['image/png']),
  jpg: new Set(['image/jpeg', 'image/jpg']),
  webp: new Set(['image/webp']),
  gif: new Set(['image/gif']),
  ico: new Set(['image/x-icon', 'image/vnd.microsoft.icon']),
};

export function detectImageTypeFromMagicBytes(buffer: Buffer): ValidatedUpload['extension'] | null {
  if (buffer.length < 8) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }

  // GIF: GIF87a or GIF89a
  const gifSig = buffer.subarray(0, 6).toString('ascii');
  if (gifSig === 'GIF87a' || gifSig === 'GIF89a') {
    return 'gif';
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }

  // ICO: 00 00 01 00
  if (buffer[0] === 0x00 && buffer[1] === 0x00 && buffer[2] === 0x01 && buffer[3] === 0x00) {
    return 'ico';
  }

  return null;
}

export function validateIconUploadPayload(input: {
  dataBase64?: unknown;
  mimeType?: unknown;
}): ValidatedUpload {
  if (typeof input.dataBase64 !== 'string' || !input.dataBase64.trim()) {
    throw new Error('Nenhum arquivo de imagem foi enviado.');
  }

  const trimmed = input.dataBase64.trim();
  const dataUriMatch = trimmed.match(/^data:([^;]+);base64,/i);
  const dataUriMime = dataUriMatch?.[1]?.trim().toLowerCase() ?? null;

  if (dataUriMime && dataUriMime.includes('svg')) {
    throw new Error('SVG não é permitido para upload de ícones.');
  }

  // Strip optional data URI prefix if sent by client FileReader
  const cleanedBase64 = trimmed.replace(/^data:[^;]+;base64,/i, '');
  if (cleanedBase64.length > MAX_ICON_UPLOAD_BYTES * 2) {
    throw new Error('A imagem excede o limite máximo de 512 KB.');
  }
  if (!/^[A-Za-z0-9+/=]+$/.test(cleanedBase64)) {
    throw new Error('Conteúdo de imagem inválido.');
  }

  const estimatedBytes = Math.floor((cleanedBase64.length * 3) / 4);
  if (estimatedBytes > MAX_ICON_UPLOAD_BYTES) {
    throw new Error('A imagem excede o limite máximo de 512 KB.');
  }

  const buffer = Buffer.from(cleanedBase64, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_ICON_UPLOAD_BYTES) {
    throw new Error('Tamanho de imagem inválido (máximo 512 KB).');
  }

  const detectedExt = detectImageTypeFromMagicBytes(buffer);
  if (!detectedExt) {
    throw new Error(
      'Formato de imagem não suportado. Utilize apenas PNG, JPG, WEBP, GIF ou ICO válidos.'
    );
  }

  const declaredMime =
    typeof input.mimeType === 'string' && input.mimeType.trim()
      ? input.mimeType.trim().toLowerCase()
      : dataUriMime;

  if (declaredMime && !ALLOWED_CLIENT_MIMES_BY_EXT[detectedExt].has(declaredMime)) {
    throw new Error('O tipo MIME declarado não corresponde ao conteúdo real da imagem.');
  }

  return {
    extension: detectedExt,
    mimeType: MIME_BY_EXT[detectedExt],
    buffer,
  };
}

export function saveValidatedIconUpload(uploadDir: string, validated: ValidatedUpload): string {
  const baseDir = path.resolve(uploadDir);
  fs.mkdirSync(baseDir, { recursive: true });

  const filename = `${crypto.randomUUID()}.${validated.extension}`;
  const targetPath = path.resolve(baseDir, filename);

  if (!targetPath.startsWith(baseDir + path.sep)) {
    throw new Error('Caminho de upload inválido.');
  }

  fs.writeFileSync(targetPath, validated.buffer);
  return filename;
}

export function resolveSafeUploadedIconPath(
  uploadDir: string,
  filename: string
): { filePath: string; mimeType: string } | null {
  if (!/^[a-f0-9-]+\.(png|jpg|webp|gif|ico)$/i.test(filename)) {
    return null;
  }

  const baseDir = path.resolve(uploadDir);
  const resolved = path.resolve(baseDir, filename);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }

  if (!fs.existsSync(resolved)) {
    return null;
  }

  const ext = path.extname(filename).slice(1).toLowerCase() as ValidatedUpload['extension'];
  return {
    filePath: resolved,
    mimeType: MIME_BY_EXT[ext] || 'application/octet-stream',
  };
}
