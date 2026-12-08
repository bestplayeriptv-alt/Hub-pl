import { Router } from 'express';
import type { DbAdapter } from '../db/adapter.ts';

export function createHealthRouter(db: DbAdapter) {
  const router = Router();

  router.get('/', (_req, res) => {
    try {
      const row = db.get<{ ok: number }>('SELECT 1 AS ok');
      const sync = db.get<{ version: number; updated_at: string }>(
        'SELECT version, updated_at FROM sync_state WHERE id = 1'
      );

      res.json({
        status: row?.ok === 1 ? 'healthy' : 'degraded',
        app: 'HUB DE PLATAFORMAS',
        database: db.dialect,
        syncVersion: sync?.version ?? 1,
        uptimeSec: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({
        status: 'unhealthy',
        app: 'HUB DE PLATAFORMAS',
      });
    }
  });

  return router;
}
