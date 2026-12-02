import { DatabaseSync, SQLInputValue, StatementResultingChanges } from 'node:sqlite';
import path from 'path';
import fs from 'fs';
import { runMigrations } from './schema';

export interface DbTransaction<T> {
  (): T;
  immediate(): T;
}

export interface TypedStatement {
  get(...params: unknown[]): any;
  all(...params: unknown[]): any[];
  run(...params: unknown[]): StatementResultingChanges;
}

export class DbClient {
  private raw: DatabaseSync;

  constructor(filename: string) {
    this.raw = new DatabaseSync(filename);
  }

  public exec(sql: string): void {
    this.raw.exec(sql);
  }

  public pragma(statement: string): void {
    this.raw.exec(`PRAGMA ${statement};`);
  }

  public prepare(sql: string): TypedStatement {
    const stmt = this.raw.prepare(sql);
    return {
      get: (...params: unknown[]) => stmt.get(...(params as SQLInputValue[])),
      all: (...params: unknown[]) => stmt.all(...(params as SQLInputValue[])),
      run: (...params: unknown[]) => stmt.run(...(params as SQLInputValue[])),
    };
  }

  public transaction<T>(fn: () => T): DbTransaction<T> {
    const runTx = (beginSql: string): T => {
      this.raw.exec(beginSql);
      try {
        const result = fn();
        this.raw.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          this.raw.exec('ROLLBACK');
        } catch {
          // ignore rollback error if already rolled back
        }
        throw err;
      }
    };

    const wrapper = (() => runTx('BEGIN')) as DbTransaction<T>;
    wrapper.immediate = () => runTx('BEGIN IMMEDIATE');
    return wrapper;
  }

  public close(): void {
    this.raw.close();
  }
}

let dbInstance: DbClient | null = null;

export function getDb(dbPath?: string): DbClient {
  if (dbInstance && !dbPath) {
    return dbInstance;
  }

  const resolvedPath =
    dbPath ||
    process.env.AGENTQUOTA_DB_PATH ||
    (process.env.VERCEL
      ? path.join('/tmp', 'agentquota.db')
      : path.join(__dirname, '..', '..', 'data', 'agentquota.db'));

  if (resolvedPath !== ':memory:') {
    const dir = path.dirname(resolvedPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new DbClient(resolvedPath);
  runMigrations(db);

  if (!dbPath) {
    dbInstance = db;
  }
  return db;
}

export function createTestDb(): DbClient {
  const db = new DbClient(':memory:');
  runMigrations(db);
  return db;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
