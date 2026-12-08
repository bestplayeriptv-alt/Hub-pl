import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  enqueueOfflineMutation,
  mergeSyncChanges,
  processOfflineQueue,
  resolveHeadConflictInQueue,
  type OfflineMutation,
} from '../mobile/src/utils/offlineQueue.ts';
import type { SyncChangesResponse, SyncSnapshot } from '../mobile/src/types/hub.ts';
import { createApp } from '../src/server/app.ts';
import { SqliteAdapter } from '../src/server/db/adapter.ts';

async function startIntegrationServer() {
  const db = new SqliteAdapter(':memory:');
  const tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-sync-test-'));

  const { app } = createApp({
    db,
    seedDemo: false,
    config: {
      nodeEnv: 'test',
      uploadDir: tempUploadDir,
      rateLimitMax: 500,
      authRateLimitMax: 100,
      expoPushEnabled: false,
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
  ): Promise<{ status: number; data: T }> {
    const headers: Record<string, string> = {};
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;

    const res = await fetch(`${baseUrl}${urlPath}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as T;
    return { status: res.status, data };
  }

  async function close() {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
    db.close();
    fs.rmSync(tempUploadDir, { recursive: true, force: true });
  }

  return { req, close };
}

test('backend sync incremental: changes, tombstones, desativação global e isolamento entre usuários', async () => {
  const ctx = await startIntegrationServer();
  try {
    const admin = await ctx.req<{ token: string; user: { id: string } }>('/api/auth/setup-admin', {
      method: 'POST',
      body: { name: 'Admin Sync', email: 'admin@sync.local', password: 'AdminPassword123!' },
    });
    const userA = await ctx.req<{ token: string; user: { id: string } }>('/api/auth/register', {
      method: 'POST',
      body: { name: 'User A', email: 'a@sync.local', password: 'UserPassword123!' },
    });
    const userB = await ctx.req<{ token: string; user: { id: string } }>('/api/auth/register', {
      method: 'POST',
      body: { name: 'User B', email: 'b@sync.local', password: 'UserPassword123!' },
    });

    const snap0 = await ctx.req<{ syncVersion: number }>('/api/sync/snapshot', {
      token: userB.data.token,
    });
    assert.equal(snap0.status, 200);
    const v0 = snap0.data.syncVersion;

    // Sem mudanças desde v0
    const noChanges = await ctx.req<{ hasChanges: boolean }>(
      `/api/sync/changes?since=${v0}`,
      { token: userB.data.token }
    );
    assert.equal(noChanges.status, 200);
    assert.equal(noChanges.data.hasChanges, false);

    // Admin cria categoria global + plataforma global
    const catGlobal = await ctx.req<{ category: { id: string; version: number } }>(
      '/api/categories',
      {
        method: 'POST',
        token: admin.data.token,
        body: { name: 'Operações', isGlobal: true },
      }
    );
    assert.equal(catGlobal.status, 201);

    const platGlobal = await ctx.req<{ platform: { id: string; version: number } }>(
      '/api/platforms',
      {
        method: 'POST',
        token: admin.data.token,
        body: {
          name: 'ERP Global',
          url: 'https://erp.example.com',
          categoryId: catGlobal.data.category.id,
          isGlobal: true,
        },
      }
    );
    assert.equal(platGlobal.status, 201);

    // User A cria e exclui plataforma pessoal (não deve vazar para User B)
    const platUserA = await ctx.req<{ platform: { id: string } }>('/api/platforms', {
      method: 'POST',
      token: userA.data.token,
      body: { name: 'Privado A', url: 'https://privado-a.example.com' },
    });
    assert.equal(platUserA.status, 201);
    const delUserA = await ctx.req(`/api/platforms/${platUserA.data.platform.id}`, {
      method: 'DELETE',
      token: userA.data.token,
    });
    assert.equal(delUserA.status, 200);

    // User B consulta changes desde v0: vê apenas a categoria e plataforma globais
    const changesB1 = await ctx.req<{
      syncVersion: number;
      hasChanges: boolean;
      categories: { upserted: Array<{ id: string }>; deletedIds: string[] };
      platforms: { upserted: Array<{ id: string }>; deletedIds: string[] };
    }>(`/api/sync/changes?since=${v0}`, { token: userB.data.token });

    assert.equal(changesB1.status, 200);
    assert.equal(changesB1.data.hasChanges, true);
    assert.deepEqual(
      changesB1.data.categories.upserted.map((c) => c.id),
      [catGlobal.data.category.id]
    );
    assert.deepEqual(
      changesB1.data.platforms.upserted.map((p) => p.id),
      [platGlobal.data.platform.id]
    );
    assert.equal(changesB1.data.platforms.deletedIds.includes(platUserA.data.platform.id), false);

    // Admin desativa plataforma global -> User B recebe em deletedIds; Admin scope=admin recebe em upserted
    const v1 = changesB1.data.syncVersion;
    const deactivate = await ctx.req(`/api/platforms/${platGlobal.data.platform.id}`, {
      method: 'PATCH',
      token: admin.data.token,
      body: { status: 'INACTIVE' },
    });
    assert.equal(deactivate.status, 200);

    const changesB2 = await ctx.req<{
      syncVersion: number;
      platforms: { upserted: Array<{ id: string }>; deletedIds: string[] };
    }>(`/api/sync/changes?since=${v1}`, { token: userB.data.token });
    assert.ok(changesB2.data.platforms.deletedIds.includes(platGlobal.data.platform.id));

    const changesAdmin2 = await ctx.req<{
      platforms: { upserted: Array<{ id: string; status: string }>; deletedIds: string[] };
    }>(`/api/sync/changes?since=${v1}&scope=admin`, { token: admin.data.token });
    assert.equal(changesAdmin2.data.platforms.upserted[0]?.status, 'INACTIVE');

    // Admin reativa e depois exclui categoria global -> tombstone de categoria + plataforma atualizada
    const v2 = changesB2.data.syncVersion;
    await ctx.req(`/api/platforms/${platGlobal.data.platform.id}`, {
      method: 'PATCH',
      token: admin.data.token,
      body: { status: 'ACTIVE' },
    });
    const delCat = await ctx.req(`/api/categories/${catGlobal.data.category.id}`, {
      method: 'DELETE',
      token: admin.data.token,
    });
    assert.equal(delCat.status, 200);

    const changesB3 = await ctx.req<{
      categories: { deletedIds: string[] };
      platforms: { upserted: Array<{ id: string; categoryId: string | null }> };
    }>(`/api/sync/changes?since=${v2}`, { token: userB.data.token });
    assert.ok(changesB3.data.categories.deletedIds.includes(catGlobal.data.category.id));
    const refreshedPlat = changesB3.data.platforms.upserted.find(
      (p) => p.id === platGlobal.data.platform.id
    );
    assert.equal(refreshedPlat?.categoryId, null);
  } finally {
    await ctx.close();
  }
});

test('backend conflitos 409 (optimistic locking) e resolução com forceOverwrite em plataformas e categorias', async () => {
  const ctx = await startIntegrationServer();
  try {
    const admin = await ctx.req<{ token: string }>('/api/auth/setup-admin', {
      method: 'POST',
      body: { name: 'Admin Conflict', email: 'conflict@hub.local', password: 'AdminPassword123!' },
    });

    const catRes = await ctx.req<{ category: { id: string; version: number } }>('/api/categories', {
      method: 'POST',
      token: admin.data.token,
      body: { name: 'Categoria Base', isGlobal: true },
    });
    assert.equal(catRes.data.category.version, 1);

    const platRes = await ctx.req<{ platform: { id: string; version: number } }>('/api/platforms', {
      method: 'POST',
      token: admin.data.token,
      body: { name: 'App Base', url: 'https://app.example.com', isGlobal: true },
    });
    assert.equal(platRes.data.platform.version, 1);

    // Primeira atualização avança para versão 2
    const patch1 = await ctx.req<{ platform: { version: number; name: string } }>(
      `/api/platforms/${platRes.data.platform.id}`,
      {
        method: 'PATCH',
        token: admin.data.token,
        body: { name: 'App v2', expectedVersion: 1 },
      }
    );
    assert.equal(patch1.status, 200);
    assert.equal(patch1.data.platform.version, 2);

    // Envio com expectedVersion=1 (obsoleta) deve retornar 409 com registro atual
    const conflictRes = await ctx.req<{
      code: string;
      policy: string;
      current: { name: string; version: number };
    }>(`/api/platforms/${platRes.data.platform.id}`, {
      method: 'PATCH',
      token: admin.data.token,
      body: { name: 'App Conflitante', expectedVersion: 1 },
    });
    assert.equal(conflictRes.status, 409);
    assert.equal(conflictRes.data.code, 'CONFLICT');
    assert.equal(conflictRes.data.policy, 'ADMIN_WINS_GLOBAL_OPTIMISTIC_LOCK');
    assert.equal(conflictRes.data.current.version, 2);
    assert.equal(conflictRes.data.current.name, 'App v2');

    // Sobrescrever explicitamente com forceOverwrite: true deve funcionar e ir para versão 3
    const forceRes = await ctx.req<{ platform: { version: number; name: string } }>(
      `/api/platforms/${platRes.data.platform.id}`,
      {
        method: 'PATCH',
        token: admin.data.token,
        body: { name: 'App Sobrescrito', expectedVersion: 1, forceOverwrite: true },
      }
    );
    assert.equal(forceRes.status, 200);
    assert.equal(forceRes.data.platform.version, 3);
    assert.equal(forceRes.data.platform.name, 'App Sobrescrito');

    // Mesmo fluxo em categoria
    await ctx.req(`/api/categories/${catRes.data.category.id}`, {
      method: 'PATCH',
      token: admin.data.token,
      body: { name: 'Categoria v2', expectedVersion: 1 },
    });
    const catConflict = await ctx.req<{ code: string; current: { version: number } }>(
      `/api/categories/${catRes.data.category.id}`,
      {
        method: 'PATCH',
        token: admin.data.token,
        body: { name: 'Categoria Antiga', expectedVersion: 1 },
      }
    );
    assert.equal(catConflict.status, 409);
    assert.equal(catConflict.data.code, 'CONFLICT');
    assert.equal(catConflict.data.current.version, 2);
  } finally {
    await ctx.close();
  }
});

test('backend preferências, notificações segmentadas, push token e isolamento entre usuários', async () => {
  const ctx = await startIntegrationServer();
  try {
    const admin = await ctx.req<{ token: string; user: { id: string } }>('/api/auth/setup-admin', {
      method: 'POST',
      body: { name: 'Admin Notif', email: 'admin@notif.local', password: 'AdminPassword123!' },
    });
    const user1 = await ctx.req<{ token: string; user: { id: string } }>('/api/auth/register', {
      method: 'POST',
      body: { name: 'User One', email: 'u1@notif.local', password: 'UserPassword123!' },
    });
    const user2 = await ctx.req<{ token: string; user: { id: string } }>('/api/auth/register', {
      method: 'POST',
      body: { name: 'User Two', email: 'u2@notif.local', password: 'UserPassword123!' },
    });

    // User 1 desabilita notifyNewPlatforms e muda defaultOpenMode
    const prefRes = await ctx.req<{
      preferences: { defaultOpenMode: string; notifyNewPlatforms: boolean; syncIntervalSec: number };
    }>('/api/preferences', {
      method: 'PATCH',
      token: user1.data.token,
      body: {
        defaultOpenMode: 'EXTERNAL_BROWSER',
        syncIntervalSec: 180,
        notifyNewPlatforms: false,
      },
    });
    assert.equal(prefRes.status, 200);
    assert.equal(prefRes.data.preferences.defaultOpenMode, 'EXTERNAL_BROWSER');
    assert.equal(prefRes.data.preferences.notifyNewPlatforms, false);
    assert.equal(prefRes.data.preferences.syncIntervalSec, 180);

    // Admin cria plataforma global -> gera notificação automática apenas para quem aceita NEW_PLATFORM (Admin + User 2)
    await ctx.req('/api/platforms', {
      method: 'POST',
      token: admin.data.token,
      body: { name: 'Portal RH', url: 'https://rh.example.com', isGlobal: true },
    });

    const u1NotifsAfterPlat = await ctx.req<{ notifications: Array<{ id: string }>; unreadCount: number }>(
      '/api/notifications',
      { token: user1.data.token }
    );
    assert.equal(u1NotifsAfterPlat.data.notifications.length, 0);

    const u2NotifsAfterPlat = await ctx.req<{
      notifications: Array<{ id: string; type: string; isRead: boolean }>;
      unreadCount: number;
      pushConfigured: boolean;
    }>('/api/notifications', { token: user2.data.token });
    assert.equal(u2NotifsAfterPlat.data.notifications.length, 1);
    assert.equal(u2NotifsAfterPlat.data.notifications[0].type, 'NEW_PLATFORM');
    assert.equal(u2NotifsAfterPlat.data.pushConfigured, false);

    // Admin envia aviso direcionado exclusivamente para User 1
    const targetedDispatch = await ctx.req<{ inAppSentCount: number; pushAttemptedCount: number }>(
      '/api/admin/notifications',
      {
        method: 'POST',
        token: admin.data.token,
        body: {
          title: 'Aviso exclusivo',
          message: 'Mensagem destinada apenas ao Usuário 1.',
          type: 'ADMIN_NOTICE',
          audience: 'USERS',
          targetUserIds: [user1.data.user.id],
        },
      }
    );
    assert.equal(targetedDispatch.status, 201);
    assert.equal(targetedDispatch.data.inAppSentCount, 1);

    const u1Notifs = await ctx.req<{ notifications: Array<{ id: string; title: string }> }>(
      '/api/notifications',
      { token: user1.data.token }
    );
    assert.equal(u1Notifs.data.notifications.length, 1);
    assert.equal(u1Notifs.data.notifications[0].title, 'Aviso exclusivo');

    // User 2 NÃO pode ler nem marcar como lida a notificação do User 1
    const forbiddenMarkRead = await ctx.req(
      `/api/notifications/${u1Notifs.data.notifications[0].id}/read`,
      { method: 'PATCH', token: user2.data.token }
    );
    assert.equal(forbiddenMarkRead.status, 404);

    // Admin envia aviso por perfil (ROLE = ADMIN)
    const roleDispatch = await ctx.req<{ inAppSentCount: number }>('/api/admin/notifications', {
      method: 'POST',
      token: admin.data.token,
      body: {
        title: 'Manutenção interna',
        message: 'Somente administradores.',
        type: 'ADMIN_NOTICE',
        audience: 'ROLE',
        targetRole: 'ADMIN',
      },
    });
    assert.equal(roleDispatch.status, 201);
    assert.equal(roleDispatch.data.inAppSentCount, 1);

    // Registro e remoção de Expo Push Token
    const regPush = await ctx.req<{ registered: boolean; pushConfigured: boolean }>(
      '/api/notifications/push-token',
      {
        method: 'POST',
        token: user2.data.token,
        body: { token: 'ExponentPushToken[demo-token-123456]', platform: 'android' },
      }
    );
    assert.equal(regPush.status, 201);
    assert.equal(regPush.data.registered, true);
    assert.equal(regPush.data.pushConfigured, false);

    const delPush = await ctx.req('/api/notifications/push-token', {
      method: 'DELETE',
      token: user2.data.token,
      body: { token: 'ExponentPushToken[demo-token-123456]' },
    });
    assert.equal(delPush.status, 200);
  } finally {
    await ctx.close();
  }
});

test('mobile offlineQueue: enfileiramento, coalescência, replay FIFO, conflito 409 e merge incremental', async () => {
  // 1. Coalescência de mutações offline preservando expectedVersion original
  let queue: OfflineMutation[] = [];
  queue = enqueueOfflineMutation(queue, {
    id: 'm1',
    type: 'UPDATE_PLATFORM',
    entityId: 'p1',
    payload: { name: 'Nome Offline 1', expectedVersion: 2 },
  });
  queue = enqueueOfflineMutation(queue, {
    id: 'm2',
    type: 'UPDATE_PLATFORM',
    entityId: 'p1',
    payload: { name: 'Nome Offline 2' },
  });
  queue = enqueueOfflineMutation(queue, {
    id: 'm3',
    type: 'ADD_FAVORITE',
    entityId: 'p2',
    payload: {},
  });

  assert.equal(queue.length, 2);
  assert.equal(queue[0].payload.name, 'Nome Offline 2');
  assert.equal(queue[0].payload.expectedVersion, 2);

  // 2. Replay para quando ocorre erro de rede na segunda mutação
  const netResult = await processOfflineQueue(queue, async (m) => {
    if (m.id === 'm3') return { networkError: true };
    return {};
  });
  assert.equal(netResult.networkFailed, true);
  assert.equal(netResult.syncedCount, 1);
  assert.equal(netResult.remainingQueue.length, 1);
  assert.equal(netResult.remainingQueue[0].attempts, 1);

  // 3. Conflito 409 pausa fila e resolve com overwrite ou reload
  const conflictRes = await processOfflineQueue(queue, async (m) => {
    if (m.id === 'm1') {
      return {
        conflict: {
          message: 'Versão desatualizada',
        },
      };
    }
    return {};
  });
  assert.ok(conflictRes.conflict);
  assert.equal(conflictRes.remainingQueue.length, 2);

  const overwrittenQueue = resolveHeadConflictInQueue(
    conflictRes.remainingQueue,
    conflictRes.conflict.mutation.id,
    'overwrite'
  );
  assert.equal(overwrittenQueue[0].payload.forceOverwrite, true);

  const reloadedQueue = resolveHeadConflictInQueue(
    conflictRes.remainingQueue,
    conflictRes.conflict.mutation.id,
    'reload'
  );
  assert.equal(reloadedQueue.length, 1);
  assert.equal(reloadedQueue[0].id, 'm3');

  // 4. Erro 4xx permanente é descartado sem travar a fila
  const permQueue = enqueueOfflineMutation([], {
    id: 'bad',
    type: 'DELETE_PLATFORM',
    entityId: 'missing',
    payload: {},
  });
  const permQueueWithValid = enqueueOfflineMutation(permQueue, {
    id: 'good',
    type: 'UPDATE_PREFERENCES',
    payload: { syncIntervalSec: 120 },
  });
  const permResult = await processOfflineQueue(permQueueWithValid, async (m) => {
    if (m.id === 'bad') return { permanentError: 'Não encontrado' };
    return {};
  });
  assert.equal(permResult.droppedMutations.length, 1);
  assert.equal(permResult.syncedCount, 1);
  assert.equal(permResult.remainingQueue.length, 0);

  // 5. Merge incremental de snapshot com upserts e tombstones
  const baseSnapshot: SyncSnapshot = {
    syncVersion: 1,
    upToDate: true,
    conflictPolicy: 'ADMIN_WINS_GLOBAL_OPTIMISTIC_LOCK',
    serverTimestamp: '2026-01-01T00:00:00.000Z',
    lastCatalogChangeAt: '2026-01-01T00:00:00.000Z',
    categories: [
      {
        id: 'c1',
        name: 'Antiga',
        slug: 'antiga',
        icon: 'folder',
        color: '#fff',
        description: '',
        sortOrder: 1,
        version: 1,
        isGlobal: true,
        isDemo: false,
      },
    ],
    platforms: [
      {
        id: 'p1',
        name: 'App 1',
        url: 'https://one.example.com',
        domain: 'one.example.com',
        icon: null,
        color: '#000',
        categoryId: 'c1',
        description: '',
        openMode: 'INTERNAL_WEBVIEW',
        sortOrder: 1,
        version: 1,
        status: 'ACTIVE',
        ownerUserId: null,
        isGlobal: true,
        isDemo: false,
        isFavorite: false,
      },
    ],
    favorites: [],
    preferences: null,
    unreadNotificationsCount: 0,
  };

  const changes: SyncChangesResponse = {
    syncVersion: 4,
    sinceVersion: 1,
    hasChanges: true,
    conflictPolicy: 'ADMIN_WINS_GLOBAL_OPTIMISTIC_LOCK',
    serverTimestamp: '2026-01-01T00:05:00.000Z',
    lastCatalogChangeAt: '2026-01-01T00:05:00.000Z',
    categories: {
      upserted: [
        {
          id: 'c2',
          name: 'Nova Cat',
          slug: 'nova-cat',
          icon: 'folder',
          color: '#fff',
          description: '',
          sortOrder: 2,
          version: 1,
          isGlobal: true,
          isDemo: false,
        },
      ],
      deletedIds: ['c1'],
    },
    platforms: {
      upserted: [
        {
          id: 'p2',
          name: 'App 2',
          url: 'https://two.example.com',
          domain: 'two.example.com',
          icon: null,
          color: '#111',
          categoryId: 'c2',
          description: '',
          openMode: 'INTERNAL_WEBVIEW',
          sortOrder: 1,
          version: 1,
          status: 'ACTIVE',
          ownerUserId: null,
          isGlobal: true,
          isDemo: false,
          isFavorite: false,
        },
      ],
      deletedIds: ['p1'],
    },
    favorites: {
      items: [{ platformId: 'p2', sortOrder: 1 }],
    },
    preferences: {
      theme: 'dark',
      compactGrid: false,
      autoSync: true,
      syncIntervalSec: 120,
      defaultOpenMode: 'EXTERNAL_BROWSER',
      notificationsEnabled: true,
      notifyNewPlatforms: true,
      notifyUpdates: true,
      notifyAdminAlerts: true,
    },
    unreadNotificationsCount: 3,
  };

  const merged = mergeSyncChanges(baseSnapshot, changes);
  assert.equal(merged.syncVersion, 4);
  assert.deepEqual(
    merged.categories.map((c) => c.id),
    ['c2']
  );
  assert.deepEqual(
    merged.platforms.map((p) => p.id),
    ['p2']
  );
  assert.equal(merged.platforms[0].isFavorite, true);
  assert.equal(merged.unreadNotificationsCount, 3);
  assert.equal(merged.preferences?.defaultOpenMode, 'EXTERNAL_BROWSER');
});
