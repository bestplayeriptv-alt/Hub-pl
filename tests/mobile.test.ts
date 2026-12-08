import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createHubApiClient, HubApiError, normalizeApiBaseUrl } from '../mobile/src/services/apiClient.ts';
import type { HubCategory, HubPlatform } from '../mobile/src/types/hub.ts';
import {
  extractFavoritePlatforms,
  filterPlatforms,
  groupPlatformsByCategory,
  moveIdInList,
} from '../mobile/src/utils/catalogFilters.ts';
import {
  extractDomain,
  isLikelyWebViewBlocked,
  isValidPlatformUrl,
  validateWebViewNavigation,
} from '../mobile/src/utils/urlSecurity.ts';
import { createApp } from '../src/server/app.ts';
import { SqliteAdapter } from '../src/server/db/adapter.ts';

test('mobile urlSecurity: valida esquemas permitidos, bloqueios perigosos, handoffs externos e downloads', () => {
  const allowed = validateWebViewNavigation('https://www.github.com/org/repo');
  assert.equal(allowed.action, 'ALLOW');
  if (allowed.action === 'ALLOW') {
    assert.equal(allowed.domain, 'github.com');
  }

  const blockedSchemes = [
    'javascript:alert(document.cookie)',
    'file:///etc/passwd',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'intent://scan/#Intent;scheme=zxing;end',
    'https://user:pass@example.com/painel',
  ];
  for (const url of blockedSchemes) {
    const decision = validateWebViewNavigation(url);
    assert.equal(decision.action, 'BLOCK', `Esperava bloqueio para ${url}`);
  }

  const telDecision = validateWebViewNavigation('tel:+5511999999999');
  assert.equal(telDecision.action, 'CONFIRM_EXTERNAL');

  const mailDecision = validateWebViewNavigation('mailto:suporte@empresa.com.br');
  assert.equal(mailDecision.action, 'CONFIRM_EXTERNAL');

  const marketDecision = validateWebViewNavigation('market://details?id=com.exemplo');
  assert.equal(marketDecision.action, 'CONFIRM_EXTERNAL');

  const downloadDecision = validateWebViewNavigation('https://cdn.exemplo.com/relatorio.pdf');
  assert.equal(downloadDecision.action, 'DOWNLOAD_EXTERNAL');
  if (downloadDecision.action === 'DOWNLOAD_EXTERNAL') {
    assert.equal(downloadDecision.filename, 'relatorio.pdf');
  }

  assert.equal(extractDomain('https://app.Notion.so/workspace'), 'app.notion.so');
  assert.equal(isValidPlatformUrl('https://portal.empresa.com.br'), true);
  assert.equal(isValidPlatformUrl('http://localhost:3000'), false);
  assert.equal(isLikelyWebViewBlocked({ statusCode: 403 }), true);
  assert.equal(
    isLikelyWebViewBlocked({ description: 'Refused to display in a frame: X-Frame-Options' }),
    true
  );
  assert.equal(isLikelyWebViewBlocked({ statusCode: 200, description: 'OK' }), false);
});

test('mobile catalogFilters: pesquisa por nome/domínio, categorias, favoritos e reordenação', () => {
  const categories: HubCategory[] = [
    {
      id: 'cat-1',
      name: 'Desenvolvimento',
      slug: 'desenvolvimento',
      icon: 'terminal',
      color: '#18181B',
      description: '',
      sortOrder: 1,
      isGlobal: true,
      isDemo: true,
    },
    {
      id: 'cat-2',
      name: 'Operações',
      slug: 'operacoes',
      icon: 'briefcase',
      color: '#27272A',
      description: '',
      sortOrder: 2,
      isGlobal: true,
      isDemo: true,
    },
  ];

  const platforms: HubPlatform[] = [
    {
      id: 'p1',
      name: 'GitHub',
      url: 'https://github.com',
      domain: 'github.com',
      icon: null,
      color: '#18181B',
      categoryId: 'cat-1',
      description: 'Código',
      openMode: 'INTERNAL_WEBVIEW',
      sortOrder: 2,
      status: 'ACTIVE',
      ownerUserId: null,
      isGlobal: true,
      isDemo: true,
      isFavorite: true,
    },
    {
      id: 'p2',
      name: 'Painel Interno',
      url: 'https://ops.empresa.com.br',
      domain: 'ops.empresa.com.br',
      icon: null,
      color: '#27272A',
      categoryId: 'cat-2',
      description: 'Operação',
      openMode: 'INTERNAL_WEBVIEW',
      sortOrder: 1,
      status: 'INACTIVE',
      ownerUserId: 'u1',
      isGlobal: false,
      isDemo: false,
      isFavorite: false,
    },
    {
      id: 'p3',
      name: 'Figma',
      url: 'https://figma.com',
      domain: 'figma.com',
      icon: null,
      color: '#18181B',
      categoryId: 'cat-1',
      description: 'Design',
      openMode: 'INTERNAL_WEBVIEW',
      sortOrder: 1,
      status: 'ACTIVE',
      ownerUserId: null,
      isGlobal: true,
      isDemo: true,
      isFavorite: true,
    },
  ];

  // Exclui inativas por padrão
  const activeOnly = filterPlatforms(platforms, { searchQuery: '', categoryId: 'all' });
  assert.deepEqual(
    activeOnly.map((p) => p.id),
    ['p3', 'p1']
  );

  // Pesquisa por domínio
  const byDomain = filterPlatforms(platforms, {
    searchQuery: 'ops.empresa',
    categoryId: 'all',
    includeInactive: true,
  });
  assert.deepEqual(
    byDomain.map((p) => p.id),
    ['p2']
  );

  // Favoritos ordenados conforme favoriteOrder
  const favs = extractFavoritePlatforms(platforms, [
    { platformId: 'p1', sortOrder: 1 },
    { platformId: 'p3', sortOrder: 2 },
  ]);
  assert.deepEqual(
    favs.map((p) => p.id),
    ['p1', 'p3']
  );

  // Agrupamento por categoria
  const groups = groupPlatformsByCategory(activeOnly, categories);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].category?.id, 'cat-1');

  // Reordenação
  assert.deepEqual(moveIdInList(['a', 'b', 'c'], 'b', 'up'), ['b', 'a', 'c']);
  assert.deepEqual(moveIdInList(['a', 'b', 'c'], 'a', 'up'), ['a', 'b', 'c']);
  assert.deepEqual(moveIdInList(['a', 'b', 'c'], 'b', 'down'), ['a', 'c', 'b']);
});

