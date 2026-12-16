import { serve } from './core/api.js';
import { Fault, json, type Scalar, type Store, type Stmt } from './core/foundation.js';
import { broadcasts, liveCursors, liveIdentity, changesTickets, type Listener } from './core/live.js';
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
  LIVE?: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(request: Request): Promise<Response> };
  };
  RELAIS_BOOTSTRAP?: string;
  /** "1" keeps browser sessions from deciding anything. */
  RELAIS_READ_ONLY?: string;
}
function store(env: Bindings): Store {
  const prepare = (sql: string, args: Scalar[]) =>
    args.length ? env.DB.prepare(sql).bind(...args) : env.DB.prepare(sql);
  return {
    async all<T>(sql: string, ...args: Scalar[]) {
      return (await prepare(sql, args).all<T>()).results;
    },
    async batch(statements: Stmt[]) {
      return (await env.DB.batch(statements.map(([sql, ...args]) => prepare(sql, args)))).map(
        (r) => r.meta.changes,
      );
    },
  };
}

type LiveSocket = WebSocket & {
  serializeAttachment(value: Listener): void;
  deserializeAttachment(): Listener;
};
declare const WebSocketPair: new () => { 0: WebSocket; 1: LiveSocket };
interface Context {
  acceptWebSocket(socket: LiveSocket): void;
  getWebSockets(): LiveSocket[];
}

// One namespace per installed Worker. Hibernating sockets hold only a
// credential ID and a change digest. D1 remains authoritative after a wake.
export class RelaisEvents {
  private db: Store;
  private changed: () => Promise<void>;
  constructor(
    private state: Context,
    env: Bindings,
  ) {
    this.db = store(env);
    this.changed = broadcasts(this.db, () =>
      this.state.getWebSockets().map((socket) => ({
        read: () => socket.deserializeAttachment(),
        store: (data) => socket.serializeAttachment(data),
        emit: (message) => socket.send(message),
        close: (code) => socket.close(code),
      })),
    );
  }
  async fetch(req: Request) {
    if (req.method === 'POST') {
      await this.changed();
      return new Response(null, { status: 204 });
    }
    const device = req.headers.get('x-relais-device');
    if (!device || req.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return new Response(null, { status: 400 });
    const cursor = (await liveCursors(this.db, [device])).get(device);
    if (!cursor) return new Response(null, { status: 401 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ device, cursor });
    server.send('ready');
    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }
  webSocketMessage(socket: LiveSocket) {
    socket.close(1008, 'Receive only');
  }
  webSocketClose(socket: LiveSocket) {
    try {
      socket.close(1000);
    } catch {}
  }
  webSocketError(socket: LiveSocket) {
    try {
      socket.close(1011);
    } catch {}
  }
}

function hub(env: Bindings) {
  return env.LIVE!.get(env.LIVE!.idFromName('activity'));
}
export default {
  async fetch(req: Request, env: Bindings, ctx?: { waitUntil(task: Promise<unknown>): void }) {
    const db = store(env);
    if (new URL(req.url).pathname === '/api/live') {
      if (!env.LIVE) return json({ error: 'Events unavailable' }, 503);
      if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
        return json({ error: 'Upgrade required' }, 426);
      try {
        const device = await liveIdentity(db, req);
        // Never forward the browser cookie or CLI token to the Durable Object.
        return await hub(env).fetch(
          new Request('https://events.internal/subscribe', {
            headers: { Upgrade: 'websocket', 'x-relais-device': device },
          }),
        );
      } catch (e) {
        return json({ error: 'Event stream unavailable' }, e instanceof Fault ? e.status : 503);
      }
    }
    const response = await serve(req, {
      db,
      bootstrap: env.RELAIS_BOOTSTRAP,
      readOnly: env.RELAIS_READ_ONLY === '1',
      assets: (req) => env.ASSETS.fetch(req),
    });
    if (response.ok && env.LIVE && changesTickets(req)) {
      // Never return a failed write to the user after D1 has committed.
      const signal = async () => {
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const res = await hub(env).fetch(
              new Request('https://events.internal/change', { method: 'POST' }),
            );
            if (res.ok) return;
          } catch {}
        }
        console.error('Event stream unavailable after commit');
      };
      if (ctx) ctx.waitUntil(signal());
      else await signal();
    }
    return response;
  },
};
