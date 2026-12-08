import crypto from 'node:crypto';
import { Router } from 'express';
import type { AppConfig } from '../config/env.ts';
import type { DbAdapter } from '../db/adapter.ts';
import { bumpSyncVersion } from '../db/migrations.ts';
import { createAuthMiddleware } from '../middleware/auth.ts';
import { SsrfProtectionError, validateExternalUrlSyntax, type DnsResolver } from '../security/ssrf.ts';
import { recordAuditLog } from '../services/auditService.ts';
import { inspectPlatformUrl } from '../services/metadataService.ts';
import { dispatchNotification } from '../services/notificationService.ts';
import type { OpenMode, PlatformEntity, RecordStatus } from '../types/domain.ts';
import { isValidHexColor, isValidSafeIconUrl, sanitizeText } from '../validation/validators.ts';

function toPlatformDto(row: PlatformEntity, favoriteIds?: Set<string>) {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    domain: row.domain,
    icon: row.icon,
    color: row.color,
    categoryId: row.category_id,
    description: row.description,
    openMode: row.open_mode,
    sortOrder: row.sort_order,
    version: row.version ?? 1,
    syncRev: row.sync_rev ?? 1,
    status: row.status,
    ownerUserId: row.owner_user_id,
    isGlobal: row.is_global === 1,
    isDemo: row.is_demo === 1,
    isFavorite: favoriteIds ? favoriteIds.has(row.id) : false,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface PlatformsRouterDeps {
  dnsResolver?: DnsResolver;
  fetchImpl?: typeof fetch;
}

export function createPlatformsRouter(
  db: DbAdapter,
  config: AppConfig,
  deps: PlatformsRouterDeps = {}
) {
  const router = Router();
  const { requireAuth } = createAuthMiddleware(db, config);

  function getUserFavoriteSet(userId: string): Set<string> {
    const rows = db.all<{ platform_id: string }>(
      'SELECT platform_id FROM favorites WHERE user_id = ?',
      [userId]
    );
    return new Set(rows.map((r) => r.platform_id));
  }

  function canAccessPlatform(platform: PlatformEntity, userId: string, role: 'ADMIN' | 'USER'): boolean {
    if (role === 'ADMIN') return true;
    if (platform.is_global === 1 && platform.status === 'ACTIVE') return true;
    return platform.owner_user_id === userId;
  }

  function canModifyPlatform(platform: PlatformEntity, userId: string, role: 'ADMIN' | 'USER'): boolean {
    if (role === 'ADMIN') return true;
    return platform.is_global === 0 && platform.owner_user_id === userId;
  }

  router.get('/', requireAuth, (req, res) => {
    const user = req.auth!.user;
    const categoryId = typeof req.query.categoryId === 'string' ? req.query.categoryId.trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const scope = typeof req.query.scope === 'string' ? req.query.scope.trim() : '';

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (user.role === 'ADMIN' && scope === 'admin') {
      if (statusFilter === 'ACTIVE' || statusFilter === 'INACTIVE') {
        conditions.push('status = ?');
        params.push(statusFilter);
      }
    } else {
      conditions.push("((is_global = 1 AND status = 'ACTIVE') OR owner_user_id = ?)");
      params.push(user.id);
    }

    if (categoryId) {
      conditions.push('category_id = ?');
      params.push(categoryId);
    }

    if (search) {
      conditions.push('(LOWER(name) LIKE ? OR LOWER(domain) LIKE ? OR LOWER(description) LIKE ?)');
      const pattern = `%${search}%`;
      params.push(pattern, pattern, pattern);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db.all<PlatformEntity>(
      `SELECT * FROM platforms ${whereClause} ORDER BY sort_order ASC, name ASC`,
      params
    );

    const favSet = getUserFavoriteSet(user.id);
    res.json({ platforms: rows.map((row) => toPlatformDto(row, favSet)) });
  });

  router.post('/inspect-url', requireAuth, async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Informe uma URL para inspeção.' });
      return;
    }

    try {
      const metadata = await inspectPlatformUrl(rawUrl, {
        resolver: deps.dnsResolver,
        fetchImpl: deps.fetchImpl,
      });
      res.json({ metadata });
    } catch (error) {
      if (error instanceof SsrfProtectionError) {
        res.status(400).json({ error: error.message, code: error.code });
        return;
      }
      res.status(400).json({ error: 'Não foi possível validar a URL informada.' });
    }
  });

  router.post('/', requireAuth, (req, res) => {
    const user = req.auth!.user;
    const name = sanitizeText(req.body?.name, 80);
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const description = sanitizeText(req.body?.description, 320);
    const rawIcon = typeof req.body?.icon === 'string' ? req.body.icon.trim().slice(0, 512) : null;
    const rawColor = sanitizeText(req.body?.color, 12) || '#18181B';
    const color = isValidHexColor(rawColor) ? rawColor : '#18181B';
    const categoryId =
      typeof req.body?.categoryId === 'string' && req.body.categoryId.trim()
        ? req.body.categoryId.trim()
        : null;
    const openMode: OpenMode =
      req.body?.openMode === 'EXTERNAL_BROWSER' ? 'EXTERNAL_BROWSER' : 'INTERNAL_WEBVIEW';
    const requestedGlobal = req.body?.isGlobal === true;
    const isGlobal = user.role === 'ADMIN' && requestedGlobal ? 1 : 0;
    const status: RecordStatus =
      req.body?.status === 'INACTIVE' && (isGlobal === 0 || user.role === 'ADMIN')
        ? 'INACTIVE'
        : 'ACTIVE';

    if (name.length < 2) {
      res.status(400).json({ error: 'Informe o nome da plataforma com pelo menos 2 caracteres.' });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = validateExternalUrlSyntax(rawUrl);
    } catch (error) {
      if (error instanceof SsrfProtectionError) {
        res.status(400).json({ error: error.message, code: error.code });
        return;
      }
      res.status(400).json({ error: 'URL inválida.' });
      return;
    }

    if (rawIcon && !isValidSafeIconUrl(rawIcon)) {
      res.status(400).json({ error: 'URL de ícone inválida. Use apenas http:// ou https://.' });
      return;
    }

    if (categoryId) {
      const cat = db.get<{ id: string }>(
        'SELECT id FROM categories WHERE id = ? AND (is_global = 1 OR owner_user_id = ?)',
        [categoryId, user.id]
      );
      if (!cat) {
        res.status(400).json({ error: 'Categoria informada não existe ou não está acessível.' });
        return;
      }
    }

    const domain = parsedUrl.hostname.replace(/^www\./i, '').toLowerCase();
    const maxOrder = db.get<{ maxOrder: number | null }>('SELECT MAX(sort_order) AS maxOrder FROM platforms');
    const sortOrder =
      typeof req.body?.sortOrder === 'number' && Number.isFinite(req.body.sortOrder)
        ? Math.max(0, Math.floor(req.body.sortOrder))
        : (maxOrder?.maxOrder ?? 0) + 1;

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const ownerUserId = isGlobal === 1 ? null : user.id;

    db.transaction(() => {
      const syncRev = bumpSyncVersion(db);
      db.run(
        `INSERT INTO platforms
         (id, name, url, domain, icon, color, category_id, description, open_mode, sort_order, version, sync_rev, status, owner_user_id, is_global, is_demo, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, 0, ?, ?)`,
        [
          id,
          name,
          parsedUrl.toString(),
          domain,
          rawIcon || `${parsedUrl.origin}/favicon.ico`,
          color,
          categoryId,
          description,
          openMode,
          sortOrder,
          syncRev,
          status,
          ownerUserId,
          isGlobal,
          now,
          now,
        ]
      );

      if (isGlobal === 1) {
        recordAuditLog(db, {
          actorUserId: user.id,
          action: 'PLATFORM_CREATED',
          entityType: 'platform',
          entityId: id,
          details: { name, domain, isGlobal: true },
          ipAddress: req.ip ?? null,
        });
      }
    });

    if (isGlobal === 1 && status === 'ACTIVE') {
      try {
        dispatchNotification(db, config, {
          title: `Nova plataforma: ${name}`,
          message: description
            ? `${name} (${domain}) foi adicionada ao Hub: ${description}`
            : `${name} (${domain}) já está disponível no catálogo global.`,
          type: 'NEW_PLATFORM',
          audience: 'ALL',
          targetPlatformId: id,
          createdBy: user.id,
        });
      } catch {
        // Notificação não deve bloquear o cadastro da plataforma
      }
    }

    const created = db.get<PlatformEntity>('SELECT * FROM platforms WHERE id = ?', [id])!;
    res.status(201).json({ platform: toPlatformDto(created, getUserFavoriteSet(user.id)) });
  });

  router.patch('/:id', requireAuth, (req, res) => {
    const user = req.auth!.user;
    const existing = db.get<PlatformEntity>('SELECT * FROM platforms WHERE id = ?', [req.params.id]);
    if (!existing || !canAccessPlatform(existing, user.id, user.role)) {
      res.status(404).json({ error: 'Plataforma não encontrada.' });
      return;
    }

    if (!canModifyPlatform(existing, user.id, user.role)) {
      res.status(403).json({ error: 'Você não tem permissão para editar esta plataforma global.' });
      return;
    }

    const currentVersion = existing.version ?? 1;
    const hasExpectedVersion =
      typeof req.body?.expectedVersion === 'number' && Number.isFinite(req.body.expectedVersion);
    const forceOverwrite = req.body?.forceOverwrite === true;

    if (
      hasExpectedVersion &&
      !forceOverwrite &&
      Math.floor(req.body.expectedVersion) !== currentVersion
    ) {
      res.status(409).json({
        error: 'Esta plataforma foi alterada por outro usuário antes do envio.',
        code: 'CONFLICT',
        policy: 'ADMIN_WINS_GLOBAL_OPTIMISTIC_LOCK',
        current: toPlatformDto(existing, getUserFavoriteSet(user.id)),
      });
      return;
    }

    const name =
      req.body?.name !== undefined ? sanitizeText(req.body.name, 80) : existing.name;
    if (name.length < 2) {
      res.status(400).json({ error: 'Nome inválido.' });
      return;
    }

    let nextUrl = existing.url;
    let nextDomain = existing.domain;
    if (req.body?.url !== undefined) {
      try {
        const parsed = validateExternalUrlSyntax(String(req.body.url));
        nextUrl = parsed.toString();
        nextDomain = parsed.hostname.replace(/^www\./i, '').toLowerCase();
      } catch (error) {
        if (error instanceof SsrfProtectionError) {
          res.status(400).json({ error: error.message, code: error.code });
          return;
        }
        res.status(400).json({ error: 'URL inválida.' });
        return;
      }
    }

    let nextIcon = existing.icon;
    if (req.body?.icon !== undefined) {
      const candidate = typeof req.body.icon === 'string' ? req.body.icon.trim().slice(0, 512) : null;
      if (candidate && !isValidSafeIconUrl(candidate)) {
        res.status(400).json({ error: 'URL de ícone inválida.' });
        return;
      }
      nextIcon = candidate || null;
    }

    let nextCategoryId = existing.category_id;
    if (req.body?.categoryId !== undefined) {
      const candidateCat =
        typeof req.body.categoryId === 'string' && req.body.categoryId.trim()
          ? req.body.categoryId.trim()
          : null;
      if (candidateCat) {
        const cat = db.get<{ id: string }>(
          'SELECT id FROM categories WHERE id = ? AND (is_global = 1 OR owner_user_id = ?)',
          [candidateCat, user.id]
        );
        if (!cat) {
          res.status(400).json({ error: 'Categoria informada não existe ou não está acessível.' });
          return;
        }
      }
      nextCategoryId = candidateCat;
    }

    const description =
      req.body?.description !== undefined
        ? sanitizeText(req.body.description, 320)
        : existing.description;
    const rawColor =
      req.body?.color !== undefined ? sanitizeText(req.body.color, 12) : existing.color;
    const color = isValidHexColor(rawColor) ? rawColor : existing.color;
    const openMode: OpenMode =
      req.body?.openMode === 'EXTERNAL_BROWSER'
        ? 'EXTERNAL_BROWSER'
        : req.body?.openMode === 'INTERNAL_WEBVIEW'
          ? 'INTERNAL_WEBVIEW'
          : existing.open_mode;
    const status: RecordStatus =
      req.body?.status === 'INACTIVE'
        ? 'INACTIVE'
        : req.body?.status === 'ACTIVE'
          ? 'ACTIVE'
          : existing.status;
    const sortOrder =
      typeof req.body?.sortOrder === 'number' && Number.isFinite(req.body.sortOrder)
        ? Math.max(0, Math.floor(req.body.sortOrder))
        : existing.sort_order;
    const now = new Date().toISOString();
    const nextVersion = currentVersion + 1;

    const hasMetadataOrStatusChange =
      name !== existing.name ||
      nextUrl !== existing.url ||
      nextIcon !== existing.icon ||
      nextCategoryId !== existing.category_id ||
      description !== existing.description ||
      openMode !== existing.open_mode ||
      status !== existing.status;

    db.transaction(() => {
      const syncRev = bumpSyncVersion(db);
      db.run(
        `UPDATE platforms
         SET name = ?, url = ?, domain = ?, icon = ?, color = ?, category_id = ?, description = ?, open_mode = ?, sort_order = ?, version = ?, sync_rev = ?, status = ?, is_demo = 0, updated_at = ?
         WHERE id = ?`,
        [
          name,
          nextUrl,
          nextDomain,
          nextIcon,
          color,
          nextCategoryId,
          description,
          openMode,
          sortOrder,
          nextVersion,
          syncRev,
          status,
          now,
          existing.id,
        ]
      );

      if (user.role === 'ADMIN') {
        recordAuditLog(db, {
          actorUserId: user.id,
          action: 'PLATFORM_UPDATED',
          entityType: 'platform',
          entityId: existing.id,
          details: {
            name,
            status,
            categoryId: nextCategoryId,
            isGlobal: existing.is_global === 1,
            version: nextVersion,
            forceOverwrite,
          },
          ipAddress: req.ip ?? null,
        });
      }
    });

    if (existing.is_global === 1 && status === 'ACTIVE' && hasMetadataOrStatusChange) {
      try {
        const wasReactivated = existing.status === 'INACTIVE';
        dispatchNotification(db, config, {
          title: wasReactivated
            ? `Plataforma reativada: ${name}`
            : `Plataforma atualizada: ${name}`,
          message: wasReactivated
            ? `${name} (${nextDomain}) voltou a ficar disponível no catálogo.`
            : `${name} (${nextDomain}) recebeu atualizações no catálogo.`,
          type: 'UPDATE',
          audience: 'ALL',
          targetPlatformId: existing.id,
          createdBy: user.id,
        });
      } catch {
        // Notificação não deve bloquear atualização
      }
    }

    const updated = db.get<PlatformEntity>('SELECT * FROM platforms WHERE id = ?', [existing.id])!;
    res.json({ platform: toPlatformDto(updated, getUserFavoriteSet(user.id)) });
  });

  router.post('/reorder', requireAuth, (req, res) => {
    const user = req.auth!.user;
    const orderedIds = Array.isArray(req.body?.orderedIds)
      ? req.body.orderedIds.filter((id: unknown): id is string => typeof id === 'string')
      : [];

    if (orderedIds.length === 0) {
      res.status(400).json({ error: 'Informe orderedIds para reordenar.' });
      return;
    }

    const now = new Date().toISOString();
    db.transaction(() => {
      const syncRev = bumpSyncVersion(db);
      orderedIds.forEach((platformId: string, index: number) => {
        if (user.role === 'ADMIN') {
          db.run(
            'UPDATE platforms SET sort_order = ?, version = version + 1, sync_rev = ?, updated_at = ? WHERE id = ?',
            [index + 1, syncRev, now, platformId]
          );
        } else {
          db.run(
            'UPDATE platforms SET sort_order = ?, version = version + 1, sync_rev = ?, updated_at = ? WHERE id = ? AND owner_user_id = ? AND is_global = 0',
            [index + 1, syncRev, now, platformId, user.id]
          );
        }
      });
      if (user.role === 'ADMIN') {
        recordAuditLog(db, {
          actorUserId: user.id,
          action: 'PLATFORMS_REORDERED',
          entityType: 'platform',
          details: { orderedIds },
          ipAddress: req.ip ?? null,
        });
      }
    });

    res.json({ success: true });
  });

  router.delete('/:id', requireAuth, (req, res) => {
    const user = req.auth!.user;
    const existing = db.get<PlatformEntity>('SELECT * FROM platforms WHERE id = ?', [req.params.id]);
    if (!existing || !canAccessPlatform(existing, user.id, user.role)) {
      res.status(404).json({ error: 'Plataforma não encontrada.' });
      return;
    }

    if (!canModifyPlatform(existing, user.id, user.role)) {
      res.status(403).json({ error: 'Você não tem permissão para excluir esta plataforma global.' });
      return;
    }

    const now = new Date().toISOString();
    db.transaction(() => {
      const syncRev = bumpSyncVersion(db);
      db.run(
        `INSERT INTO sync_tombstones (id, entity_type, entity_id, owner_user_id, is_global, sync_rev, deleted_at)
         VALUES (?, 'platform', ?, ?, ?, ?, ?)`,
        [crypto.randomUUID(), existing.id, existing.owner_user_id, existing.is_global, syncRev, now]
      );
      db.run('DELETE FROM platforms WHERE id = ?', [existing.id]);
      if (user.role === 'ADMIN') {
        recordAuditLog(db, {
          actorUserId: user.id,
          action: 'PLATFORM_DELETED',
          entityType: 'platform',
          entityId: existing.id,
          details: { name: existing.name, domain: existing.domain, isGlobal: existing.is_global === 1 },
          ipAddress: req.ip ?? null,
        });
      }
    });

    res.json({ success: true });
  });

  return router;
}
