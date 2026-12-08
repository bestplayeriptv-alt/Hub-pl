import crypto from 'node:crypto';
import type { AppConfig } from '../config/env.ts';
import type { DbAdapter } from '../db/adapter.ts';
import type { NotificationType, UserPreferencesEntity, UserRole } from '../types/domain.ts';

export type NotificationAudience = 'ALL' | 'ROLE' | 'USERS';

export interface DispatchNotificationInput {
  title: string;
  message: string;
  type: NotificationType;
  audience: NotificationAudience;
  targetRole?: UserRole;
  targetUserIds?: string[];
  targetPlatformId?: string | null;
  createdBy: string | null;
}

export interface DispatchResult {
  inAppSentCount: number;
  pushAttemptedCount: number;
}

function shouldReceiveNotification(
  prefs: UserPreferencesEntity | undefined,
  type: NotificationType
): boolean {
  if (!prefs) return true;
  if (prefs.notifications_enabled === 0) return false;
  if (type === 'NEW_PLATFORM') return prefs.notify_new_platforms === 1;
  if (type === 'UPDATE') return prefs.notify_updates === 1;
  if (type === 'ADMIN_NOTICE') return prefs.notify_admin_alerts === 1;
  return true;
}

export function dispatchNotification(
  db: DbAdapter,
  config: AppConfig,
  input: DispatchNotificationInput
): DispatchResult {
  let recipients: Array<{ id: string }> = [];

  if (input.audience === 'USERS') {
    const ids = (input.targetUserIds ?? []).filter((id) => typeof id === 'string' && id.trim());
    if (ids.length === 0) {
      return { inAppSentCount: 0, pushAttemptedCount: 0 };
    }
    const placeholders = ids.map(() => '?').join(',');
    recipients = db.all<{ id: string }>(
      `SELECT id FROM users WHERE status = 'ACTIVE' AND id IN (${placeholders})`,
      ids
    );
  } else if (input.audience === 'ROLE' && input.targetRole) {
    recipients = db.all<{ id: string }>(
      "SELECT id FROM users WHERE status = 'ACTIVE' AND role = ?",
      [input.targetRole]
    );
  } else {
    recipients = db.all<{ id: string }>("SELECT id FROM users WHERE status = 'ACTIVE'");
  }

  const now = new Date().toISOString();
  const notifiedUserIds: string[] = [];

  for (const recipient of recipients) {
    const prefs = db.get<UserPreferencesEntity>(
      'SELECT * FROM user_preferences WHERE user_id = ?',
      [recipient.id]
    );

    if (!shouldReceiveNotification(prefs, input.type)) {
      continue;
    }

    db.run(
      `INSERT INTO notifications (id, user_id, title, message, type, is_read, target_platform_id, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        recipient.id,
        input.title,
        input.message,
        input.type,
        input.targetPlatformId ?? null,
        input.createdBy,
        now,
      ]
    );
    notifiedUserIds.push(recipient.id);
  }

  if (!config.expoPushEnabled || notifiedUserIds.length === 0) {
    return { inAppSentCount: notifiedUserIds.length, pushAttemptedCount: 0 };
  }

  const placeholders = notifiedUserIds.map(() => '?').join(',');
  const pushRows = db.all<{ token: string }>(
    `SELECT token FROM push_tokens WHERE user_id IN (${placeholders})`,
    notifiedUserIds
  );

  if (pushRows.length > 0) {
    const messages = pushRows.map((row) => ({
      to: row.token,
      title: input.title,
      body: input.message,
      data: {
        type: input.type,
        targetPlatformId: input.targetPlatformId ?? null,
      },
    }));

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (config.expoPushAccessToken) {
      headers.Authorization = `Bearer ${config.expoPushAccessToken}`;
    }

    // Disparo não bloqueante para a API Expo Push quando habilitado via variável de ambiente
    void fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers,
      body: JSON.stringify(messages),
    }).catch(() => undefined);
  }

  return {
    inAppSentCount: notifiedUserIds.length,
    pushAttemptedCount: pushRows.length,
  };
}
