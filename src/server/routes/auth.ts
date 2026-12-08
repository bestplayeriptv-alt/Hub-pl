import crypto from 'node:crypto';
import { Router } from 'express';
import type { AppConfig } from '../config/env.ts';
import type { DbAdapter } from '../db/adapter.ts';
import { createAuthMiddleware, toPublicUser } from '../middleware/auth.ts';
import { hashPassword, safeEqualStrings, verifyPassword } from '../security/password.ts';
import { createAccountAttemptLimiter } from '../security/rateLimit.ts';
import { createSessionToken, hashSessionToken } from '../security/tokens.ts';
import { recordAuditLog } from '../services/auditService.ts';
import {
  isSmtpConfigured,
  sendPasswordResetEmail,
  type PasswordResetMailer,
} from '../services/emailService.ts';
import {
  buildResetPasswordUrl,
  issuePasswordResetToken,
  resolvePublicBaseUrl,
} from '../services/passwordResetService.ts';
import type { PasswordResetTokenEntity, SessionEntity, UserEntity } from '../types/domain.ts';
import {
  isValidEmail,
  normalizeEmail,
  sanitizeText,
  validatePasswordStrength,
} from '../validation/validators.ts';

export interface AuthRouterDeps {
  mailer?: PasswordResetMailer;
}

// Precomputed dummy scrypt hash used to keep login response timing uniform when an email is unknown
const DUMMY_PASSWORD_HASH =
  'scrypt$00000000000000000000000000000000$00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000';

