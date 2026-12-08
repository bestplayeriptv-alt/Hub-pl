import 'dotenv/config';
import { loadConfig } from '../config/env.ts';
import { createDatabaseAdapter } from '../db/adapter.ts';
import { runMigrations } from '../db/migrations.ts';

function main() {
  const config = loadConfig();
  const db = createDatabaseAdapter(config.databaseDialect, config.sqlitePath);
  try {
    runMigrations(db);
    const applied = db.all<{ version: number; name: string }>(
      'SELECT version, name FROM schema_migrations ORDER BY version ASC'
    );
    console.log(
      `[migrate] Banco (${config.databaseDialect}) atualizado com sucesso. Migrações aplicadas: ${applied
        .map((m) => `${m.version}:${m.name}`)
        .join(', ')}`
    );
  } finally {
    db.close();
  }
}

main();
