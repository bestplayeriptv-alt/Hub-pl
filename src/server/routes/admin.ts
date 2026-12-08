import crypto from 'node:crypto';
import { Router } from 'express';
import type { AppConfig } from '../config/env.ts';
import type { DbAdapter, SqlParam } from '../db/adapter.ts';
import { bumpSyncVersion } from '../db/migrations.ts';
import { createAuthMiddleware, toPublicUser } from '../middleware/auth.ts';
import { recordAuditLog } from '../services/auditService.ts';
import { dispatchNotification, type NotificationAudience } from '../services/notificationService.ts';
import {
  buildResetPasswordUrl,
  issuePasswordResetToken,
  resolvePublicBaseUrl,
} from '../services/passwordResetService.ts';
import { saveValidatedIconUpload, validateIconUploadPayload } from '../services/uploadService.ts';
import type { NotificationType, SessionEntity, UserEntity, UserRole } from '../types/domain.ts';
import { sanitizeText } from '../validation/validators.ts';

function safeParseJson(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function createAdminRouter(db: DbAdapter, config: AppConfig) {
  const router = Router();
  const { requireAdmin } = createAuthMiddleware(db, config);

  router.use(requireAdmin);

  router.get('/dashboard', (_req, res) => {
    const totalPlatforms =
      db.get<{ total: number }>('SELECT COUNT(*) AS total FROM platforms')?.total ?? 0;
    const activePlatforms =
      db.get<{ total: number }>("SELECT COUNT(*) AS total FROM platforms WHERE status = 'ACTIVE'")
        ?.total ?? 0;
    const inactivePlatforms =
      db.get<{ total: number }>("SELECT COUNT(*) AS total FROM platforms WHERE status = 'INACTIVE'")
        ?.total ?? 0;
    const totalUsers = db.get<{ total: number }>('SELECT COUNT(*) AS total FROM users')?.total ?? 0;
    const activeUsers =
      db.get<{ total: number }>("SELECT COUNT(*) AS total FROM users WHERE status = 'ACTIVE'")
        ?.total ?? 0;
    const inactiveUsers =
      db.get<{ total: number }>("SELECT COUNT(*) AS total FROM users WHERE status = 'INACTIVE'")
        ?.total ?? 0;
    const totalCategories =
      db.get<{ total: number }>('SELECT COUNT(*) AS total FROM categories WHERE is_global = 1')
        ?.total ?? 0;
    const syncState = db.get<{ version: number; updated_at: string }>(
      'SELECT version, updated_at FROM sync_state WHERE id = 1'
    );

    res.json({
      metrics: {
        totalPlatforms,
        activePlatforms,
        inactivePlatforms,
        totalUsers,
        activeUsers,
        inactiveUsers,
        totalCategories,
        syncVersion: syncState?.version ?? 1,
        lastSyncUpdateAt: syncState?.updated_at ?? new Date().toISOString(),
      },
    });
  });

  router.post('/uploads/icon', (req, res) => {
    try {
      const validated = validateIconUploadPayload({
        dataBase64: req.body?.dataBase64,
        mimeType: req.body?.mimeType,
      });
      const filename = saveValidatedIconUpload(config.uploadDir, validated);
      const iconUrl = `/api/uploads/${filename}`;

      recordAuditLog(db, {
        actorUserId: req.auth!.user.id,
        action: 'PLATFORM_ICON_UPLOADED',
        entityType: 'upload',
        entityId: filename,
        details: { mimeType: validated.mimeType, sizeBytes: validated.buffer.length },
        ipAddress: req.ip ?? null,
      });

      res.status(201).json({
        iconUrl,
        filename,
        mimeType: validated.mimeType,
        sizeBytes: validated.buffer.length,
      });
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : 'Arquivo de imagem inválido.',
        code: 'INVALID_UPLOAD',
      });
    }
  });

  router.get('/users', (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const roleFilter = typeof req.query.role === 'string' ? req.query.role.trim().toUpperCase() : '';
    const statusFilter =
      typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';
    const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(String(req.query.limit || '12'), 10) || 12));
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: SqlParam[] = [];

    if (search) {
      conditions.push('(LOWER(u.name) LIKE ? OR LOWER(u.email) LIKE ?)');
      const pattern = `%${search}%`;
      params.push(pattern, pattern);
    }
    if (roleFilter === 'ADMIN' || roleFilter === 'USER') {
      conditions.push('u.role = ?');
      params.push(roleFilter);
    }
    if (statusFilter === 'ACTIVE' || statusFilter === 'INACTIVE') {
      conditions.push('u.status = ?');
      params.push(statusFilter);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const totalRow = db.get<{ total: number }>(
      `SELECT COUNT(*) AS total FROM users u ${whereClause}`,
      params
    );
    const total = totalRow?.total ?? 0;

    const rows = db.all<UserEntity & { active_sessions_count: number }>(
      `SELECT u.*,
              (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.revoked_at IS NULL) AS active_sessions_count
       FROM users u
       ${whereClause}
       ORDER BY u.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    res.json({
      users: rows.map((row) => ({
        ...toPublicUser(row),
        activeSessionsCount: row.active_sessions_count ?? 0,
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  });

  router.patch('/users/:id', (req, res) => {
    const target = db.get<UserEntity>('SELECT * FROM users WHERE id = ?', [req.params.id]);
    if (!target) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }

    const nextRole =
      req.body?.role === 'ADMIN' || req.body?.role === 'USER' ? req.body.role : target.role;
    const nextStatus =
      req.body?.status === 'ACTIVE' || req.body?.status === 'INACTIVE'
        ? req.body.status
        : target.status;

    if (target.id === req.auth!.user.id && (nextRole !== 'ADMIN' || nextStatus !== 'ACTIVE')) {
      res.status(400).json({
        error:
          'Você não pode remover sua própria permissão de administrador ou desativar sua própria conta.',
      });
      return;
    }

    if (target.role === 'ADMIN' && (nextRole !== 'ADMIN' || nextStatus !== 'ACTIVE')) {
      const otherAdmins = db.get<{ total: number }>(
        "SELECT COUNT(*) AS total FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE' AND id != ?",
        [target.id]
      );
      if ((otherAdmins?.total ?? 0) === 0) {
        res.status(409).json({
          error: 'Deve existir pelo menos um administrador ativo no sistema.',
        });
        return;
      }
    }

    const now = new Date().toISOString();
    db.transaction(() => {
      db.run('UPDATE users SET role = ?, status = ?, updated_at = ? WHERE id = ?', [
        nextRole,
        nextStatus,
        now,
        target.id,
      ]);

      if (nextStatus === 'INACTIVE') {
        db.run('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [
          now,
          target.id,
        ]);
      }

      recordAuditLog(db, {
        actorUserId: req.auth!.user.id,
        action: 'USER_UPDATED_BY_ADMIN',
        entityType: 'user',
        entityId: target.id,
        details: {
          email: target.email,
          previousRole: target.role,
          nextRole,
          previousStatus: target.status,
          nextStatus,
        },
        ipAddress: req.ip ?? null,
      });

      bumpSyncVersion(db);
    });

    const updated = db.get<UserEntity>('SELECT * FROM users WHERE id = ?', [target.id])!;
    res.json({ user: toPublicUser(updated) });
  });

  router.get('/users/:id/sessions', (req, res) => {
    const target = db.get<{ id: string }>('SELECT id FROM users WHERE id = ?', [req.params.id]);
    if (!target) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }

    const rows = db.all<SessionEntity>(
      `SELECT id, user_id, device_name, user_agent, ip_address, expires_at, revoked_at, created_at
       FROM sessions
       WHERE user_id = ? AND revoked_at IS NULL
       ORDER BY created_at DESC`,
      [target.id]
    );

    res.json({
      sessions: rows.map((row) => ({
        id: row.id,
        deviceName: row.device_name,
        userAgent: row.user_agent,
        ipAddress: row.ip_address,
        expiresAt: row.expires_at,
        createdAt: row.created_at,
        isCurrent: row.id === req.auth!.sessionId,
      })),
    });
  });

  router.delete('/users/:id/sessions/:sessionId', (req, res) => {
    const now = new Date().toISOString();
    let changed = 0;

    db.transaction(() => {
      const result = db.run(
        'UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL',
        [now, req.params.sessionId, req.params.id]
      );
      changed = Number(result.changes);
      if (changed > 0) {
        recordAuditLog(db, {
          actorUserId: req.auth!.user.id,
          action: 'USER_SESSION_REVOKED',
          entityType: 'session',
          entityId: req.params.sessionId,
          details: { targetUserId: req.params.id },
          ipAddress: req.ip ?? null,
        });
        bumpSyncVersion(db);
      }
    });

    if (changed === 0) {
      res.status(404).json({ error: 'Sessão ativa não encontrada.' });
      return;
    }

    res.json({ success: true });
  });

  router.post('/users/:id/reset-password-link', (req, res) => {
    const target = db.get<UserEntity>('SELECT * FROM users WHERE id = ?', [req.params.id]);
    if (!target) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }

    if (target.status !== 'ACTIVE') {
      res.status(400).json({
        error: 'Ative a conta do usuário antes de gerar um link de redefinição de senha.',
      });
      return;
    }

    const issued = issuePasswordResetToken(db, config, target.id, req.auth!.user.id);
    const resetUrl = buildResetPasswordUrl(resolvePublicBaseUrl(config, req), issued.rawToken);

    recordAuditLog(db, {
      actorUserId: req.auth!.user.id,
      action: 'ADMIN_PASSWORD_RESET_LINK_CREATED',
      entityType: 'user',
      entityId: target.id,
      details: { targetEmail: target.email, expiresAt: issued.expiresAt },
      ipAddress: req.ip ?? null,
    });

    res.status(201).json({
      resetUrl,
      expiresAt: issued.expiresAt,
      expiresInMinutes: issued.expiresInMinutes,
    });
  });

  router.get('/audit-logs', (req, res) => {
    const action = typeof req.query.action === 'string' ? req.query.action.trim() : '';
    const actorUserId =
      typeof req.query.actorUserId === 'string' ? req.query.actorUserId.trim() : '';
    const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
    const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';
    const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit || '25'), 10) || 25));
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: SqlParam[] = [];

    if (action) {
      conditions.push('l.action = ?');
      params.push(action);
    }
    if (actorUserId) {
      conditions.push('l.actor_user_id = ?');
      params.push(actorUserId);
    }
    if (from) {
      conditions.push('l.created_at >= ?');
      params.push(from.length === 10 ? `${from}T00:00:00.000Z` : from);
    }
    if (to) {
      conditions.push('l.created_at <= ?');
      params.push(to.length === 10 ? `${to}T23:59:59.999Z` : to);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const totalRow = db.get<{ total: number }>(
      `SELECT COUNT(*) AS total FROM admin_audit_logs l ${whereClause}`,
      params
    );
    const total = totalRow?.total ?? 0;

    const rows = db.all<{
      id: string;
      actor_user_id: string | null;
      actor_name: string | null;
      actor_email: string | null;
      action: string;
      entity_type: string;
      entity_id: string | null;
      details_json: string | null;
      ip_address: string | null;
      created_at: string;
    }>(
      `SELECT l.*, u.name AS actor_name, u.email AS actor_email
       FROM admin_audit_logs l
       LEFT JOIN users u ON u.id = l.actor_user_id
       ${whereClause}
       ORDER BY l.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    const distinctActions = db
      .all<{ action: string }>('SELECT DISTINCT action FROM admin_audit_logs ORDER BY action ASC')
      .map((r) => r.action);

    res.json({
      logs: rows.map((row) => ({
        id: row.id,
        actorUserId: row.actor_user_id,
        actorName: row.actor_name,
        actorEmail: row.actor_email,
        action: row.action,
        entityType: row.entity_type,
        entityId: row.entity_id,
        details: safeParseJson(row.details_json),
        ipAddress: row.ip_address,
        createdAt: row.created_at,
      })),
      availableActions: distinctActions,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  });

  router.post('/notifications', (req, res) => {
    const title = sanitizeText(req.body?.title, 100);
    const message = sanitizeText(req.body?.message, 400);
    const type: NotificationType =
      req.body?.type === 'NEW_PLATFORM' ||
      req.body?.type === 'UPDATE' ||
      req.body?.type === 'SYSTEM'
        ? req.body.type
        : 'ADMIN_NOTICE';

    const legacyUserId =
      typeof req.body?.userId === 'string' && req.body.userId.trim() ? req.body.userId.trim() : null;
    const rawUserIds = Array.isArray(req.body?.targetUserIds)
      ? req.body.targetUserIds.filter((id: unknown): id is string => typeof id === 'string' && id.trim().length > 0)
      : [];
    const targetUserIds = legacyUserId ? [legacyUserId] : rawUserIds;

    let audience: NotificationAudience = 'ALL';
    if (req.body?.audience === 'USERS' || targetUserIds.length > 0) {
      audience = 'USERS';
    } else if (req.body?.audience === 'ROLE') {
      audience = 'ROLE';
    }

    const targetRole: UserRole | undefined =
      req.body?.targetRole === 'ADMIN' || req.body?.targetRole === 'USER'
        ? req.body.targetRole
        : undefined;

    const targetPlatformId =
      typeof req.body?.targetPlatformId === 'string' && req.body.targetPlatformId.trim()
        ? req.body.targetPlatformId.trim()
        : null;

    if (title.length < 2 || message.length < 2) {
      res.status(400).json({ error: 'Informe título e mensagem válidos.' });
      return;
    }

    if (audience === 'ROLE' && !targetRole) {
      res.status(400).json({ error: 'Informe o perfil de destino (ADMIN ou USER).' });
      return;
    }

    if (audience === 'USERS' && targetUserIds.length === 0) {
      res.status(400).json({ error: 'Selecione ao menos um usuário destinatário.' });
      return;
    }

    let result = { inAppSentCount: 0, pushAttemptedCount: 0 };

    db.transaction(() => {
      result = dispatchNotification(db, config, {
        title,
        message,
        type,
        audience,
        targetRole,
        targetUserIds,
        targetPlatformId,
        createdBy: req.auth!.user.id,
      });

      recordAuditLog(db, {
        actorUserId: req.auth!.user.id,
        action: 'NOTIFICATION_DISPATCHED',
        entityType: 'notification',
        details: {
          title,
          type,
          audience,
          targetRole: targetRole ?? null,
          targetUserIdsCount: targetUserIds.length,
          inAppSentCount: result.inAppSentCount,
          pushAttemptedCount: result.pushAttemptedCount,
        },
        ipAddress: req.ip ?? null,
      });

      bumpSyncVersion(db);
    });

    res.status(201).json({
      success: true,
      inAppSentCount: result.inAppSentCount,
      pushAttemptedCount: result.pushAttemptedCount,
      pushConfigured: config.expoPushEnabled,
    });
  });

  return router;
}
