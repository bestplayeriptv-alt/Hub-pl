import crypto from 'node:crypto';
import type { DbAdapter } from '../db/adapter.ts';

export interface AuditEntryInput {
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
}

export function recordAuditLog(db: DbAdapter, entry: AuditEntryInput): void {
  db.run(
    `INSERT INTO admin_audit_logs (id, actor_user_id, action, entity_type, entity_id, details_json, ip_address, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      crypto.randomUUID(),
      entry.actorUserId,
      entry.action,
      entry.entityType,
      entry.entityId ?? null,
      entry.details ? JSON.stringify(entry.details) : null,
      entry.ipAddress ?? null,
      new Date().toISOString(),
    ]
  );
}
