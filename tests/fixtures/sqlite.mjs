// Test-only adapter for running the Worker contract without Wrangler.
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
export class LocalStore {
  constructor(name) {
    if (name !== ':memory:') throw Error('Use an in-memory fixture');
    this.sql = new DatabaseSync(name);
    this.sql.exec('PRAGMA foreign_keys=ON;');
    const folder = new URL('../../migrations/', import.meta.url);
    for (const file of readdirSync(folder)
      .filter((f) => f.endsWith('.sql'))
      .sort()) {
      this.sql.exec(readFileSync(new URL(file, folder), 'utf8'));
    }
  }
  async all(sql, ...args) {
    return this.sql.prepare(sql).all(...args);
  }
  async batch(rows) {
    this.sql.exec('BEGIN IMMEDIATE');
    try {
      const changed = rows.map(([sql, ...args]) => Number(this.sql.prepare(sql).run(...args).changes));
      this.sql.exec('COMMIT');
      return changed;
    } catch (e) {
      this.sql.exec('ROLLBACK');
      throw e;
    }
  }
  close() {
    this.sql.close();
  }
}
