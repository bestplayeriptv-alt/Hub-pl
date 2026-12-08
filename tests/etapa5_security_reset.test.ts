import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createApp } from '../src/server/app.ts';
import { SqliteAdapter } from '../src/server/db/adapter.ts';
import { createAdminAccount } from '../src/server/services/adminCliService.ts';
import type { PasswordResetEmailPayload } from '../src/server/services/emailService.ts';
import { validateIconUploadPayload } from '../src/server/services/uploadService.ts';

async function startEtapa5Server(options: {
  smtpConfigured?: boolean;
  isProduction?: boolean;
  authAccountRateLimitMax?: number;
  corsOrigins?: string[];
} = {}) {
  const db = new SqliteAdapter(':memory:');
  const sentEmails: PasswordResetEmailPayload[] = [];

  const { app, config } = createApp({
    db,
    seedDemo: false,
    config: {
      nodeEnv: options.isProduction ? 'production' : 'test',
      isProduction: Boolean(options.isProduction),
      appUrl: 'https://hub.empresa.com.br',
      corsOrigins: options.corsOrigins ?? ['https://hub.empresa.com.br'],
      rateLimitMax: 500,
      authRateLimitMax: 100,
      authAccountRateLimitMax: options.authAccountRateLimitMax ?? 10,
      authAccountLockWindowMs: 60_000,
    },
    authDeps: options.smtpConfigured
      ? {
          mailer: async (payload) => {
            sentEmails.push(payload);
          },
        }
      : undefined,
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
    opts: {
      method?: string;
      token?: string;
      body?: unknown;
      rawBody?: string;
      origin?: string;
      headers?: Record<string, string>;
    } = {}
  ): Promise<{ status: number; data: T; headers: Headers }> {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (opts.body !== undefined || opts.rawBody !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (opts.token) {
      headers.Authorization = `Bearer ${opts.token}`;
    }
    if (opts.origin) {
      headers.Origin = opts.origin;
    }

    const res = await fetch(`${baseUrl}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body:
        opts.rawBody !== undefined
          ? opts.rawBody
          : opts.body !== undefined
            ? JSON.stringify(opts.body)
            : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as T;
    return { status: res.status, data, headers: res.headers };
  }

  async function close() {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
    db.close();
  }

  return { db, config, sentEmails, request, close };
}

test('rate limit por conta no login bloqueia tentativas repetidas sem bloquear outros usuários', async () => {
  const ctx = await startEtapa5Server({ authAccountRateLimitMax: 3 });
  try {
    await createAdminAccount(ctx.db, {
      name: 'Admin',
      email: 'admin@empresa.com.br',
      password: 'AdminPassword123!',
    });

    await ctx.request('/api/auth/register', {
      method: 'POST',
      body: { name: 'Alice', email: 'alice@empresa.com.br', password: 'AlicePassword123!' },
    });
    await ctx.request('/api/auth/register', {
      method: 'POST',
      body: { name: 'Bob', email: 'bob@empresa.com.br', password: 'BobPassword123!' },
    });

    for (let i = 0; i < 3; i++) {
      const fail = await ctx.request('/api/auth/login', {
        method: 'POST',
        body: { email: 'alice@empresa.com.br', password: 'WrongPassword!' },
      });
      assert.equal(fail.status, 401);
    }

    const locked = await ctx.request<{ code: string }>('/api/auth/login', {
      method: 'POST',
      body: { email: 'alice@empresa.com.br', password: 'AlicePassword123!' },
    });
    assert.equal(locked.status, 429);
    assert.equal(locked.data.code, 'ACCOUNT_RATE_LIMIT_EXCEEDED');
    assert.ok(locked.headers.get('retry-after'));

    // Outro usuário continua podendo autenticar normalmente
    const bobLogin = await ctx.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'bob@empresa.com.br', password: 'BobPassword123!' },
    });
    assert.equal(bobLogin.status, 200);
  } finally {
    await ctx.close();
  }
});

test('recuperação de senha sem SMTP retorna erro claro e admin consegue gerar link único auditado', async () => {
  const ctx = await startEtapa5Server({ smtpConfigured: false });
  try {
    await createAdminAccount(ctx.db, {
      name: 'Admin Root',
      email: 'admin@empresa.com.br',
      password: 'AdminPassword123!',
    });

    const adminLogin = await ctx.request<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@empresa.com.br', password: 'AdminPassword123!' },
    });
    const adminToken = adminLogin.data.token;

    const aliceReg = await ctx.request<{ token: string; user: { id: string } }>(
      '/api/auth/register',
      {
        method: 'POST',
        body: { name: 'Alice', email: 'alice@empresa.com.br', password: 'OldPassword123!' },
      }
    );
    const aliceToken = aliceReg.data.token;
    const aliceId = aliceReg.data.user.id;

    // Status indica SMTP desativado
    const statusRes = await ctx.request<{ emailResetEnabled: boolean }>(
      '/api/auth/password-reset-status'
    );
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.data.emailResetEnabled, false);

    // Solicitação por e-mail retorna 503 claro
    const forgotRes = await ctx.request<{ code: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: 'alice@empresa.com.br' },
    });
    assert.equal(forgotRes.status, 503);
    assert.equal(forgotRes.data.code, 'SMTP_NOT_CONFIGURED');

    // Usuário comum não gera link de redefinição para terceiros
    const forbiddenLink = await ctx.request(`/api/admin/users/${aliceId}/reset-password-link`, {
      method: 'POST',
      token: aliceToken,
    });
    assert.equal(forbiddenLink.status, 403);

    // Admin gera link único
    const linkRes = await ctx.request<{ resetUrl: string; expiresInMinutes: number }>(
      `/api/admin/users/${aliceId}/reset-password-link`,
      {
        method: 'POST',
        token: adminToken,
      }
    );
    assert.equal(linkRes.status, 201);
    const parsedResetUrl = new URL(linkRes.data.resetUrl);
    const rawToken = parsedResetUrl.searchParams.get('resetToken')!;
    assert.ok(rawToken && rawToken.length >= 20);

    // Token guardado no banco é apenas hash (nunca em texto puro)
    const storedTokenRow = ctx.db.get<{ token_hash: string }>(
      'SELECT token_hash FROM password_reset_tokens WHERE user_id = ?',
      [aliceId]
    );
    assert.ok(storedTokenRow);
    assert.notEqual(storedTokenRow.token_hash, rawToken);

    // Redefine a senha e revoga sessões antigas
    const resetRes = await ctx.request('/api/auth/reset-password', {
      method: 'POST',
      body: { token: rawToken, newPassword: 'NewStrongPassword456!' },
    });
    assert.equal(resetRes.status, 200);

    // Sessão antiga foi revogada
    const oldSessionCheck = await ctx.request('/api/auth/me', { token: aliceToken });
    assert.equal(oldSessionCheck.status, 401);

    // Reutilização do mesmo token deve falhar
    const reuseRes = await ctx.request('/api/auth/reset-password', {
      method: 'POST',
      body: { token: rawToken, newPassword: 'AnotherPassword789!' },
    });
    assert.equal(reuseRes.status, 400);

    // Login com a nova senha funciona
    const newLogin = await ctx.request('/api/auth/login', {
      method: 'POST',
      body: { email: 'alice@empresa.com.br', password: 'NewStrongPassword456!' },
    });
    assert.equal(newLogin.status, 200);

    // Auditoria registrou geração sem vazar o token
    const audit = await ctx.request<{
      logs: Array<{ action: string; details: Record<string, unknown> | null }>;
    }>('/api/admin/audit-logs', { token: adminToken });
    const resetLog = audit.data.logs.find((l) => l.action === 'ADMIN_PASSWORD_RESET_LINK_CREATED');
    assert.ok(resetLog);
    assert.equal(JSON.stringify(resetLog.details).includes(rawToken), false);
  } finally {
    await ctx.close();
  }
});

test('recuperação de senha via SMTP envia link e rejeita tokens expirados', async () => {
  const ctx = await startEtapa5Server({ smtpConfigured: true });
  try {
    await ctx.request('/api/auth/register', {
      method: 'POST',
      body: { name: 'Carla', email: 'carla@empresa.com.br', password: 'CarlaPassword123!' },
    });

    const statusRes = await ctx.request<{ emailResetEnabled: boolean }>(
      '/api/auth/password-reset-status'
    );
    assert.equal(statusRes.data.emailResetEnabled, true);

    // E-mail inexistente devolve 200 genérico sem vazar cadastro nem enviar e-mail
    const unknownRes = await ctx.request('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: 'naoexiste@empresa.com.br' },
    });
    assert.equal(unknownRes.status, 200);
    assert.equal(ctx.sentEmails.length, 0);

    // E-mail válido dispara mailer com link único
    const okRes = await ctx.request('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: 'carla@empresa.com.br' },
    });
    assert.equal(okRes.status, 200);
    assert.equal(ctx.sentEmails.length, 1);

    const token = new URL(ctx.sentEmails[0].resetUrl).searchParams.get('resetToken')!;
    // Força expiração no banco para testar validação de TTL
    ctx.db.run("UPDATE password_reset_tokens SET expires_at = '2000-01-01T00:00:00.000Z'");

    const expiredRes = await ctx.request('/api/auth/reset-password', {
      method: 'POST',
      body: { token, newPassword: 'NewCarlaPassword456!' },
    });
    assert.equal(expiredRes.status, 400);
  } finally {
    await ctx.close();
  }
});

test('CORS estrito, cabeçalhos de segurança em produção, limite de payload e upload seguro', async () => {
  const ctx = await startEtapa5Server({
    isProduction: true,
    corsOrigins: ['https://hub.empresa.com.br'],
  });
  try {
    // Origem não autorizada é bloqueada em preflight e em requisições mutáveis
    const evilOptions = await ctx.request('/api/auth/login', {
      method: 'OPTIONS',
      origin: 'https://evil.example.com',
    });
    assert.equal(evilOptions.status, 403);

    const evilPost = await ctx.request('/api/auth/login', {
      method: 'POST',
      origin: 'https://evil.example.com',
      body: { email: 'x@y.com', password: '123' },
    });
    assert.equal(evilPost.status, 403);

    // Origem permitida recebe ACAO e cabeçalhos de segurança sem X-Powered-By
    const allowedHealth = await ctx.request('/api/health', {
      origin: 'https://hub.empresa.com.br',
    });
    assert.equal(allowedHealth.status, 200);
    assert.equal(allowedHealth.headers.get('access-control-allow-origin'), 'https://hub.empresa.com.br');
    assert.equal(allowedHealth.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(allowedHealth.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.ok(allowedHealth.headers.get('content-security-policy')?.includes("default-src 'self'"));
    assert.equal(allowedHealth.headers.get('x-powered-by'), null);

    // Payload > 1MB retorna 413 limpo sem vazar stack trace
    const hugeBody = JSON.stringify({ data: 'a'.repeat(1_200_000) });
    const tooLarge = await ctx.request<{ error: string }>('/api/auth/login', {
      method: 'POST',
      rawBody: hugeBody,
    });
    assert.equal(tooLarge.status, 413);
    assert.ok(tooLarge.data.error);

    // Upload rejeita SVG e MIME divergente dos magic bytes
    const svgBase64 = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64');
    assert.throws(() =>
      validateIconUploadPayload({
        dataBase64: `data:image/svg+xml;base64,${svgBase64}`,
        mimeType: 'image/svg+xml',
      })
    );

    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    assert.throws(() =>
      validateIconUploadPayload({
        dataBase64: pngBytes.toString('base64'),
        mimeType: 'image/jpeg',
      })
    );
  } finally {
    await ctx.close();
  }
});
