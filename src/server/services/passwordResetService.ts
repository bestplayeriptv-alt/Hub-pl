import crypto from 'node:crypto';
import type { Request } from 'express';
import type { AppConfig } from '../config/env.ts';
import type { DbAdapter } from '../db/adapter.ts';
import { hashSessionToken } from '../security/tokens.ts';

export interface IssuedResetToken {
  id: string;
  rawToken: string;
  expiresAt: string;
  expiresInMinutes: number;
}

export function issuePasswordResetToken(
  db: DbAdapter,
  config: AppConfig,
  userId: string,
  createdBy: string | null
): IssuedResetToken {
  const id = crypto.randomUUID();
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();
  const expiresInMinutes = config.passwordResetTtlMinutes;
  const expiresAt = new Date(now.getTime() + expiresInMinutes * 60_000).toISOString();
  const nowIso = now.toISOString();

  db.transaction(() => {
    db.run(
      'UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL',
      [nowIso, userId]
    );
    db.run(
      `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, used_at, created_by, created_at)
       VALUES (?, ?, ?, ?, NULL, ?, ?)`,
      [id, userId, tokenHash, expiresAt, createdBy, nowIso]
    );
  });

  return { id, rawToken, expiresAt, expiresInMinutes };
}

export function resolvePublicBaseUrl(config: AppConfig, req: Request): string {
  if (config.appUrl) {
    return config.appUrl.replace(/\/+$/, '');
  }
  const host = req.get('host');
  if (host) {
    return `${req.protocol}://${host}`;
  }
  return `http://localhost:${config.port}`;
}

export function buildResetPasswordUrl(baseUrl: string, rawToken: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/?resetToken=${encodeURIComponent(rawToken)}`;
}
