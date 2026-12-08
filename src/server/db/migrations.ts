import type { DbAdapter } from './adapter.ts';

interface Migration {
  version: number;
  name: string;
  up: string;
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial_schema',
    up: `
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('ADMIN', 'USER')) DEFAULT 'USER',
        status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'INACTIVE')) DEFAULT 'ACTIVE',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_login_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
      CREATE INDEX IF NOT EXISTS idx_users_role_status ON users(role, status);

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        device_name TEXT NOT NULL DEFAULT 'Web',
        user_agent TEXT,
        ip_address TEXT,
        expires_at TEXT NOT NULL,
        revoked_at TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);

      CREATE TABLE IF NOT EXISTS categories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        icon TEXT NOT NULL DEFAULT 'folder',
        color TEXT NOT NULL DEFAULT '#E4E4E7',
        description TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_by TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_categories_sort_order ON categories(sort_order);

      CREATE TABLE IF NOT EXISTS platforms (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        domain TEXT NOT NULL,
        icon TEXT,
        color TEXT NOT NULL DEFAULT '#27272A',
        category_id TEXT,
        description TEXT NOT NULL DEFAULT '',
        open_mode TEXT NOT NULL CHECK (open_mode IN ('INTERNAL_WEBVIEW', 'EXTERNAL_BROWSER')) DEFAULT 'INTERNAL_WEBVIEW',
        sort_order INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'INACTIVE')) DEFAULT 'ACTIVE',
        owner_user_id TEXT,
        is_global INTEGER NOT NULL DEFAULT 1,
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
        FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_platforms_category_id ON platforms(category_id);
      CREATE INDEX IF NOT EXISTS idx_platforms_owner_global ON platforms(owner_user_id, is_global);
      CREATE INDEX IF NOT EXISTS idx_platforms_status_sort ON platforms(status, sort_order);
      CREATE INDEX IF NOT EXISTS idx_platforms_domain ON platforms(domain);

      CREATE TABLE IF NOT EXISTS favorites (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        platform_id TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        UNIQUE(user_id, platform_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (platform_id) REFERENCES platforms(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_favorites_user_sort ON favorites(user_id, sort_order);

      CREATE TABLE IF NOT EXISTS user_preferences (
        user_id TEXT PRIMARY KEY,
        theme TEXT NOT NULL CHECK (theme IN ('dark', 'light', 'system')) DEFAULT 'dark',
        compact_grid INTEGER NOT NULL DEFAULT 0,
        auto_sync INTEGER NOT NULL DEFAULT 1,
        sync_interval_sec INTEGER NOT NULL DEFAULT 60,
        notifications_enabled INTEGER NOT NULL DEFAULT 1,
        notify_new_platforms INTEGER NOT NULL DEFAULT 1,
        notify_updates INTEGER NOT NULL DEFAULT 1,
        notify_admin_alerts INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        user_id TEXT,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        type TEXT NOT NULL CHECK (type IN ('ADMIN_NOTICE', 'NEW_PLATFORM', 'UPDATE', 'SYSTEM')) DEFAULT 'SYSTEM',
        is_read INTEGER NOT NULL DEFAULT 0,
        target_platform_id TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (target_platform_id) REFERENCES platforms(id) ON DELETE SET NULL,
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id, created_at);

      CREATE TABLE IF NOT EXISTS admin_audit_logs (
        id TEXT PRIMARY KEY,
        actor_user_id TEXT,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT,
        details_json TEXT,
        ip_address TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON admin_audit_logs(created_at);
      CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON admin_audit_logs(entity_type, entity_id);

      CREATE TABLE IF NOT EXISTS sync_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        version INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      );

      INSERT OR IGNORE INTO sync_state (id, version, updated_at)
      VALUES (1, 1, datetime('now'));
    `,
  },
  {
    version: 2,
    name: 'user_categories',
    up: `
      ALTER TABLE categories ADD COLUMN owner_user_id TEXT REFERENCES users(id) ON DELETE CASCADE;
      ALTER TABLE categories ADD COLUMN is_global INTEGER NOT NULL DEFAULT 1;
      CREATE INDEX IF NOT EXISTS idx_categories_owner_global ON categories(owner_user_id, is_global);
    `,
  },
  {
    version: 3,
    name: 'sync_versioning_tombstones_and_push',
    up: `
      ALTER TABLE categories ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE categories ADD COLUMN sync_rev INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE platforms ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE platforms ADD COLUMN sync_rev INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE favorites ADD COLUMN sync_rev INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE user_preferences ADD COLUMN default_open_mode TEXT NOT NULL CHECK (default_open_mode IN ('INTERNAL_WEBVIEW', 'EXTERNAL_BROWSER')) DEFAULT 'INTERNAL_WEBVIEW';

      CREATE INDEX IF NOT EXISTS idx_categories_sync_rev ON categories(sync_rev);
      CREATE INDEX IF NOT EXISTS idx_platforms_sync_rev ON platforms(sync_rev);

      CREATE TABLE IF NOT EXISTS sync_tombstones (
        id TEXT PRIMARY KEY,
        entity_type TEXT NOT NULL CHECK (entity_type IN ('platform', 'category', 'favorite')),
        entity_id TEXT NOT NULL,
        owner_user_id TEXT,
        is_global INTEGER NOT NULL DEFAULT 0,
        sync_rev INTEGER NOT NULL,
        deleted_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sync_tombstones_rev ON sync_tombstones(sync_rev);

      CREATE TABLE IF NOT EXISTS push_tokens (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        token TEXT NOT NULL UNIQUE,
        platform TEXT NOT NULL CHECK (platform IN ('android', 'ios', 'web')),
        device_name TEXT NOT NULL DEFAULT 'Mobile',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_push_tokens_user ON push_tokens(user_id);
    `,
  },
  {
    version: 4,
    name: 'password_reset_tokens',
    up: `
      CREATE TABLE IF NOT EXISTS password_reset_tokens (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user ON password_reset_tokens(user_id);
      CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_hash ON password_reset_tokens(token_hash);
    `,
  },
];

export function runMigrations(db: DbAdapter): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db.all<{ version: number }>('SELECT version FROM schema_migrations');
  const applied = new Set(appliedRows.map((row) => row.version));

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) {
      continue;
    }

    db.transaction(() => {
      db.exec(migration.up);
      db.run(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
        [migration.version, migration.name, new Date().toISOString()]
      );
    });
  }
}

export function bumpSyncVersion(db: DbAdapter): number {
  const now = new Date().toISOString();
  db.run('UPDATE sync_state SET version = version + 1, updated_at = ? WHERE id = 1', [now]);
  const row = db.get<{ version: number }>('SELECT version FROM sync_state WHERE id = 1');
  return row?.version ?? 1;
}
