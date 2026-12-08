import type { NextFunction, Request, Response } from 'express';
import type { AppConfig } from '../config/env.ts';
import type { DbAdapter } from '../db/adapter.ts';
import { hashSessionToken, verifySessionToken } from '../security/tokens.ts';
import type { PublicUser, SessionEntity, UserEntity } from '../types/domain.ts';

export interface AuthenticatedContext {
  user: PublicUser;
  sessionId: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthenticatedContext;
    }
  }
}

export function toPublicUser(row: UserEntity): PublicUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastLoginAt: row.last_login_at,
  };
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
  return token.trim();
}

export function createAuthMiddleware(db: DbAdapter, config: AppConfig) {
  function resolveAuth(req: Request): AuthenticatedContext | null {
    const token = extractBearerToken(req);
    if (!token) return null;

    const payload = verifySessionToken(token, config.sessionSecret);
    if (!payload) return null;

    const tokenHash = hashSessionToken(token);
    const session = db.get<SessionEntity>(
      'SELECT * FROM sessions WHERE id = ? AND token_hash = ? AND revoked_at IS NULL',
      [payload.sid, tokenHash]
    );
    if (!session) return null;

    if (new Date(session.expires_at).getTime() <= Date.now()) {
      return null;
    }

    const user = db.get<UserEntity>('SELECT * FROM users WHERE id = ?', [payload.sub]);
    if (!user || user.status !== 'ACTIVE') {
      return null;
    }

    return {
      user: toPublicUser(user),
      sessionId: session.id,
    };
  }

  function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
    req.auth = resolveAuth(req) ?? undefined;
    next();
  }

  function requireAuth(req: Request, res: Response, next: NextFunction): void {
    const auth = resolveAuth(req);
    if (!auth) {
      res.status(401).json({
        error: 'Autenticação necessária ou sessão expirada.',
        code: 'UNAUTHORIZED',
      });
      return;
    }
    req.auth = auth;
    next();
  }

  function requireAdmin(req: Request, res: Response, next: NextFunction): void {
    const auth = resolveAuth(req);
    if (!auth) {
      res.status(401).json({
        error: 'Autenticação necessária ou sessão expirada.',
        code: 'UNAUTHORIZED',
      });
      return;
    }
    if (auth.user.role !== 'ADMIN') {
      res.status(403).json({
        error: 'Acesso restrito a administradores.',
        code: 'FORBIDDEN',
      });
      return;
    }
    req.auth = auth;
    next();
  }

  return { optionalAuth, requireAuth, requireAdmin };
}
