import { Router } from 'express';
import type { AppConfig } from '../config/env.ts';
import type { DbAdapter } from '../db/adapter.ts';
import { createAuthMiddleware } from '../middleware/auth.ts';
import type { OpenMode, UserPreferencesEntity } from '../types/domain.ts';

function toPreferencesDto(row: UserPreferencesEntity) {
  return {
    theme: row.theme,
    compactGrid: row.compact_grid === 1,
    autoSync: row.auto_sync === 1,
    syncIntervalSec: row.sync_interval_sec,
    defaultOpenMode: row.default_open_mode,
    notificationsEnabled: row.notifications_enabled === 1,
    notifyNewPlatforms: row.notify_new_platforms === 1,
    notifyUpdates: row.notify_updates === 1,
    notifyAdminAlerts: row.notify_admin_alerts === 1,
    updatedAt: row.updated_at,
  };
}

export function createPreferencesRouter(db: DbAdapter, config: AppConfig) {
  const router = Router();
  const { requireAuth } = createAuthMiddleware(db, config);

  function getOrCreate(userId: string): UserPreferencesEntity {
    let row = db.get<UserPreferencesEntity>('SELECT * FROM user_preferences WHERE user_id = ?', [
      userId,
    ]);
    if (!row) {
      const now = new Date().toISOString();
      db.run(
        `INSERT INTO user_preferences
         (user_id, theme, compact_grid, auto_sync, sync_interval_sec, default_open_mode, notifications_enabled, notify_new_platforms, notify_updates, notify_admin_alerts, updated_at)
         VALUES (?, 'dark', 0, 1, 60, 'INTERNAL_WEBVIEW', 1, 1, 1, 1, ?)`,
        [userId, now]
      );
      row = db.get<UserPreferencesEntity>('SELECT * FROM user_preferences WHERE user_id = ?', [
        userId,
      ])!;
    }
    return row;
  }

  router.get('/', requireAuth, (req, res) => {
    const prefs = getOrCreate(req.auth!.user.id);
    res.json({ preferences: toPreferencesDto(prefs) });
  });

  router.patch('/', requireAuth, (req, res) => {
    const current = getOrCreate(req.auth!.user.id);
    const theme =
      req.body?.theme === 'light' || req.body?.theme === 'system' || req.body?.theme === 'dark'
        ? req.body.theme
        : current.theme;
    const compactGrid =
      typeof req.body?.compactGrid === 'boolean'
        ? req.body.compactGrid
          ? 1
          : 0
        : current.compact_grid;
    const autoSync =
      typeof req.body?.autoSync === 'boolean' ? (req.body.autoSync ? 1 : 0) : current.auto_sync;
    const syncIntervalSec =
      typeof req.body?.syncIntervalSec === 'number' &&
      Number.isFinite(req.body.syncIntervalSec) &&
      req.body.syncIntervalSec >= 15 &&
      req.body.syncIntervalSec <= 3600
        ? Math.floor(req.body.syncIntervalSec)
        : current.sync_interval_sec;
    const defaultOpenMode: OpenMode =
      req.body?.defaultOpenMode === 'EXTERNAL_BROWSER'
        ? 'EXTERNAL_BROWSER'
        : req.body?.defaultOpenMode === 'INTERNAL_WEBVIEW'
          ? 'INTERNAL_WEBVIEW'
          : current.default_open_mode;
    const notificationsEnabled =
      typeof req.body?.notificationsEnabled === 'boolean'
        ? req.body.notificationsEnabled
          ? 1
          : 0
        : current.notifications_enabled;
    const notifyNewPlatforms =
      typeof req.body?.notifyNewPlatforms === 'boolean'
        ? req.body.notifyNewPlatforms
          ? 1
          : 0
        : current.notify_new_platforms;
    const notifyUpdates =
      typeof req.body?.notifyUpdates === 'boolean'
        ? req.body.notifyUpdates
          ? 1
          : 0
        : current.notify_updates;
    const notifyAdminAlerts =
      typeof req.body?.notifyAdminAlerts === 'boolean'
        ? req.body.notifyAdminAlerts
          ? 1
          : 0
        : current.notify_admin_alerts;

    const now = new Date().toISOString();
    db.run(
      `UPDATE user_preferences
       SET theme = ?, compact_grid = ?, auto_sync = ?, sync_interval_sec = ?, default_open_mode = ?,
           notifications_enabled = ?, notify_new_platforms = ?, notify_updates = ?, notify_admin_alerts = ?, updated_at = ?
       WHERE user_id = ?`,
      [
        theme,
        compactGrid,
        autoSync,
        syncIntervalSec,
        defaultOpenMode,
        notificationsEnabled,
        notifyNewPlatforms,
        notifyUpdates,
        notifyAdminAlerts,
        now,
        req.auth!.user.id,
      ]
    );

    const updated = getOrCreate(req.auth!.user.id);
    res.json({ preferences: toPreferencesDto(updated) });
  });

  return router;
}
