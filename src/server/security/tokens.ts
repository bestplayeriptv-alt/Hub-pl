import crypto from 'node:crypto';

export interface TokenPayload {
  sid: string;
  sub: string;
  role: 'ADMIN' | 'USER';
  exp: number;
  iat: number;
}

function toBase64Url(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

function fromBase64Url(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export function createSessionToken(
  payload: Omit<TokenPayload, 'iat' | 'exp'>,
  secret: string,
  ttlSeconds: number
): { token: string; tokenHash: string; expiresAt: string } {
  const nowSec = Math.floor(Date.now() / 1000);
  const fullPayload: TokenPayload = {
    ...payload,
    iat: nowSec,
    exp: nowSec + ttlSeconds,
  };

  const encodedPayload = toBase64Url(JSON.stringify(fullPayload));
  const signature = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');

  const token = `hub.${encodedPayload}.${signature}`;
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(fullPayload.exp * 1000).toISOString();

  return { token, tokenHash, expiresAt };
}

export function verifySessionToken(token: string, secret: string): TokenPayload | null {
  if (!token || typeof token !== 'string') {
    return null;
  }

  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'hub') {
    return null;
  }

  const [, encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) {
    return null;
  }

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');

  const sigA = Buffer.from(providedSig, 'utf8');
  const sigB = Buffer.from(expectedSig, 'utf8');
  if (sigA.length !== sigB.length || !crypto.timingSafeEqual(sigA, sigB)) {
    return null;
  }

  try {
    const decoded = JSON.parse(fromBase64Url(encodedPayload)) as TokenPayload;
    if (!decoded.sid || !decoded.sub || !decoded.role || typeof decoded.exp !== 'number') {
      return null;
    }
    if (decoded.exp * 1000 <= Date.now()) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}
