import type { NextFunction, Request, Response } from 'express';

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix?: string;
  keyExtractor?: (req: Request) => string | null;
  errorMessage?: string;
}

function pruneExpired(buckets: Map<string, Bucket>, now: number): void {
  if (buckets.size > 5000) {
    for (const [entryKey, entry] of buckets.entries()) {
      if (entry.resetAt <= now) {
        buckets.delete(entryKey);
      }
    }
  }
}

export function createRateLimiter(options: RateLimiterOptions) {
  const buckets = new Map<string, Bucket>();
  const prefix = options.keyPrefix ?? 'global';
  const errorMessage =
    options.errorMessage ??
    'Muitas requisições em sequência. Aguarde alguns instantes e tente novamente.';

  return function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
    const rawKey = options.keyExtractor
      ? options.keyExtractor(req)
      : req.ip || req.socket.remoteAddress || 'unknown';

    if (!rawKey) {
      next();
      return;
    }

    const now = Date.now();
    const key = `${prefix}:${rawKey}`;
    pruneExpired(buckets, now);

    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.maxRequests - 1)));
      next();
      return;
    }

    existing.count += 1;
    const remaining = Math.max(0, options.maxRequests - existing.count);
    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (existing.count > options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: errorMessage,
        code: 'RATE_LIMIT_EXCEEDED',
      });
      return;
    }

    next();
  };
}

export interface AccountAttemptLimiter {
  checkMiddleware: (req: Request, res: Response, next: NextFunction) => void;
  recordFailure: (accountKey: string) => void;
  reset: (accountKey: string) => void;
}

export function createAccountAttemptLimiter(options: {
  windowMs: number;
  maxAttempts: number;
  prefix?: string;
}): AccountAttemptLimiter {
  const buckets = new Map<string, Bucket>();
  const prefix = options.prefix ?? 'acct';

  function normalizeKey(raw: string): string {
    return `${prefix}:${raw.trim().toLowerCase()}`;
  }

  function checkMiddleware(req: Request, res: Response, next: NextFunction): void {
    const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!rawEmail) {
      next();
      return;
    }

    const now = Date.now();
    const key = normalizeKey(rawEmail);
    const existing = buckets.get(key);

    if (existing && existing.resetAt <= now) {
      buckets.delete(key);
    } else if (existing && existing.count >= options.maxAttempts) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error:
          'Muitas tentativas seguidas para esta conta. Aguarde alguns minutos ou solicite a redefinição de senha.',
        code: 'ACCOUNT_RATE_LIMIT_EXCEEDED',
      });
      return;
    }

    next();
  }

  function recordFailure(accountKey: string): void {
    if (!accountKey.trim()) return;
    const now = Date.now();
    pruneExpired(buckets, now);
    const key = normalizeKey(accountKey);
    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      return;
    }
    existing.count += 1;
  }

  function reset(accountKey: string): void {
    if (!accountKey.trim()) return;
    buckets.delete(normalizeKey(accountKey));
  }

  return { checkMiddleware, recordFailure, reset };
}
