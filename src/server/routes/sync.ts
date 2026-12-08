import { Router } from 'express';
import type { AppConfig } from '../config/env.ts';
import type { DbAdapter } from '../db/adapter.ts';
import { createAuthMiddleware } from '../middleware/auth.ts';
import type { CategoryEntity, PlatformEntity, UserPreferencesEntity } from '../types/domain.ts';

const CONFLICT_POLICY = 'ADMIN_WINS_GLOBAL_OPTIMISTIC_LOCK';

function mapCategory(c: CategoryEntity) {
  return {
    id: c.id,
    name: c.name,
    slug: c.slug,
    icon: c.icon,
    color: c.color,
    description: c.description,
    sortOrder: c.sort_order,
    version: c.version ?? 1,
    ownerUserId: c.owner_user_id,
    isGlobal: c.is_global === 1,
    isDemo: c.is_demo === 1,
    updatedAt: c.updated_at,
  };
}

function mapPlatform(p: PlatformEntity, favSet: Set<string>) {
  return {
    id: p.id,
    name: p.name,
    url: p.url,
    domain: p.domain,
    icon: p.icon,
    color: p.color,
    categoryId: p.category_id,
    description: p.description,
    openMode: p.open_mode,
    sortOrder: p.sort_order,
    version: p.version ?? 1,
    status: p.status,
    ownerUserId: p.owner_user_id,
    isGlobal: p.is_global === 1,
    isDemo: p.is_demo === 1,
    isFavorite: favSet.has(p.id),
    updatedAt: p.updated_at,
  };
}

function mapPreferences(preferences: UserPreferencesEntity | undefined) {
  if (!preferences) return null;
  return {
    theme: preferences.theme,
    compactGrid: preferences.compact_grid === 1,
    autoSync: preferences.auto_sync === 1,
    syncIntervalSec: preferences.sync_interval_sec,
    defaultOpenMode: preferences.default_open_mode ?? 'INTERNAL_WEBVIEW',
    notificationsEnabled: preferences.notifications_enabled === 1,
    notifyNewPlatforms: preferences.notify_new_platforms === 1,
    notifyUpdates: preferences.notify_updates === 1,
    notifyAdminAlerts: preferences.notify_admin_alerts === 1,
  };
}

