import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

export type SqlParam = SQLInputValue;

export interface RunResult {
  changes: number | bigint;
  lastInsertRowid: number | bigint;
}

export interface DbAdapter {
  readonly dialect: 'sqlite' | 'postgres';
  exec(sql: string): void;
  get<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): T | undefined;
  all<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): T[];
  run(sql: string, params?: SqlParam[]): RunResult;
  transaction<T>(fn: () => T): T;
  close(): void;
}

export class SqliteAdapter implements DbAdapter {
  readonly dialect = 'sqlite' as const;
  private readonly db: DatabaseSync;

  constructor(filePath: string) {
    if (filePath !== ':memory:') {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
    }
    this.db = new DatabaseSync(filePath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  get<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): T | undefined {
    const stmt = this.db.prepare(sql);
    return stmt.get(...params) as T | undefined;
  }

  all<T = Record<string, unknown>>(sql: string, params: SqlParam[] = []): T[] {
    const stmt = this.db.prepare(sql);
    return stmt.all(...params) as T[];
  }

  run(sql: string, params: SqlParam[] = []): RunResult {
    const stmt = this.db.prepare(sql);
    const result = stmt.run(...params);
    return {
      changes: result.changes,
      lastInsertRowid: result.lastInsertRowid,
    };
  }

  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const value = fn();
      this.db.exec('COMMIT;');
      return value;
    } catch (error) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {
        // ignore rollback error when connection is already aborted
      }
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }
}

export function createDatabaseAdapter(dialect: 'sqlite' | 'postgres', sqlitePath: string): DbAdapter {
  if (dialect === 'postgres') {
    throw new Error(
      'Adaptador PostgreSQL preparado na interface DbAdapter, mas requer instalação e configuração do driver pg na etapa de migração.'
    );
  }
  return new SqliteAdapter(sqlitePath);
}
