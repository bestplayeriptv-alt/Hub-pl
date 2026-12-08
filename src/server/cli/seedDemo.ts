import 'dotenv/config';
import { loadConfig } from '../config/env.ts';
import { createDatabaseAdapter } from '../db/adapter.ts';
import { runMigrations } from '../db/migrations.ts';
import { seedDemoCatalog } from '../db/seed.ts';

function main() {
  const config = loadConfig();
  const db = createDatabaseAdapter(config.databaseDialect, config.sqlitePath);
  try {
    runMigrations(db);
    seedDemoCatalog(db);
    const counts = db.get<{ categories: number; platforms: number }>(
      'SELECT (SELECT COUNT(*) FROM categories WHERE is_demo = 1) AS categories, (SELECT COUNT(*) FROM platforms WHERE is_demo = 1) AS platforms'
    );
    console.log(
      `[seed:demo] Catálogo demonstrativo pronto (${counts?.categories ?? 0} categorias e ${
        counts?.platforms ?? 0
      } plataformas marcadas como demonstrativas e editáveis).`
    );
  } finally {
    db.close();
  }
}

main();
