// An independent HTTP client for the shared service contract. All test
// instances are short-lived loopback instances of the Worker or Rust server.
export class Client {
  constructor(profile, url = profile.url) {
    this.profile = profile;
    this.url = url;
    if (!/^https?:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(url)) throw Error('Loopback only');
  }
  async request(path, body) {
    const res = await fetch(this.url + path, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: 'Bearer ' + this.profile.token, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    });
    const data = await res.json();
    if (!res.ok) throw Object.assign(Error(data.error || res.statusText), { status: res.status });
    return data;
  }
  me() {
    return this.request('/api/me');
  }
  get(id) {
    return this.request('/api/tickets/' + id);
  }
  admin(action, b = {}) {
    return this.request('/api/admin', { action, ...b });
  }
  list(query = {}) {
    const values = Object.entries(query)
      .filter(([, v]) => v !== undefined && v !== '')
      .flatMap(([k, v]) => [v].flat().map((x) => [k, x]));
    return this.request('/api/tickets?' + new URLSearchParams(values));
  }
  async create(params) {
    return (await this.request('/api/tickets', params)).ticket;
  }
  async change(t, action, params = {}) {
    return (await this.request('/api/tickets/' + t.id + '/' + action, { ...params, rev: t.rev })).ticket;
  }
}
