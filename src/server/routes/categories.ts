import crypto from 'node:crypto';
import { Router } from 'express';
import type { AppConfig } from '../config/env.ts';
import type { DbAdapter } from '../db/adapter.ts';
import { bumpSyncVersion } from '../db/migrations.ts';
import { createAuthMiddleware } from '../middleware/auth.ts';
import { recordAuditLog } from '../services/auditService.ts';
import type { CategoryEntity } from '../types/domain.ts';
import { isValidHexColor, sanitizeText, slugify } from '../validation/validators.ts';

function toCategoryDto(row: CategoryEntity & { platform_count?: number }) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    icon: row.icon,
    color: row.color,
    description: row.description,
    sortOrder: row.sort_order,
    version: row.version ?? 1,
    syncRev: row.sync_rev ?? 1,
    ownerUserId: row.owner_user_id,
    isGlobal: row.is_global === 1,
    isDemo: row.is_demo === 1,
    platformCount: row.platform_count ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createCategoriesRouter(db: DbAdapter, config: AppConfig) {
  const router = Router();
  const { requireAuth } = createAuthMiddleware(db, config);

  router.get('/', requireAuth, (req, res) => {
    const user = req.auth!.user;
    const scope = typeof req.query.scope === 'string' ? req.query.scope.trim() : '';

    const where =
      user.role === 'ADMIN' && scope === 'admin'
        ? 'c.is_global = 1'
        : 'c.is_global = 1 OR c.owner_user_id = ?';
    const params = user.role === 'ADMIN' && scope === 'admin' ? [] : [user.id];

    const rows = db.all<CategoryEntity & { platform_count: number }>(
      `SELECT c.*,
              (SELECT COUNT(*) FROM platforms p WHERE p.category_id = c.id) AS platform_count
       FROM categories c
       WHERE ${where}
       ORDER BY c.sort_order ASC, c.name ASC`,
      params
    );
    res.json({ categories: rows.map(toCategoryDto) });
  });

  router.post('/', requireAuth, (req, res) => {
    const user = req.auth!.user;
    const requestedGlobal = req.body?.isGlobal === true;

    // Usuários comuns só podem criar categorias pessoais; apenas ADMIN pode criar globais
    if (requestedGlobal && user.role !== 'ADMIN') {
      res.status(403).json({ error: 'Apenas administradores podem criar categorias globais.' });
      return;
    }

    // Por padrão, se ADMIN não especificar isGlobal: false, cria global; se USER, cria pessoal
    const isGlobal = user.role === 'ADMIN' && req.body?.isGlobal !== false ? 1 : 0;
    const ownerUserId = isGlobal === 1 ? null : user.id;

    const name = sanitizeText(req.body?.name, 60);
    const description = sanitizeText(req.body?.description, 240);
    const icon = sanitizeText(req.body?.icon, 40) || 'folder';
    const rawColor = sanitizeText(req.body?.color, 12) || '#E4E4E7';
    const color = isValidHexColor(rawColor) ? rawColor : '#E4E4E7';

    if (name.length < 2) {
      res.status(400).json({ error: 'Informe um nome de categoria com pelo menos 2 caracteres.' });
      return;
    }

    const baseSlug = slugify(name) || `categoria-${Date.now()}`;
    const scopedBase = isGlobal === 1 ? baseSlug : `u-${user.id.slice(0, 8)}-${baseSlug}`;
    let slug = scopedBase;
    let suffix = 1;
    while (db.get<{ id: string }>('SELECT id FROM categories WHERE slug = ?', [slug])) {
      slug = `${scopedBase}-${suffix++}`;
    }

    const maxOrderRow = db.get<{ maxOrder: number | null }>(
      'SELECT MAX(sort_order) AS maxOrder FROM categories WHERE is_global = 1 OR owner_user_id = ?',
      [user.id]
    );
    const sortOrder =
      typeof req.body?.sortOrder === 'number' && Number.isFinite(req.body.sortOrder)
        ? Math.max(0, Math.floor(req.body.sortOrder))
        : (maxOrderRow?.maxOrder ?? 0) + 1;

    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    db.transaction(() => {
      const syncRev = bumpSyncVersion(db);
      db.run(
        `INSERT INTO categories (id, name, slug, icon, color, description, sort_order, version, sync_rev, owner_user_id, is_global, is_demo, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 0, ?, ?, ?)`,
        [id, name, slug, icon, color, description, sortOrder, syncRev, ownerUserId, isGlobal, user.id, now, now]
      );
      if (isGlobal === 1) {
        recordAuditLog(db, {
          actorUserId: user.id,
          action: 'CATEGORY_CREATED',
          entityType: 'category',
          entityId: id,
          details: { name, slug, isGlobal: true },
          ipAddress: req.ip ?? null,
        });
      }
    });

    const created = db.get<CategoryEntity>('SELECT * FROM categories WHERE id = ?', [id])!;
    res.status(201).json({ category: toCategoryDto(created) });
  });

  router.patch('/:id', requireAuth, (req, res) => {
    const user = req.auth!.user;
    const existing = db.get<CategoryEntity>('SELECT * FROM categories WHERE id = ?', [req.params.id]);
    if (!existing) {
      res.status(404).json({ error: 'Categoria não encontrada.' });
      return;
    }

    const canModify =
      user.role === 'ADMIN' || (existing.is_global === 0 && existing.owner_user_id === user.id);
    if (!canModify) {
      res.status(403).json({ error: 'Você não tem permissão para editar esta categoria.' });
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
      const countRow = db.get<{ total: number }>(
        'SELECT COUNT(*) AS total FROM platforms WHERE category_id = ?',
        [existing.id]
      );
      res.status(409).json({
        error: 'Esta categoria foi alterada por outro usuário antes do envio.',
        code: 'CONFLICT',
        policy: 'ADMIN_WINS_GLOBAL_OPTIMISTIC_LOCK',
        current: toCategoryDto({ ...existing, platform_count: countRow?.total ?? 0 }),
      });
      return;
    }

    const name =
      req.body?.name !== undefined ? sanitizeText(req.body.name, 60) : existing.name;
    if (name.length < 2) {
      res.status(400).json({ error: 'O nome da categoria deve ter pelo menos 2 caracteres.' });
      return;
    }

    const description =
      req.body?.description !== undefined
        ? sanitizeText(req.body.description, 240)
        : existing.description;
    const icon =
      req.body?.icon !== undefined ? sanitizeText(req.body.icon, 40) || 'folder' : existing.icon;
    const rawColor =
      req.body?.color !== undefined ? sanitizeText(req.body.color, 12) : existing.color;
    const color = isValidHexColor(rawColor) ? rawColor : existing.color;
    const sortOrder =
      typeof req.body?.sortOrder === 'number' && Number.isFinite(req.body.sortOrder)
        ? Math.max(0, Math.floor(req.body.sortOrder))
        : existing.sort_order;
    const now = new Date().toISOString();
    const nextVersion = currentVersion + 1;

    db.transaction(() => {
      const syncRev = bumpSyncVersion(db);
      db.run(
        `UPDATE categories
         SET name = ?, icon = ?, color = ?, description = ?, sort_order = ?, version = ?, sync_rev = ?, is_demo = 0, updated_at = ?
         WHERE id = ?`,
        [name, icon, color, description, sortOrder, nextVersion, syncRev, now, existing.id]
      );
      if (existing.is_global === 1) {
        recordAuditLog(db, {
          actorUserId: user.id,
          action: 'CATEGORY_UPDATED',
          entityType: 'category',
          entityId: existing.id,
          details: { name, sortOrder, version: nextVersion, forceOverwrite },
          ipAddress: req.ip ?? null,
        });
      }
    });

    const updated = db.get<CategoryEntity & { platform_count: number }>(
      `SELECT c.*, (SELECT COUNT(*) FROM platforms p WHERE p.category_id = c.id) AS platform_count
       FROM categories c WHERE c.id = ?`,
      [existing.id]
    )!;
    res.json({ category: toCategoryDto(updated) });
  });

  router.post('/reorder', requireAuth, (req, res) => {
    const user = req.auth!.user;
    const orderedIds = Array.isArray(req.body?.orderedIds)
      ? req.body.orderedIds.filter((id: unknown): id is string => typeof id === 'string')
      : [];
    if (orderedIds.length === 0) {
      res.status(400).json({ error: 'Informe a lista orderedIds para reordenar.' });
      return;
    }

    const now = new Date().toISOString();
    db.transaction(() => {
      const syncRev = bumpSyncVersion(db);
      orderedIds.forEach((catId: string, index: number) => {
        if (user.role === 'ADMIN') {
          db.run(
            'UPDATE categories SET sort_order = ?, version = version + 1, sync_rev = ?, updated_at = ? WHERE id = ?',
            [index + 1, syncRev, now, catId]
          );
        } else {
          db.run(
            'UPDATE categories SET sort_order = ?, version = version + 1, sync_rev = ?, updated_at = ? WHERE id = ? AND owner_user_id = ? AND is_global = 0',
            [index + 1, syncRev, now, catId, user.id]
          );
        }
      });
      if (user.role === 'ADMIN') {
        recordAuditLog(db, {
          actorUserId: user.id,
          action: 'CATEGORIES_REORDERED',
          entityType: 'category',
          details: { orderedIds },
          ipAddress: req.ip ?? null,
        });
      }
    });

    const rows = db.all<CategoryEntity>(
      `SELECT * FROM categories
       WHERE is_global = 1 OR owner_user_id = ?
       ORDER BY sort_order ASC, name ASC`,
      [user.id]
    );
    res.json({ categories: rows.map(toCategoryDto) });
  });

  router.delete('/:id', requireAuth, (req, res) => {
    const user = req.auth!.user;
    const existing = db.get<CategoryEntity>('SELECT * FROM categories WHERE id = ?', [req.params.id]);
    if (!existing) {
      res.status(404).json({ error: 'Categoria não encontrada.' });
      return;
    }

    const canDelete =
      user.role === 'ADMIN' || (existing.is_global === 0 && existing.owner_user_id === user.id);
    if (!canDelete) {
      res.status(403).json({ error: 'Você não tem permissão para excluir esta categoria.' });
      return;
    }

    const affectedRow = db.get<{ total: number }>(
      'SELECT COUNT(*) AS total FROM platforms WHERE category_id = ?',
      [existing.id]
    );
    const affectedPlatformsCount = affectedRow?.total ?? 0;
    const now = new Date().toISOString();

    db.transaction(() => {
      const syncRev = bumpSyncVersion(db);
      if (affectedPlatformsCount > 0) {
        db.run(
          'UPDATE platforms SET category_id = NULL, version = version + 1, sync_rev = ?, updated_at = ? WHERE category_id = ?',
          [syncRev, now, existing.id]
        );
      }
      db.run(
        `INSERT INTO sync_tombstones (id, entity_type, entity_id, owner_user_id, is_global, sync_rev, deleted_at)
         VALUES (?, 'category', ?, ?, ?, ?, ?)`,
        [crypto.randomUUID(), existing.id, existing.owner_user_id, existing.is_global, syncRev, now]
      );
      db.run('DELETE FROM categories WHERE id = ?', [existing.id]);
      if (existing.is_global === 1) {
        recordAuditLog(db, {
          actorUserId: user.id,
          action: 'CATEGORY_DELETED',
          entityType: 'category',
          entityId: existing.id,
          details: { name: existing.name, affectedPlatformsCount },
          ipAddress: req.ip ?? null,
        });
      }
    });

    res.json({ success: true, affectedPlatformsCount });
  });

  return router;
}
