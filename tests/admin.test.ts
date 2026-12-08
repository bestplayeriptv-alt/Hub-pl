import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createApp } from '../src/server/app.ts';
import { SqliteAdapter } from '../src/server/db/adapter.ts';

async function startAdminTestServer() {
  const db = new SqliteAdapter(':memory:');
  const tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-uploads-test-'));

  const { app } = createApp({
    db,
    seedDemo: true,
    config: {
      nodeEnv: 'test',
      uploadDir: tempUploadDir,
      rateLimitMax: 500,
      authRateLimitMax: 100,
    },
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Porta inválida');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function req<T = Record<string, unknown>>(
    urlPath: string,
    opts: { method?: string; token?: string; body?: unknown } = {}
  ): Promise<{ status: number; data: T; headers: Headers }> {
    const headers: Record<string, string> = {};
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;

    const res = await fetch(`${baseUrl}${urlPath}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as T;
    return { status: res.status, data, headers: res.headers };
  }

  async function close() {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
    db.close();
    fs.rmSync(tempUploadDir, { recursive: true, force: true });
  }

  return { baseUrl, req, close };
}

test('admin backend: permissões, último admin, sessões, upload de ícone, reordenação, exclusão de categoria e auditoria filtrada', async () => {
  const ctx = await startAdminTestServer();
  try {
    // Bootstrap Admin + 2 usuários comuns
    const adminSetup = await ctx.req<{ token: string; user: { id: string } }>(
      '/api/auth/setup-admin',
      {
        method: 'POST',
        body: {
          name: 'Admin Master',
          email: 'master@hub.local',
          password: 'AdminPassword123!',
        },
      }
    );
    assert.equal(adminSetup.status, 201);
    const adminToken = adminSetup.data.token;
    const adminId = adminSetup.data.user.id;

    const user1 = await ctx.req<{ token: string; user: { id: string } }>('/api/auth/register', {
      method: 'POST',
      body: { name: 'Carla Lima', email: 'carla@hub.local', password: 'UserPassword123!' },
    });
    assert.equal(user1.status, 201);
    const carlaToken = user1.data.token;
    const carlaId = user1.data.user.id;

    // 1. Usuário comum bloqueado em todas as rotas administrativas
    const forbiddenChecks = [
      ctx.req('/api/admin/dashboard', { token: carlaToken }),
      ctx.req('/api/admin/users', { token: carlaToken }),
      ctx.req('/api/admin/audit-logs', { token: carlaToken }),
      ctx.req(`/api/admin/users/${adminId}/sessions`, { token: carlaToken }),
      ctx.req('/api/admin/uploads/icon', {
        method: 'POST',
        token: carlaToken,
        body: { dataBase64: 'iVBORw0KGgo=' },
      }),
    ];
    for (const res of await Promise.all(forbiddenChecks)) {
      assert.equal(res.status, 403);
    }

    // 2. Admin não pode se desativar nem se rebaixar (proteção de último admin / self)
    const selfDeactivate = await ctx.req(`/api/admin/users/${adminId}`, {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'INACTIVE' },
    });
    assert.equal(selfDeactivate.status, 400);

    const selfDemote = await ctx.req(`/api/admin/users/${adminId}`, {
      method: 'PATCH',
      token: adminToken,
      body: { role: 'USER' },
    });
    assert.equal(selfDemote.status, 400);

    // 3. Upload de ícone: rejeita payload inválido/SVG/falso e aceita PNG válido por magic bytes
    const invalidSvg = await ctx.req<{ code: string }>('/api/admin/uploads/icon', {
      method: 'POST',
      token: adminToken,
      body: {
        fileName: 'xss.svg',
        mimeType: 'image/svg+xml',
        dataBase64: Buffer.from('<svg onload="alert(1)"></svg>').toString('base64'),
      },
    });
    assert.equal(invalidSvg.status, 400);
    assert.equal(invalidSvg.data.code, 'INVALID_UPLOAD');

    const oversized = await ctx.req<{ code: string }>('/api/admin/uploads/icon', {
      method: 'POST',
      token: adminToken,
      body: {
        dataBase64: Buffer.alloc(600 * 1024, 1).toString('base64'),
      },
    });
    assert.equal(oversized.status, 400);

    // PNG mínimo válido (magic bytes + chunk IHDR)
    const validPngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44,
      0x52,
    ]);
    const validUpload = await ctx.req<{ iconUrl: string }>('/api/admin/uploads/icon', {
      method: 'POST',
      token: adminToken,
      body: {
        fileName: 'logo.png',
        mimeType: 'image/png',
        dataBase64: `data:image/png;base64,${validPngBytes.toString('base64')}`,
      },
    });
    assert.equal(validUpload.status, 201);
    assert.match(validUpload.data.iconUrl, /^\/api\/uploads\/[a-f0-9-]+\.png$/);

    // Arquivo enviado é servido com Content-Type image/png e path traversal bloqueado
    const servedIcon = await fetch(`${ctx.baseUrl}${validUpload.data.iconUrl}`);
    assert.equal(servedIcon.status, 200);
    assert.equal(servedIcon.headers.get('content-type'), 'image/png');

    const traversal = await fetch(`${ctx.baseUrl}/api/uploads/..%2Fpackage.json`);
    assert.equal(traversal.status, 404);

    // 4. Reordenação de categorias e plataformas incrementa syncVersion
    const dashBefore = await ctx.req<{ metrics: { syncVersion: number } }>('/api/admin/dashboard', {
      token: adminToken,
    });
    const versionBefore = dashBefore.data.metrics.syncVersion;

    const catsRes = await ctx.req<{ categories: Array<{ id: string }> }>(
      '/api/categories?scope=admin',
      { token: adminToken }
    );
    const reversedCatIds = catsRes.data.categories.map((c) => c.id).reverse();
    const reorderCats = await ctx.req('/api/categories/reorder', {
      method: 'POST',
      token: adminToken,
      body: { orderedIds: reversedCatIds },
    });
    assert.equal(reorderCats.status, 200);

    const platsRes = await ctx.req<{ platforms: Array<{ id: string }> }>(
      '/api/platforms?scope=admin',
      { token: adminToken }
    );
    const reversedPlatIds = platsRes.data.platforms.map((p) => p.id).reverse();
    const reorderPlats = await ctx.req('/api/platforms/reorder', {
      method: 'POST',
      token: adminToken,
      body: { orderedIds: reversedPlatIds },
    });
    assert.equal(reorderPlats.status, 200);

    const dashAfter = await ctx.req<{ metrics: { syncVersion: number } }>('/api/admin/dashboard', {
      token: adminToken,
    });
    assert.ok(dashAfter.data.metrics.syncVersion >= versionBefore + 2);

    // 5. Excluir categoria move plataformas para Sem categoria sem apagá-las
    const tempCat = await ctx.req<{ category: { id: string } }>('/api/categories', {
      method: 'POST',
      token: adminToken,
      body: { name: 'Temporária', isGlobal: true },
    });
    const tempCatId = tempCat.data.category.id;

    const linkedPlat = await ctx.req<{ platform: { id: string } }>('/api/platforms', {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Sistema Vinculado',
        url: 'https://sistema.exemplo.com',
        icon: validUpload.data.iconUrl,
        categoryId: tempCatId,
        isGlobal: true,
      },
    });
    assert.equal(linkedPlat.status, 201);

    const delCat = await ctx.req<{ affectedPlatformsCount: number }>(
      `/api/categories/${tempCatId}`,
      { method: 'DELETE', token: adminToken }
    );
    assert.equal(delCat.status, 200);
    assert.equal(delCat.data.affectedPlatformsCount, 1);

    const checkPlats = await ctx.req<{ platforms: Array<{ id: string; categoryId: string | null }> }>(
      '/api/platforms?scope=admin',
      { token: adminToken }
    );
    const orphanPlat = checkPlats.data.platforms.find((p) => p.id === linkedPlat.data.platform.id);
    assert.ok(orphanPlat);
    assert.equal(orphanPlat.categoryId, null);

    // 6. Paginação/busca de usuários, gestão de sessões e revogação
    const usersSearch = await ctx.req<{
      users: Array<{ id: string; activeSessionsCount: number }>;
      pagination: { total: number };
    }>('/api/admin/users?search=carla&page=1&limit=5', { token: adminToken });
    assert.equal(usersSearch.status, 200);
    assert.equal(usersSearch.data.pagination.total, 1);
    assert.equal(usersSearch.data.users[0].activeSessionsCount, 1);

    const carlaSessions = await ctx.req<{ sessions: Array<{ id: string }> }>(
      `/api/admin/users/${carlaId}/sessions`,
      { token: adminToken }
    );
    assert.equal(carlaSessions.status, 200);
    assert.equal(carlaSessions.data.sessions.length, 1);

    const revokeCarla = await ctx.req(
      `/api/admin/users/${carlaId}/sessions/${carlaSessions.data.sessions[0].id}`,
      { method: 'DELETE', token: adminToken }
    );
    assert.equal(revokeCarla.status, 200);

    // Sessão revogada da Carla não funciona mais
    const carlaAfterRevoke = await ctx.req('/api/auth/me', { token: carlaToken });
    assert.equal(carlaAfterRevoke.status, 401);

    // 7. Auditoria filtrada por ação e ator
    const filteredAudit = await ctx.req<{
      logs: Array<{ action: string; actorEmail: string }>;
      availableActions: string[];
    }>(`/api/admin/audit-logs?action=USER_SESSION_REVOKED&actorUserId=${adminId}`, {
      token: adminToken,
    });
    assert.equal(filteredAudit.status, 200);
    assert.equal(filteredAudit.data.logs.length, 1);
    assert.equal(filteredAudit.data.logs[0].action, 'USER_SESSION_REVOKED');
    assert.equal(filteredAudit.data.logs[0].actorEmail, 'master@hub.local');
    assert.ok(filteredAudit.data.availableActions.includes('PLATFORM_ICON_UPLOADED'));
  } finally {
    await ctx.close();
  }
});
