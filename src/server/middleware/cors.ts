import type { NextFunction, Request, Response } from 'express';
import type { AppConfig } from '../config/env.ts';

export function createCorsMiddleware(config: AppConfig) {
  const allowedOrigins = new Set<string>();
  for (const raw of config.corsOrigins) {
    if (!raw || raw === '*') continue;
    try {
      allowedOrigins.add(new URL(raw).origin);
    } catch {
      // ignore malformed origin in env
    }
  }

  if (config.appUrl) {
    try {
      allowedOrigins.add(new URL(config.appUrl).origin);
    } catch {
      // ignore invalid APP_URL
    }
  }

  return function corsMiddleware(req: Request, res: Response, next: NextFunction): void {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    const hostHeader = req.get('host');
    const requestHostOrigin = hostHeader ? `${req.protocol}://${hostHeader}` : '';

    const isSameOrigin = Boolean(origin && requestHostOrigin && origin === requestHostOrigin);
    const isExplicitlyAllowed = Boolean(origin && allowedOrigins.has(origin));
    const isLocalDevOrigin =
      !config.isProduction &&
      Boolean(origin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin));

    const originPermitted = !origin || isSameOrigin || isExplicitlyAllowed || isLocalDevOrigin;

    if (origin && originPermitted) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    }

    if (req.method === 'OPTIONS') {
      if (!originPermitted) {
        res.status(403).json({
          error: 'Origem não autorizada pela política de CORS.',
          code: 'CORS_ORIGIN_FORBIDDEN',
        });
        return;
      }
      res.status(204).end();
      return;
    }

    const isMutatingMethod =
      req.method === 'POST' ||
      req.method === 'PUT' ||
      req.method === 'PATCH' ||
      req.method === 'DELETE';

    if (origin && !originPermitted && isMutatingMethod) {
      res.status(403).json({
        error: 'Origem não autorizada pela política de CORS.',
        code: 'CORS_ORIGIN_FORBIDDEN',
      });
      return;
    }

    next();
  };
}