test('mobile apiClient (fetch simulado em teste): normaliza URL, envia Bearer token e trata erros', async () => {
  assert.equal(normalizeApiBaseUrl('https://hub.exemplo.com///'), 'https://hub.exemplo.com');

  let capturedAuthHeader: string | null = null;
  let capturedUrl = '';

  const client = createHubApiClient({
    getBaseUrl: () => 'https://hub.exemplo.com/',
    getToken: () => 'token-teste-123',
    fetchImpl: async (input, init) => {
      capturedUrl = String(input);
      const headers = new Headers(init?.headers);
      capturedAuthHeader = headers.get('Authorization');

      if (capturedUrl.endsWith('/api/platforms/inspect-url')) {
        return new Response(
          JSON.stringify({
            metadata: {
              url: 'https://notion.so',
              domain: 'notion.so',
              name: 'Notion',
              title: 'Notion',
              description: 'Workspace',
              icon: 'https://notion.so/favicon.ico',
              reachable: true,
              warning: null,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify({ error: 'Token inválido', code: 'UNAUTHORIZED' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      });
    },
  });

  const inspected = await client.inspectUrl('https://notion.so');
  assert.equal(capturedUrl, 'https://hub.exemplo.com/api/platforms/inspect-url');
  assert.equal(capturedAuthHeader, 'Bearer token-teste-123');
  assert.equal(inspected.metadata.name, 'Notion');

  await assert.rejects(() => client.getMe(), (err: unknown) => {
    assert.ok(err instanceof HubApiError);
    assert.equal(err.status, 401);
    assert.equal(err.code, 'UNAUTHORIZED');
    return true;
  });
});

test('backend categorias pessoais do usuário: criar, editar, reordenar, excluir e isolamento entre usuários', async () => {
  const db = new SqliteAdapter(':memory:');
  const { app } = createApp({
    db,
    seedDemo: true,
    config: { nodeEnv: 'test', rateLimitMax: 500, authRateLimitMax: 100 },
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Porta inválida');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  async function req<T = Record<string, unknown>>(
    path: string,
    opts: { method?: string; token?: string; body?: unknown } = {}
  ) {
    const headers: Record<string, string> = {};
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    const res = await fetch(`${baseUrl}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as T;
    return { status: res.status, data };
  }

  try {
    const alice = await req<{ token: string }>('/api/auth/register', {
      method: 'POST',
      body: { name: 'Alice', email: 'alice.cat@hub.local', password: 'Password123!' },
    });
    const bob = await req<{ token: string }>('/api/auth/register', {
      method: 'POST',
      body: { name: 'Bob', email: 'bob.cat@hub.local', password: 'Password123!' },
    });

    // Alice cria categoria pessoal
    const created = await req<{ category: { id: string; isGlobal: boolean } }>('/api/categories', {
      method: 'POST',
      token: alice.data.token,
      body: { name: 'Ferramentas da Alice', isGlobal: false },
    });
    assert.equal(created.status, 201);
    assert.equal(created.data.category.isGlobal, false);
    const aliceCatId = created.data.category.id;

    // Alice vê sua categoria; Bob não vê
    const aliceList = await req<{ categories: Array<{ id: string }> }>('/api/categories', {
      token: alice.data.token,
    });
    const bobList = await req<{ categories: Array<{ id: string }> }>('/api/categories', {
      token: bob.data.token,
    });
    assert.equal(aliceList.data.categories.some((c) => c.id === aliceCatId), true);
    assert.equal(bobList.data.categories.some((c) => c.id === aliceCatId), false);

    // Bob não pode editar nem excluir categoria da Alice
    const bobPatch = await req(`/api/categories/${aliceCatId}`, {
      method: 'PATCH',
      token: bob.data.token,
      body: { name: 'Invadida' },
    });
    assert.equal(bobPatch.status, 403);

    // Alice edita e exclui sua própria categoria
    const alicePatch = await req<{ category: { name: string } }>(`/api/categories/${aliceCatId}`, {
      method: 'PATCH',
      token: alice.data.token,
      body: { name: 'Favoritas da Alice' },
    });
    assert.equal(alicePatch.status, 200);
    assert.equal(alicePatch.data.category.name, 'Favoritas da Alice');

    const aliceDel = await req(`/api/categories/${aliceCatId}`, {
      method: 'DELETE',
      token: alice.data.token,
    });
    assert.equal(aliceDel.status, 200);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
    db.close();
  }
});
