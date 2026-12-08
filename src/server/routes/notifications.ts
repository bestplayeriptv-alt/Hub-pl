import crypto from 'node:crypto';
import { Router } from 'express';
import type { AppConfig } from '../config/env.ts';
import type { DbAdapter } from '../db/adapter.ts';
import { createAuthMiddleware } from '../middleware/auth.ts';
import type { NotificationEntity } from '../types/domain.ts';
import { sanitizeText } from '../validation/validators.ts';

function toNotificationDto(row: NotificationEntity) {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    message: row.message,
    type: row.type,
    isRead: row.is_read === 1,
    targetPlatformId: row.target_platform_id,
    createdAt: row.created_at,
  };
}

export function createNotificationsRouter(db: DbAdapter, config: AppConfig) {
  const router = Router();
  const { requireAuth } = createAuthMiddleware(db, config);

  router.get('/', requireAuth, (req, res) => {
    const user = req.auth!.user;
    const rows = db.all<NotificationEntity>(
      `SELECT * FROM notifications
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 100`,
      [user.id]
    );
    res.json({
      notifications: rows.map(toNotificationDto),
      unreadCount: rows.filter((r) => r.is_read === 0).length,
      pushConfigured: config.expoPushEnabled,
    });
  });

  router.patch('/:id/read', requireAuth, (req, res) => {
    const user = req.auth!.user;
    const result = db.run(
      'UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?',
      [req.params.id, user.id]
    );
    if (Number(result.changes) === 0) {
      res.status(404).json({ error: 'Notificação não encontrada.' });
      return;
    }
    res.json({ success: true });
  });

  router.post('/read-all', requireAuth, (req, res) => {
    const user = req.auth!.user;
    db.run('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0', [user.id]);
    res.json({ success: true });
  });

  router.post('/push-token', requireAuth, (req, res) => {
    const user = req.auth!.user;
    const token = sanitizeText(req.body?.token, 255);
    const platform =
      req.body?.platform === 'ios' || req.body?.platform === 'web' ? req.body.platform : 'android';
    const deviceName = sanitizeText(req.body?.deviceName, 80) || 'Mobile';

    if (!token || token.length < 10) {
      res.status(400).json({ error: 'Push token inválido.' });
      return;
    }

    const now = new Date().toISOString();
    const existing = db.get<{ id: string }>('SELECT id FROM push_tokens WHERE token = ?', [token]);

    if (existing) {
      db.run(
        'UPDATE push_tokens SET user_id = ?, platform = ?, device_name = ?, updated_at = ? WHERE id = ?',
        [user.id, platform, deviceName, now, existing.id]
      );
    } else {
      db.run(
        `INSERT INTO push_tokens (id, user_id, token, platform, device_name, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [crypto.randomUUID(), user.id, token, platform, deviceName, now, now]
      );
    }

    res.status(201).json({
      registered: true,
      pushConfigured: config.expoPushEnabled,
    });
  });

  router.delete('/push-token', requireAuth, (req, res) => {
    const user = req.auth!.user;
    const token = sanitizeText(req.body?.token, 255);
    if (token) {
      db.run('DELETE FROM push_tokens WHERE user_id = ? AND token = ?', [user.id, token]);
    } else {
      db.run('DELETE FROM push_tokens WHERE user_id = ?', [user.id]);
    }
    res.json({ success: true });
  });

  return router;
}
