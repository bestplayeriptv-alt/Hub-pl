import crypto from 'node:crypto';
import type { DbAdapter } from '../db/adapter.ts';
import { hashPassword } from '../security/password.ts';
import { recordAuditLog } from './auditService.ts';
import type { UserEntity } from '../types/domain.ts';
import { isValidEmail, normalizeEmail, sanitizeText, validatePasswordStrength } from '../validation/validators.ts';

export interface CreateAdminCliInput {
  name: string;
  email: string;
  password: string;
}

export async function createAdminAccount(
  db: DbAdapter,
  input: CreateAdminCliInput
): Promise<{ id: string; name: string; email: string }> {
  const name = sanitizeText(input.name, 80);
  const rawEmail = sanitizeText(input.email, 254);

  if (name.length < 2) {
    throw new Error('Informe um nome válido com pelo menos 2 caracteres.');
  }
  if (!isValidEmail(rawEmail)) {
    throw new Error('Informe um e-mail válido.');
  }
  const passwordError = validatePasswordStrength(input.password);
  if (passwordError) {
    throw new Error(passwordError);
  }

  const email = normalizeEmail(rawEmail);
  const existing = db.get<UserEntity>('SELECT * FROM users WHERE email = ?', [email]);
  if (existing) {
    throw new Error(`Já existe um usuário cadastrado com o e-mail ${email}.`);
  }

  const passwordHash = await hashPassword(input.password);
  const userId = crypto.randomUUID();
  const now = new Date().toISOString();

  db.transaction(() => {
    db.run(
      `INSERT INTO users (id, name, email, password_hash, role, status, created_at, updated_at, last_login_at)
       VALUES (?, ?, ?, ?, 'ADMIN', 'ACTIVE', ?, ?, NULL)`,
      [userId, name, email, passwordHash, now, now]
    );
    db.run(
      `INSERT OR IGNORE INTO user_preferences
       (user_id, theme, compact_grid, auto_sync, sync_interval_sec, default_open_mode, notifications_enabled, notify_new_platforms, notify_updates, notify_admin_alerts, updated_at)
       VALUES (?, 'dark', 0, 1, 60, 'INTERNAL_WEBVIEW', 1, 1, 1, 1, ?)`,
      [userId, now]
    );
    recordAuditLog(db, {
      actorUserId: userId,
      action: 'ADMIN_CREATED_VIA_CLI',
      entityType: 'user',
      entityId: userId,
      details: { email },
      ipAddress: 'cli',
    });
  });

  return { id: userId, name, email };
}
