import { today } from '../clock.mjs';
import { ToolshedError } from '../errors.mjs';
import { loadState, saveState } from '../store.mjs';
import { readJsonBody, sendError, sendJson } from './respond.mjs';
import { createRouter } from './router.mjs';
import { registerRoutes } from './routes.mjs';

// Builds the request listener. One request is one unit of work: the data file
// is loaded, the handler runs on that copy, and the copy is written back only
// if the handler changed it and did not refuse.

export function createApp({ dataFile, config, env = process.env, log = console.error }) {
  const router = createRouter();
  registerRoutes(router);

  return async function handle(request, response) {
    try {
      const url = new URL(request.url, 'http://toolshed.invalid');
      const { handler, params } = router.match(request.method, url.pathname);
      const body = request.method === 'POST' ? await readJsonBody(request) : undefined;
      const ctx = {
        state: loadState(dataFile),
        config,
        today: today(env),
        params,
        query: url.searchParams,
        body,
        changed: false,
      };
      const result = handler(ctx);
      if (ctx.changed) saveState(dataFile, ctx.state);
      sendJson(response, result.status, result.body);
    } catch (error) {
      if (!(error instanceof ToolshedError)) log(error);
      sendError(response, error);
    }
  };
}
