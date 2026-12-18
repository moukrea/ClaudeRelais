import { ToolshedError } from '../errors.mjs';

// A very small router: exact paths with ":name" segments, one handler per
// method and path. Enough for a JSON API of this size.

function escapeSegment(segment) {
  return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compile(pattern) {
  const names = [];
  const source = pattern
    .split('/')
    .map((segment) => {
      if (!segment.startsWith(':')) return escapeSegment(segment);
      names.push(segment.slice(1));
      return '([^/]+)';
    })
    .join('/');
  return { regex: new RegExp(`^${source}$`), names };
}

export function createRouter() {
  const routes = [];

  function add(method, pattern, handler) {
    routes.push({ method, pattern, handler, ...compile(pattern) });
  }

  // Returns { handler, params }, or throws not_found / method_not_allowed.
  function match(method, pathname) {
    let pathExists = false;
    for (const route of routes) {
      const found = route.regex.exec(pathname);
      if (found === null) continue;
      pathExists = true;
      if (route.method !== method) continue;
      const params = {};
      route.names.forEach((name, index) => {
        params[name] = decodeURIComponent(found[index + 1]);
      });
      return { handler: route.handler, params };
    }
    if (pathExists) {
      throw new ToolshedError(405, 'method_not_allowed', `${method} is not allowed on ${pathname}`);
    }
    throw new ToolshedError(404, 'not_found', `No route for ${method} ${pathname}`);
  }

  return {
    get: (pattern, handler) => add('GET', pattern, handler),
    post: (pattern, handler) => add('POST', pattern, handler),
    match,
    list: () => routes.map((route) => `${route.method} ${route.pattern}`),
  };
}
