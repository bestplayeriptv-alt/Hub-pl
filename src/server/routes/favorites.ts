import crypto from 'node:crypto';
import { Router } from 'express';
import type { AppConfig } from '../config/env.ts';
import type { DbAdapter } from '../db/adapter.ts';
import { bumpSyncVersion } from '../db/migrations.ts';
import { createAuthMiddleware } from '../middleware/auth.ts';
import type { PlatformEntity } from '../types/domain.ts';

export function createFavoritesRouter(db: DbAdapter, config: AppConfig) {
  const router = Router();
  const { requireAuth } = createAuthMiddleware(db, config);

  router.get('/', requireAuth, (req, res) => {
    const user = req.auth!.user;
    const rows = db.all<{
      platform_id: string;
      sort_order: number;
      created_at: string;
      name: string;
      url: string;
      domain: string;
      icon: string | null;
      color: string;
      category_id: string | null;
      description: string;
      open_mode: string;
      status: string;
    }>(
      `SELECT f.platform_id, f.sort_order, f.created_at,
              p.name, p.url, p.domain, p.icon, p.color, p.category_id, p.description, p.open_mode, p.status
       FROM favorites f
       JOIN platforms p ON p.id = f.platform_id
       WHERE f.user_id = ?
         AND ((p.is_global = 1 AND p.status = 'ACTIVE') OR p.owner_user_id = ?)
       ORDER BY f.sort_order ASC, f.created_at ASC`,
      [user.id, user.id]
    );

    res.json({
      favorites: rows.map((r) => ({
        platformId: r.platform_id,
        sortOrder: r.sort_order,
        createdAt: r.created_at,
        name: r.name,
        url: r.url,
        domain: r.domain,
        icon: r.icon,
        color: r.color,
        categoryId: r.category_id,
        description: r.description,
        openMode: r.open_mode,
        status: r.status,
      })),
    });
  });

  router.post('/reorder', requireAuth, (req, res) => {
    const user = req.auth!.user;
    const orderedPlatformIds = Array.isArray(req.body?.orderedPlatformIds)
      ? req.body.orderedPlatformIds.filter((id: unknown): id is string => typeof id === 'string')
      : [];

    if (orderedPlatformIds.length === 0) {
      res.status(400).json({ error: 'Informe orderedPlatformIds para reordenar favoritos.' });
      return;
    }

    db.transaction(() => {
      const syncRev = bumpSyncVersion(db);
      orderedPlatformIds.forEach((platformId: string, index: number) => {
        db.run(
          'UPDATE favorites SET sort_order = ?, sync_rev = ? WHERE user_id = ? AND platform_id = ?',
          [index + 1, syncRev, user.id, platformId]
        );
      });
    });

    res.json({ success: true });
  });

  router.post('/:platformId', requireAuth, (req, res) => {
    const user = req.auth!.user;
    const platform = db.get<PlatformEntity>('SELECT * FROM platforms WHERE id = ?', [
      req.params.platformId,
    ]);

    if (
      !platform ||
      !((platform.is_global === 1 && platform.status === 'ACTIVE') || platform.owner_user_id === user.id)
    ) {
      res.status(404).json({ error: 'Plataforma não encontrada.' });
      return;
    }

    const existing = db.get<{ id: string }>(
      'SELECT id FROM favorites WHERE user_id = ? AND platform_id = ?',
      [user.id, platform.id]
    );

    if (existing) {
      res.json({ success: true, alreadyFavorited: true });
      return;
    }

    const maxOrder = db.get<{ maxOrder: number | null }>(
      'SELECT MAX(sort_order) AS maxOrder FROM favorites WHERE user_id = ?',
      [user.id]
    );
    const sortOrder = (maxOrder?.maxOrder ?? 0) + 1;
    const now = new Date().toISOString();

    db.transaction(() => {
      const syncRev = bumpSyncVersion(db);
      db.run(
        'INSERT INTO favorites (id, user_id, platform_id, sort_order, sync_rev, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        [crypto.randomUUID(), user.id, platform.id, sortOrder, syncRev, now]
      );
    });

    res.status(201).json({ success: true });
  });

  router.delete('/:platformId', requireAuth, (req, res) => {
    const user = req.auth!.user;
    const now = new Date().toISOString();
    db.transaction(() => {
      const result = db.run('DELETE FROM favorites WHERE user_id = ? AND platform_id = ?', [
        user.id,
        req.params.platformId,
      ]);
      const syncRev = bumpSyncVersion(db);
      if (Number(result.changes) > 0) {
        db.run(
          `INSERT INTO sync_tombstones (id, entity_type, entity_id, owner_user_id, is_global, sync_rev, deleted_at)
           VALUES (?, 'favorite', ?, ?, 0, ?, ?)`,
          [crypto.randomUUID(), req.params.platformId, user.id, syncRev, now]
        );
      }
    });
    res.json({ success: true });
  });

  return router;
}