export function createAuthRouter(db: DbAdapter, config: AppConfig, deps: AuthRouterDeps = {}) {
  const router = Router();
  const { requireAuth } = createAuthMiddleware(db, config);
  const loginAccountLimiter = createAccountAttemptLimiter({
    windowMs: config.authAccountLockWindowMs,
    maxAttempts: config.authAccountRateLimitMax,
    prefix: 'login-account',
  });

  function countAdmins(): number {
    const row = db.get<{ total: number }>("SELECT COUNT(*) AS total FROM users WHERE role = 'ADMIN'");
    return row?.total ?? 0;
  }

  function createSessionForUser(user: UserEntity, deviceName: string, userAgent?: string, ip?: string) {
    const sessionId = crypto.randomUUID();
    const { token, tokenHash, expiresAt } = createSessionToken(
      { sid: sessionId, sub: user.id, role: user.role },
      config.sessionSecret,
      config.sessionTtlSeconds
    );
    const now = new Date().toISOString();

    db.run('DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?', [user.id, now]);
    db.run(
      `INSERT INTO sessions (id, user_id, token_hash, device_name, user_agent, ip_address, expires_at, revoked_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      [sessionId, user.id, tokenHash, deviceName, userAgent ?? null, ip ?? null, expiresAt, now]
    );

    return { token, sessionId, expiresAt };
  }

  function ensureUserPreferences(userId: string) {
    const now = new Date().toISOString();
    db.run(
      `INSERT OR IGNORE INTO user_preferences
       (user_id, theme, compact_grid, auto_sync, sync_interval_sec, default_open_mode, notifications_enabled, notify_new_platforms, notify_updates, notify_admin_alerts, updated_at)
       VALUES (?, 'dark', 0, 1, 60, 'INTERNAL_WEBVIEW', 1, 1, 1, 1, ?)`,
      [userId, now]
    );
  }

  router.get('/setup-status', (_req, res) => {
    const admins = countAdmins();
    res.json({
      needsAdminSetup: admins === 0,
      requiresPasscode: Boolean(config.adminBootstrapPasscode),
    });
  });

  router.get('/password-reset-status', (_req, res) => {
    res.json({
      emailResetEnabled: isSmtpConfigured(config) || Boolean(deps.mailer),
      expiresInMinutes: config.passwordResetTtlMinutes,
    });
  });

  router.post('/setup-admin', async (req, res) => {
    try {
      const name = sanitizeText(req.body?.name, 80);
      const rawEmail = sanitizeText(req.body?.email, 254);
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
      const deviceName = sanitizeText(req.body?.deviceName, 60) || 'Painel Web';

      if (config.adminBootstrapPasscode) {
        if (!passcode || !safeEqualStrings(passcode, config.adminBootstrapPasscode)) {
          res.status(403).json({
            error: 'Código de configuração inicial inválido.',
            code: 'INVALID_BOOTSTRAP_PASSCODE',
          });
          return;
        }
      }

      if (name.length < 2) {
        res.status(400).json({ error: 'Informe um nome válido com pelo menos 2 caracteres.' });
        return;
      }
      if (!isValidEmail(rawEmail)) {
        res.status(400).json({ error: 'Informe um e-mail válido.' });
        return;
      }
      const passwordError = validatePasswordStrength(password);
      if (passwordError) {
        res.status(400).json({ error: passwordError });
        return;
      }

      const email = normalizeEmail(rawEmail);
      const passwordHash = await hashPassword(password);
      const userId = crypto.randomUUID();
      const now = new Date().toISOString();

      const created = db.transaction(() => {
        if (countAdmins() > 0) {
          return null;
        }

        const existingByEmail = db.get<{ id: string }>('SELECT id FROM users WHERE email = ?', [email]);
        if (existingByEmail) {
          throw new Error('EMAIL_IN_USE');
        }

        db.run(
          `INSERT INTO users (id, name, email, password_hash, role, status, created_at, updated_at, last_login_at)
           VALUES (?, ?, ?, ?, 'ADMIN', 'ACTIVE', ?, ?, ?)`,
          [userId, name, email, passwordHash, now, now, now]
        );

        ensureUserPreferences(userId);
        recordAuditLog(db, {
          actorUserId: userId,
          action: 'ADMIN_BOOTSTRAP',
          entityType: 'user',
          entityId: userId,
          details: { email },
          ipAddress: req.ip ?? null,
        });

        return db.get<UserEntity>('SELECT * FROM users WHERE id = ?', [userId])!;
      });

      if (!created) {
        res.status(409).json({
          error: 'O administrador inicial já foi configurado neste servidor.',
          code: 'ADMIN_ALREADY_EXISTS',
        });
        return;
      }

      const session = createSessionForUser(
        created,
        deviceName,
        req.headers['user-agent'],
        req.ip ?? undefined
      );

      res.status(201).json({
        user: toPublicUser(created),
        token: session.token,
        expiresAt: session.expiresAt,
      });
    } catch (error) {
      if (error instanceof Error && error.message === 'EMAIL_IN_USE') {
        res.status(409).json({ error: 'Este e-mail já está em uso.' });
        return;
      }
      res.status(500).json({ error: 'Não foi possível concluir a configuração inicial.' });
    }
  });

  router.post('/register', async (req, res) => {
    try {
      const name = sanitizeText(req.body?.name, 80);
      const rawEmail = sanitizeText(req.body?.email, 254);
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const deviceName = sanitizeText(req.body?.deviceName, 60) || 'Aplicativo / Web';

      if (name.length < 2) {
        res.status(400).json({ error: 'Informe um nome com pelo menos 2 caracteres.' });
        return;
      }
      if (!isValidEmail(rawEmail)) {
        res.status(400).json({ error: 'Informe um e-mail válido.' });
        return;
      }
      const passwordError = validatePasswordStrength(password);
      if (passwordError) {
        res.status(400).json({ error: passwordError });
        return;
      }

      const email = normalizeEmail(rawEmail);
      const existing = db.get<{ id: string }>('SELECT id FROM users WHERE email = ?', [email]);
      if (existing) {
        res.status(409).json({ error: 'Já existe uma conta cadastrada com este e-mail.' });
        return;
      }

      const passwordHash = await hashPassword(password);
      const userId = crypto.randomUUID();
      const now = new Date().toISOString();

      const created = db.transaction(() => {
        db.run(
          `INSERT INTO users (id, name, email, password_hash, role, status, created_at, updated_at, last_login_at)
           VALUES (?, ?, ?, ?, 'USER', 'ACTIVE', ?, ?, ?)`,
          [userId, name, email, passwordHash, now, now, now]
        );
        ensureUserPreferences(userId);
        return db.get<UserEntity>('SELECT * FROM users WHERE id = ?', [userId])!;
      });

      const session = createSessionForUser(
        created,
        deviceName,
        req.headers['user-agent'],
        req.ip ?? undefined
      );

      res.status(201).json({
        user: toPublicUser(created),
        token: session.token,
        expiresAt: session.expiresAt,
      });
    } catch {
      res.status(500).json({ error: 'Erro ao cadastrar usuário.' });
    }
  });

  router.post('/login', loginAccountLimiter.checkMiddleware, async (req, res) => {
    try {
      const rawEmail = sanitizeText(req.body?.email, 254);
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const deviceName = sanitizeText(req.body?.deviceName, 60) || 'Web';

      if (!isValidEmail(rawEmail) || !password) {
        res.status(400).json({ error: 'Informe e-mail e senha válidos.' });
        return;
      }

      const email = normalizeEmail(rawEmail);
      const user = db.get<UserEntity>('SELECT * FROM users WHERE email = ?', [email]);

      if (!user) {
        await verifyPassword(password, DUMMY_PASSWORD_HASH);
        loginAccountLimiter.recordFailure(email);
        res.status(401).json({ error: 'E-mail ou senha inválidos.' });
        return;
      }

      const validPassword = await verifyPassword(password, user.password_hash);
      if (!validPassword) {
        loginAccountLimiter.recordFailure(email);
        res.status(401).json({ error: 'E-mail ou senha inválidos.' });
        return;
      }

      if (user.status !== 'ACTIVE') {
        loginAccountLimiter.recordFailure(email);
        res.status(403).json({ error: 'Conta desativada. Procure um administrador.' });
        return;
      }

      loginAccountLimiter.reset(email);
      const now = new Date().toISOString();
      db.run('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?', [now, now, user.id]);
      ensureUserPreferences(user.id);

      const refreshedUser = db.get<UserEntity>('SELECT * FROM users WHERE id = ?', [user.id])!;
      const session = createSessionForUser(
        refreshedUser,
        deviceName,
        req.headers['user-agent'],
        req.ip ?? undefined
      );

      res.json({
        user: toPublicUser(refreshedUser),
        token: session.token,
        expiresAt: session.expiresAt,
      });
    } catch {
      res.status(500).json({ error: 'Erro ao realizar login.' });
    }
  });

  router.post('/forgot-password', async (req, res) => {
    if (!isSmtpConfigured(config) && !deps.mailer) {
      res.status(503).json({
        error:
          'Recuperação de senha por e-mail desativada neste servidor (SMTP não configurado). Solicite um link de redefinição ao administrador.',
        code: 'SMTP_NOT_CONFIGURED',
      });
      return;
    }

    const rawEmail = sanitizeText(req.body?.email, 254);
    if (!isValidEmail(rawEmail)) {
      res.status(400).json({ error: 'Informe um e-mail válido.' });
      return;
    }

    const email = normalizeEmail(rawEmail);
    const user = db.get<UserEntity>('SELECT * FROM users WHERE email = ?', [email]);

    if (user && user.status === 'ACTIVE') {
      const issued = issuePasswordResetToken(db, config, user.id, null);
      const baseUrl = resolvePublicBaseUrl(config, req);
      const resetUrl = buildResetPasswordUrl(baseUrl, issued.rawToken);

      try {
        await sendPasswordResetEmail(
          config,
          {
            to: user.email,
            recipientName: user.name,
            resetUrl,
            expiresInMinutes: issued.expiresInMinutes,
          },
          deps.mailer
        );
      } catch {
        db.run('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?', [
          new Date().toISOString(),
          issued.id,
        ]);
        res.status(502).json({
          error: 'Não foi possível enviar o e-mail de recuperação no momento. Tente novamente ou contate o administrador.',
          code: 'SMTP_DELIVERY_FAILED',
        });
        return;
      }
    }

    res.json({
      success: true,
      message:
        'Se o e-mail estiver cadastrado e ativo, enviaremos um link de redefinição em instantes.',
    });
  });

  router.post('/reset-password', async (req, res) => {
    try {
      const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

      if (!rawToken || rawToken.length < 16 || rawToken.length > 256) {
        res.status(400).json({ error: 'Token de redefinição inválido ou expirado.' });
        return;
      }

      const strengthError = validatePasswordStrength(newPassword);
      if (strengthError) {
        res.status(400).json({ error: strengthError });
        return;
      }

      const tokenHash = hashSessionToken(rawToken);
      const newHash = await hashPassword(newPassword);
      const now = new Date().toISOString();

      const result = db.transaction(() => {
        const tokenRow = db.get<PasswordResetTokenEntity>(
          'SELECT * FROM password_reset_tokens WHERE token_hash = ? AND used_at IS NULL',
          [tokenHash]
        );
        if (!tokenRow) {
          return { ok: false as const, reason: 'INVALID_OR_USED' };
        }

        if (new Date(tokenRow.expires_at).getTime() <= Date.now()) {
          db.run('UPDATE password_reset_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL', [
            now,
            tokenRow.id,
          ]);
          return { ok: false as const, reason: 'EXPIRED' };
        }

        const user = db.get<UserEntity>('SELECT * FROM users WHERE id = ?', [tokenRow.user_id]);
        if (!user || user.status !== 'ACTIVE') {
          return { ok: false as const, reason: 'USER_INACTIVE' };
        }

        const consume = db.run(
          'UPDATE password_reset_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL',
          [now, tokenRow.id]
        );
        if (Number(consume.changes) !== 1) {
          return { ok: false as const, reason: 'INVALID_OR_USED' };
        }

        db.run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [
          newHash,
          now,
          user.id,
        ]);
        db.run('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL', [
          now,
          user.id,
        ]);

        recordAuditLog(db, {
          actorUserId: user.id,
          action: 'PASSWORD_RESET_COMPLETED',
          entityType: 'user',
          entityId: user.id,
          details: { createdByAdmin: Boolean(tokenRow.created_by) },
          ipAddress: req.ip ?? null,
        });

        return { ok: true as const, email: user.email };
      });

      if (!result.ok) {
        res.status(400).json({
          error:
            result.reason === 'EXPIRED'
              ? 'Este link de redefinição expirou. Solicite um novo link.'
              : 'Token de redefinição inválido ou já utilizado.',
          code: 'INVALID_RESET_TOKEN',
        });
        return;
      }

      loginAccountLimiter.reset(result.email);
      res.json({
        success: true,
        message: 'Senha redefinida com sucesso. Todas as sessões anteriores foram encerradas.',
      });
    } catch {
      res.status(500).json({ error: 'Não foi possível concluir a redefinição de senha.' });
    }
  });

  router.post('/logout', requireAuth, (req, res) => {
    const now = new Date().toISOString();
    db.run('UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ?', [
      now,
      req.auth!.sessionId,
      req.auth!.user.id,
    ]);
    res.json({ success: true });
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({ user: req.auth!.user });
  });

  router.patch('/me', requireAuth, (req, res) => {
    const name = sanitizeText(req.body?.name, 80);
    if (name.length < 2) {
      res.status(400).json({ error: 'O nome deve ter pelo menos 2 caracteres.' });
      return;
    }

    const now = new Date().toISOString();
    db.run('UPDATE users SET name = ?, updated_at = ? WHERE id = ?', [
      name,
      now,
      req.auth!.user.id,
    ]);
    const updated = db.get<UserEntity>('SELECT * FROM users WHERE id = ?', [req.auth!.user.id])!;
    res.json({ user: toPublicUser(updated) });
  });

  router.post('/change-password', requireAuth, async (req, res) => {
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!currentPassword) {
      res.status(400).json({ error: 'Informe a senha atual.' });
      return;
    }

    const strengthError = validatePasswordStrength(newPassword);
    if (strengthError) {
      res.status(400).json({ error: strengthError });
      return;
    }

    const user = db.get<UserEntity>('SELECT * FROM users WHERE id = ?', [req.auth!.user.id]);
    if (!user) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }

    const valid = await verifyPassword(currentPassword, user.password_hash);
    if (!valid) {
      res.status(401).json({ error: 'Senha atual incorreta.' });
      return;
    }

    const newHash = await hashPassword(newPassword);
    const now = new Date().toISOString();

    db.transaction(() => {
      db.run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [newHash, now, user.id]);
      db.run(
        'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL',
        [now, user.id, req.auth!.sessionId]
      );
    });

    res.json({ success: true });
  });

  router.delete('/me', requireAuth, async (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const user = db.get<UserEntity>('SELECT * FROM users WHERE id = ?', [req.auth!.user.id]);
    if (!user) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }

    const valid = await verifyPassword(password, user.password_hash);
    if (!valid) {
      res.status(401).json({ error: 'Confirme sua senha atual para excluir a conta.' });
      return;
    }

    if (user.role === 'ADMIN') {
      const otherAdmins = db.get<{ total: number }>(
        "SELECT COUNT(*) AS total FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE' AND id != ?",
        [user.id]
      );
      if ((otherAdmins?.total ?? 0) === 0) {
        res.status(409).json({
          error: 'Não é possível excluir o único administrador ativo do sistema.',
        });
        return;
      }
    }

    db.run('DELETE FROM users WHERE id = ?', [user.id]);
    res.json({ success: true });
  });

  router.get('/sessions', requireAuth, (req, res) => {
    const rows = db.all<SessionEntity>(
      `SELECT id, user_id, device_name, user_agent, ip_address, expires_at, revoked_at, created_at
       FROM sessions
       WHERE user_id = ? AND revoked_at IS NULL
       ORDER BY created_at DESC`,
      [req.auth!.user.id]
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

  router.delete('/sessions/:id', requireAuth, (req, res) => {
    const now = new Date().toISOString();
    const result = db.run(
      'UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL',
      [now, req.params.id, req.auth!.user.id]
    );
    if (Number(result.changes) === 0) {
      res.status(404).json({ error: 'Sessão não encontrada.' });
      return;
    }
    res.json({ success: true });
  });

  return router;
}
