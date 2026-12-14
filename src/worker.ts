import { serve } from './core/api.js';
import type { Scalar, Store, Stmt } from './core/foundation.js';
type Result<T> = { results: T[]; meta: { changes: number } };
interface Statement {
  bind: (...args: Scalar[]) => Statement;
  all: <T>() => Promise<Result<T>>;
}
interface Bindings {
  DB: {
    prepare: (sql: string) => Statement;
    batch: (statements: Statement[]) => Promise<Result<unknown>[]>;
  };
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  RELAIS_BOOTSTRAP?: string;
}
export default {
  async fetch(req: Request, env: Bindings) {
    const prepare = (sql: string, args: Scalar[]) =>
      args.length ? env.DB.prepare(sql).bind(...args) : env.DB.prepare(sql);
    const db: Store = {
      async all<T>(sql: string, ...args: Scalar[]) {
        return (await prepare(sql, args).all<T>()).results;
      },
      async batch(statements: Stmt[]) {
        return (await env.DB.batch(statements.map(([sql, ...args]) => prepare(sql, args)))).map(
          (r) => r.meta.changes,
        );
      },
    };
    return serve(req, { db, bootstrap: env.RELAIS_BOOTSTRAP, assets: (req) => env.ASSETS.fetch(req) });
  },
};
