import express from 'express';
import { loadConfig, type AppConfig } from './config/env.ts';
import { createDatabaseAdapter, type DbAdapter } from './db/adapter.ts';
import { runMigrations } from './db/migrations.ts';
import { seedDemoCatalog } from './db/seed.ts';
import { createCorsMiddleware } from './middleware/cors.ts';
import { createSecurityHeadersMiddleware } from './middleware/securityHeaders.ts';
import { createAdminRouter } from './routes/admin.ts';
import { createAuthRouter, type AuthRouterDeps } from './routes/auth.ts';
import { createCategoriesRouter } from './routes/categories.ts';
import { createFavoritesRouter } from './routes/favorites.ts';
import { createHealthRouter } from './routes/health.ts';
import { createNotificationsRouter } from './routes/notifications.ts';
import { createPlatformsRouter, type PlatformsRouterDeps } from './routes/platforms.ts';
import { createPreferencesRouter } from './routes/preferences.ts';
import { createSyncRouter } from './routes/sync.ts';
import { createRateLimiter } from './security/rateLimit.ts';
import { resolveSafeUploadedIconPath } from './services/uploadService.ts';

export interface CreateAppOptions {
  config?: Partial<AppConfig>;
  db?: DbAdapter;
  seedDemo?: boolean;
  platformDeps?: PlatformsRouterDeps;
  authDeps?: AuthRouterDeps;
}

export function createApp(options: CreateAppOptions = {}) {
  const config = loadConfig(options.config);
  const db = options.db ?? createDatabaseAdapter(config.databaseDialect, config.sqlitePath);

  runMigrations(db);
  if (options.seedDemo !== false) {
    seedDemoCatalog(db);
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(createSecurityHeadersMiddleware(config));
  app.use(createCorsMiddleware(config));
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/uploads/:filename', (req, res) => {
    const resolved = resolveSafeUploadedIconPath(config.uploadDir, req.params.filename);
    if (!resolved) {
      res.status(404).json({ error: 'Arquivo não encontrado.' });
      return;
    }
    res.setHeader('Content-Type', resolved.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.sendFile(resolved.filePath);
  });

  const generalLimiter = createRateLimiter({
    windowMs: config.rateLimitWindowMs,
    maxRequests: config.rateLimitMax,
    keyPrefix: 'api',
  });

  const authLimiter = createRateLimiter({
    windowMs: config.rateLimitWindowMs,
    maxRequests: config.authRateLimitMax,
    keyPrefix: 'auth-ip',
  });

  const forgotEmailLimiter = createRateLimiter({
    windowMs: config.authAccountLockWindowMs,
    maxRequests: 5,
    keyPrefix: 'forgot-acct',
    keyExtractor: (req) =>
      typeof req.body?.email === 'string' && req.body.email.trim()
        ? req.body.email.trim().toLowerCase()
        : null,
  });

  app.use('/api', generalLimiter);
  app.use('/api/auth/login', authLimiter);
  app.use('/api/auth/register', authLimiter);
  app.use('/api/auth/setup-admin', authLimiter);
  app.use('/api/auth/forgot-password', authLimiter, forgotEmailLimiter);
  app.use('/api/auth/reset-password', authLimiter);

  app.use('/api/health', createHealthRouter(db));
  app.use('/api/auth', createAuthRouter(db, config, options.authDeps));
  app.use('/api/categories', createCategoriesRouter(db, config));
  app.use('/api/platforms', createPlatformsRouter(db, config, options.platformDeps));
  app.use('/api/favorites', createFavoritesRouter(db, config));
  app.use('/api/preferences', createPreferencesRouter(db, config));
  app.use('/api/notifications', createNotificationsRouter(db, config));
  app.use('/api/admin', createAdminRouter(db, config));
  app.use('/api/sync', createSyncRouter(db, config));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint da API não encontrado.' });
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'JSON inválido no corpo da requisição.' });
      return;
    }
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.too.large') {
      res.status(413).json({ error: 'O tamanho da requisição excede o limite de 1 MB.' });
      return;
    }
    res.status(500).json({ error: 'Erro interno do servidor.' });
  });

  return { app, db, config };
}