export function createSyncRouter(db: DbAdapter, config: AppConfig) {
  const router = Router();
  const { requireAuth } = createAuthMiddleware(db, config);

  router.get('/snapshot', requireAuth, (req, res) => {
    const user = req.auth!.user;
    const clientVersion = Number(req.query.sinceVersion || 0);
    const syncState = db.get<{ version: number; updated_at: string }>(
      'SELECT version, updated_at FROM sync_state WHERE id = 1'
    );
    const currentVersion = syncState?.version ?? 1;

    const categories = db.all<CategoryEntity>(
      `SELECT * FROM categories
       WHERE is_global = 1 OR owner_user_id = ?
       ORDER BY sort_order ASC, name ASC`,
      [user.id]
    );
    const platforms = db.all<PlatformEntity>(
      `SELECT * FROM platforms
       WHERE (is_global = 1 AND status = 'ACTIVE') OR owner_user_id = ?
       ORDER BY sort_order ASC, name ASC`,
      [user.id]
    );
    const favorites = db.all<{ platform_id: string; sort_order: number }>(
      'SELECT platform_id, sort_order FROM favorites WHERE user_id = ? ORDER BY sort_order ASC',
      [user.id]
    );
    const favSet = new Set(favorites.map((f) => f.platform_id));
    const preferences = db.get<UserPreferencesEntity>(
      'SELECT * FROM user_preferences WHERE user_id = ?',
      [user.id]
    );
    const unread = db.get<{ total: number }>(
      'SELECT COUNT(*) AS total FROM notifications WHERE user_id = ? AND is_read = 0',
      [user.id]
    );

    res.json({
      syncVersion: currentVersion,
      upToDate: clientVersion > 0 && clientVersion === currentVersion,
      conflictPolicy: CONFLICT_POLICY,
      serverTimestamp: new Date().toISOString(),
      lastCatalogChangeAt: syncState?.updated_at ?? new Date().toISOString(),
      categories: categories.map(mapCategory),
      platforms: platforms.map((p) => mapPlatform(p, favSet)),
      favorites: favorites.map((f) => ({
        platformId: f.platform_id,
        sortOrder: f.sort_order,
      })),
      preferences: mapPreferences(preferences),
      unreadNotificationsCount: unread?.total ?? 0,
    });
  });

  router.get('/changes', requireAuth, (req, res) => {
    const user = req.auth!.user;
    const rawSince = Number(req.query.since ?? 0);
    const sinceVersion = Number.isFinite(rawSince) && rawSince >= 0 ? Math.floor(rawSince) : 0;
    const scope = typeof req.query.scope === 'string' ? req.query.scope.trim() : '';
    const isAdminScope = user.role === 'ADMIN' && scope === 'admin';

    const syncState = db.get<{ version: number; updated_at: string }>(
      'SELECT version, updated_at FROM sync_state WHERE id = 1'
    );
    const currentVersion = syncState?.version ?? 1;

    const favorites = db.all<{ platform_id: string; sort_order: number }>(
      'SELECT platform_id, sort_order FROM favorites WHERE user_id = ? ORDER BY sort_order ASC',
      [user.id]
    );
    const favSet = new Set(favorites.map((f) => f.platform_id));
    const preferences = db.get<UserPreferencesEntity>(
      'SELECT * FROM user_preferences WHERE user_id = ?',
      [user.id]
    );
    const unread = db.get<{ total: number }>(
      'SELECT COUNT(*) AS total FROM notifications WHERE user_id = ? AND is_read = 0',
      [user.id]
    );

    if (sinceVersion >= currentVersion) {
      res.json({
        syncVersion: currentVersion,
        sinceVersion,
        hasChanges: false,
        conflictPolicy: CONFLICT_POLICY,
        serverTimestamp: new Date().toISOString(),
        lastCatalogChangeAt: syncState?.updated_at ?? new Date().toISOString(),
        categories: { upserted: [], deletedIds: [] },
        platforms: { upserted: [], deletedIds: [] },
        favorites: {
          items: favorites.map((f) => ({
            platformId: f.platform_id,
            sortOrder: f.sort_order,
          })),
        },
        preferences: mapPreferences(preferences),
        unreadNotificationsCount: unread?.total ?? 0,
      });
      return;
    }

    const upsertedCategories = db.all<CategoryEntity>(
      isAdminScope
        ? 'SELECT * FROM categories WHERE is_global = 1 AND sync_rev > ? ORDER BY sort_order ASC'
        : `SELECT * FROM categories
           WHERE (is_global = 1 OR owner_user_id = ?) AND sync_rev > ?
           ORDER BY sort_order ASC`,
      isAdminScope ? [sinceVersion] : [user.id, sinceVersion]
    );

    const upsertedPlatforms = db.all<PlatformEntity>(
      isAdminScope
        ? 'SELECT * FROM platforms WHERE sync_rev > ? ORDER BY sort_order ASC'
        : `SELECT * FROM platforms
           WHERE ((is_global = 1 AND status = 'ACTIVE') OR owner_user_id = ?) AND sync_rev > ?
           ORDER BY sort_order ASC`,
      isAdminScope ? [sinceVersion] : [user.id, sinceVersion]
    );

    const categoryTombstones = db
      .all<{ entity_id: string }>(
        `SELECT DISTINCT entity_id FROM sync_tombstones
         WHERE entity_type = 'category' AND sync_rev > ?
           AND (is_global = 1 OR owner_user_id = ?)`,
        [sinceVersion, user.id]
      )
      .map((r) => r.entity_id);

    const platformTombstoneIds = db
      .all<{ entity_id: string }>(
        `SELECT DISTINCT entity_id FROM sync_tombstones
         WHERE entity_type = 'platform' AND sync_rev > ?
           AND (is_global = 1 OR owner_user_id = ?)`,
        [sinceVersion, user.id]
      )
      .map((r) => r.entity_id);

    // Se uma plataforma global foi desativada pelo admin, remover do cache ativo de usuários comuns
    const deactivatedGlobalIds = isAdminScope
      ? []
      : db
          .all<{ id: string }>(
            "SELECT id FROM platforms WHERE is_global = 1 AND status = 'INACTIVE' AND sync_rev > ?",
            [sinceVersion]
          )
          .map((r) => r.id);

    const deletedPlatformIds = Array.from(
      new Set([...platformTombstoneIds, ...deactivatedGlobalIds])
    );

    res.json({
      syncVersion: currentVersion,
      sinceVersion,
      hasChanges: true,
      conflictPolicy: CONFLICT_POLICY,
      serverTimestamp: new Date().toISOString(),
      lastCatalogChangeAt: syncState?.updated_at ?? new Date().toISOString(),
      categories: {
        upserted: upsertedCategories.map(mapCategory),
        deletedIds: categoryTombstones,
      },
      platforms: {
        upserted: upsertedPlatforms.map((p) => mapPlatform(p, favSet)),
        deletedIds: deletedPlatformIds,
      },
      favorites: {
        items: favorites.map((f) => ({
          platformId: f.platform_id,
          sortOrder: f.sort_order,
        })),
      },
      preferences: mapPreferences(preferences),
      unreadNotificationsCount: unread?.total ?? 0,
    });
  });

  return router;
}
