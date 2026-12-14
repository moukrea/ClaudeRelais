import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Scalar, Store, Stmt } from '../core/foundation.js';
export const installDir = fileURLToPath(new URL('../../', import.meta.url));
export class LocalStore implements Store {
  readonly sql: DatabaseSync;
  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.sql = new DatabaseSync(path);
    this.sql.exec('PRAGMA busy_timeout=10000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
    this.sql.exec('CREATE TABLE IF NOT EXISTS applied (file TEXT PRIMARY KEY NOT NULL);');
    const folder = join(installDir, 'migrations');
    for (const file of readdirSync(folder)
      .filter((f) => f.endsWith('.sql'))
      .sort()) {
      if (this.sql.prepare('SELECT 1 FROM applied WHERE file=?').get(file)) continue;
      this.transaction(() => {
        if (this.sql.prepare('SELECT 1 FROM applied WHERE file=?').get(file)) return;
        this.sql.exec(readFileSync(join(folder, file), 'utf8'));
        this.sql.prepare('INSERT INTO applied VALUES(?)').run(file);
      });
    }
  }
  private transaction<T>(fn: () => T) {
    this.sql.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.sql.exec('COMMIT');
      return result;
    } catch (e) {
      this.sql.exec('ROLLBACK');
      throw e;
    }
  }
  async all<T>(sql: string, ...args: Scalar[]): Promise<T[]> {
    return this.sql.prepare(sql).all(...args) as T[];
  }
  async batch(batch: Stmt[]) {
    return this.transaction(() =>
      batch.map(([sql, ...args]) => Number(this.sql.prepare(sql).run(...args).changes)),
    );
  }
  close() {
    this.sql.close();
  }
}
