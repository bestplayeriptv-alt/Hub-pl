import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createApp } from '../src/server/app.ts';
import { SqliteAdapter } from '../src/server/db/adapter.ts';

async function startTestServer() {
  const db = new SqliteAdapter(':memory:');
  const publicDns = async () => [{ address: '93.184.216.34', family: 4 }];
  const mockFetch: typeof fetch = async (input) => {
    const target = typeof input === 'string' ? input : input.toString();
    if (target.includes('portal-teste.example.com')) {
      return new Response(
        `<!doctype html>
        <html>
          <head>
            <title>Portal Corporativo Teste | Workspace</title>
            <meta property="og:site_name" content="Portal Teste" />
            <meta name="description" content="Ambiente integrado para equipes." />
            <link rel="icon" href="/assets/icon.png" />
          </head>
          <body><h1>Portal</h1></body>
        </html>`,
        { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }
      );
    }
    return new Response('<html><head><title>Site Externo</title></head></html>', {
      status: 200,
      headers: { 'content-type': 'text/html' },
    });
  };

  const { app } = createApp({
    db,
    seedDemo: true,
    config: {
      nodeEnv: 'test',
      rateLimitMax: 500,
      authRateLimitMax: 100,
    },
    platformDeps: {
      dnsResolver: publicDns,
      fetchImpl: mockFetch,
    },
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Falha ao obter porta de teste');
  }
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function request<T = Record<string, unknown>>(
    path: string,
    options: { method?: string; token?: string; body?: unknown } = {}
  ): Promise<{ status: number; data: T }> {
    const headers: Record<string, string> = {};
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (options.token) {
      headers.Authorization = `Bearer ${options.token}`;
    }

    const res = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as T;
    return { status: res.status, data };
  }

  async function close() {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
    db.close();
  }

  return { request, close };
}

test('fluxo completo da Etapa 1: saúde, bootstrap admin, auth, RBAC, isolamento, favoritos, SSRF e auditoria', async () => {
  const ctx = await startTestServer();
  try {
    // 1. Saúde e seed demonstrativo
    const health = await ctx.request<{ status: string; app: string }>('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.status, 'healthy');
    assert.equal(health.data.app, 'HUB DE PLATAFORMAS');

    // 2. Rotas protegidas exigem autenticação
    const unauthPlatforms = await ctx.request('/api/platforms');
    assert.equal(unauthPlatforms.status, 401);

    // 3. Setup inicial do administrador (atômico e único)
    const setupStatusBefore = await ctx.request<{ needsAdminSetup: boolean }>(
      '/api/auth/setup-status'
    );
    assert.equal(setupStatusBefore.data.needsAdminSetup, true);

    const adminSetup = await ctx.request<{ token: string; user: { role: string; id: string } }>(
      '/api/auth/setup-admin',
      {
        method: 'POST',
        body: {
          name: 'Admin Principal',
          email: 'admin@hub.local',
          password: 'AdminPassword123!',
        },
      }
    );
    assert.equal(adminSetup.status, 201);
    assert.equal(adminSetup.data.user.role, 'ADMIN');
    const adminToken = adminSetup.data.token;

    // Segundo setup-admin deve ser rejeitado com 409
    const secondSetup = await ctx.request('/api/auth/setup-admin', {
      method: 'POST',
      body: {
        name: 'Segundo Admin',
        email: 'admin2@hub.local',
        password: 'AdminPassword123!',
      },
    });
    assert.equal(secondSetup.status, 409);

    // 4. Cadastro de dois usuários comuns (Alice e Bob) para validar isolamento e permissões
    const regAlice = await ctx.request<{ token: string; user: { role: string; id: string } }>(
      '/api/auth/register',
      {
        method: 'POST',
        body: {
          name: 'Alice Silva',
          email: 'alice@hub.local',
          password: 'UserPassword123!',
          role: 'ADMIN', // tentativa de escalação de privilégio deve ser ignorada
        },
      }
    );
    assert.equal(regAlice.status, 201);
    assert.equal(regAlice.data.user.role, 'USER');
    const aliceToken = regAlice.data.token;

    const regBob = await ctx.request<{ token: string; user: { role: string; id: string } }>(
      '/api/auth/register',
      {
        method: 'POST',
        body: {
          name: 'Bob Souza',
          email: 'bob@hub.local',
          password: 'UserPassword123!',
        },
      }
    );
    assert.equal(regBob.status, 201);
    const bobToken = regBob.data.token;

    // 5. Usuário comum NÃO acessa painel administrativo nem cria categorias globais
    const aliceAdminCall = await ctx.request('/api/admin/dashboard', { token: aliceToken });
    assert.equal(aliceAdminCall.status, 403);

    const aliceCatCreate = await ctx.request('/api/categories', {
      method: 'POST',
      token: aliceToken,
      body: { name: 'Categoria Invasora', isGlobal: true },
    });
    assert.equal(aliceCatCreate.status, 403);

    // 6. Admin cria categoria global e inspeciona logs de auditoria
    const catCreate = await ctx.request<{ category: { id: string; name: string } }>(
      '/api/categories',
      {
        method: 'POST',
        token: adminToken,
        body: { name: 'Infraestrutura', description: 'Servidores e painéis internos' },
      }
    );
    assert.equal(catCreate.status, 201);
    const infraCatId = catCreate.data.category.id;

    // 7. Detecção automática de URL pública + bloqueio SSRF
    const ssrfAttempt = await ctx.request<{ code: string }>('/api/platforms/inspect-url', {
      method: 'POST',
      token: aliceToken,
      body: { url: 'http://169.254.169.254/latest/meta-data/' },
    });
    assert.equal(ssrfAttempt.status, 400);
    assert.equal(ssrfAttempt.data.code, 'SSRF_BLOCKED');

    const inspected = await ctx.request<{
      metadata: { name: string; domain: string; icon: string; description: string };
    }>('/api/platforms/inspect-url', {
      method: 'POST',
      token: aliceToken,
      body: { url: 'https://portal-teste.example.com' },
    });
    assert.equal(inspected.status, 200);
    assert.equal(inspected.data.metadata.name, 'Portal Teste');
    assert.equal(inspected.data.metadata.domain, 'portal-teste.example.com');
    assert.equal(
      inspected.data.metadata.icon,
      'https://portal-teste.example.com/assets/icon.png'
    );

    // 8. Alice cria plataforma pessoal; Bob NÃO deve enxergar nem editar a plataforma da Alice
    const alicePlat = await ctx.request<{ platform: { id: string; isGlobal: boolean } }>(
      '/api/platforms',
      {
        method: 'POST',
        token: aliceToken,
        body: {
          name: 'Atalho Privado Alice',
          url: 'https://portal-teste.example.com',
          categoryId: infraCatId,
          isGlobal: true, // usuário comum não pode tornar global
        },
      }
    );
    assert.equal(alicePlat.status, 201);
    assert.equal(alicePlat.data.platform.isGlobal, false);
    const alicePlatId = alicePlat.data.platform.id;

    const bobPlatforms = await ctx.request<{ platforms: Array<{ id: string }> }>('/api/platforms', {
      token: bobToken,
    });
    assert.equal(
      bobPlatforms.data.platforms.some((p) => p.id === alicePlatId),
      false
    );

    const bobEditAlice = await ctx.request(`/api/platforms/${alicePlatId}`, {
      method: 'PATCH',
      token: bobToken,
      body: { name: 'Alterado por Bob' },
    });
    assert.equal(bobEditAlice.status, 404);

    // 9. Favoritos isolados por usuário e snapshot de sincronização
    const favAdd = await ctx.request('/api/favorites/plat-demo-github', {
      method: 'POST',
      token: aliceToken,
    });
    assert.equal(favAdd.status, 201);

    const bobFavs = await ctx.request<{ favorites: Array<{ platformId: string }> }>(
      '/api/favorites',
      { token: bobToken }
    );
    assert.equal(bobFavs.data.favorites.length, 0);

    const aliceSync = await ctx.request<{
      syncVersion: number;
      platforms: Array<{ id: string; isFavorite: boolean }>;
      categories: Array<{ id: string }>;
    }>('/api/sync/snapshot', { token: aliceToken });
    assert.equal(aliceSync.status, 200);
    assert.ok(aliceSync.data.syncVersion >= 3);
    assert.equal(
      aliceSync.data.platforms.find((p) => p.id === 'plat-demo-github')?.isFavorite,
      true
    );

    // 10. Auditoria administrativa registra operações críticas
    const logs = await ctx.request<{ logs: Array<{ action: string }> }>('/api/admin/audit-logs', {
      token: adminToken,
    });
    assert.equal(logs.status, 200);
    assert.ok(logs.data.logs.some((l) => l.action === 'ADMIN_BOOTSTRAP'));
    assert.ok(logs.data.logs.some((l) => l.action === 'CATEGORY_CREATED'));

    // 11. Logout revoga sessão imediatamente
    const logoutRes = await ctx.request('/api/auth/logout', {
      method: 'POST',
      token: aliceToken,
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await ctx.request('/api/auth/me', { token: aliceToken });
    assert.equal(afterLogout.status, 401);
  } finally {
    await ctx.close();
  }
});
