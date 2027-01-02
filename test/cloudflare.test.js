const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { pathToFileURL } = require('node:url');

class MemorySupabase {
  users = new Map();
  attempts = new Map();

  async fetch(input, init = {}) {
    const url = new URL(input);
    const resource = url.pathname.replace('/rest/v1/', '');
    const method = init.method || 'GET';
    const respond = (data, status = 200) => new Response(
      status === 204 ? null : JSON.stringify(data),
      { status, headers: { 'Content-Type': 'application/json' } }
    );

    if (resource === 'users') {
      const emailFilter = url.searchParams.get('email');
      const email = emailFilter?.startsWith('eq.') ? emailFilter.slice(3) : null;
      if (method === 'GET') return respond(email ? [this.users.get(email)].filter(Boolean) : [...this.users.values()]);
      if (method === 'POST') {
        const user = await new Response(init.body).json();
        if (this.users.has(user.email)) return respond({ message: 'duplicate key' }, 409);
        this.users.set(user.email, user);
        return respond([user]);
      }
      if (method === 'PATCH') {
        const user = this.users.get(email);
        if (!user) return respond([]);
        Object.assign(user, await new Response(init.body).json());
        return respond([user]);
      }
    }

    if (resource === 'rpc/census_allow_login') {
      const { p_ip, p_now, p_cutoff, p_max_attempts } = await new Response(init.body).json();
      const attempt = this.attempts.get(p_ip);
      if (!attempt || attempt.window_started <= p_cutoff)
        this.attempts.set(p_ip, { window_started: p_now, attempts: 1 });
      else
        attempt.attempts++;
      return respond(this.attempts.get(p_ip).attempts <= p_max_attempts);
    }

    if (resource === 'login_attempts' && method === 'DELETE') {
      const ipFilter = url.searchParams.get('ip');
      if (ipFilter?.startsWith('eq.')) this.attempts.delete(ipFilter.slice(3));
      return respond(null, 204);
    }

    throw new Error(`Unexpected Supabase request: ${method} ${resource}`);
  }
}

async function loadPagesFunction() {
  const source = await fs.readFile(path.join(__dirname, '../functions/api/[[path]].js'), 'utf8');
  const geoData = require('../public/data/gabon.json');
  const geometryUrl = pathToFileURL(path.join(__dirname, '../public/js/geometry.js')).href;
  const adaptedSource = source
    .replace("import GEO_DATA from '../../public/data/gabon.json';", `const GEO_DATA = ${JSON.stringify(geoData)};`)
    .replace("import Geo from '../../public/js/geometry.js';", `import Geo from '${geometryUrl}';`);
  assert.notEqual(adaptedSource, source);
  return import(`data:text/javascript;base64,${Buffer.from(adaptedSource).toString('base64')}`);
}

test('Pages Function logs in through Supabase and signs a session with Worker APIs', async () => {
  const { onRequest } = await loadPagesFunction();
  const missingConfig = await onRequest({
    request: new Request('https://census.example/api/me'),
    env: {}
  });
  assert.equal(missingConfig.status, 503);
  assert.match((await missingConfig.json()).error, /Configuration Cloudflare/);

  const originalFetch = global.fetch;
  const supabase = new MemorySupabase();
  global.fetch = supabase.fetch.bind(supabase);
  try {
    const env = {
      SUPABASE_URL: 'https://supabase.example',
      SUPABASE_KEY: 'test-service-key',
      SESSION_SECRET: 'test-only-session-secret'
    };
    const login = await onRequest({
      request: new Request('https://census.example/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'programmeur241@gmail.com', password: '0000000000' })
      }),
      env
    });
    assert.equal(login.status, 200);
    assert.equal((await login.json()).mustChange, true);
    const cookie = login.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly; SameSite=Strict; Path=\/;.*Secure/);

    const profile = await onRequest({
      request: new Request('https://census.example/api/me', {
        headers: { Cookie: cookie.split(';')[0] }
      }),
      env
    });
    assert.equal(profile.status, 200);
    assert.equal((await profile.json()).email, 'programmeur241@gmail.com');
  } finally {
    global.fetch = originalFetch;
  }
});
