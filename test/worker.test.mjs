import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker from '../src/index.mjs';

const env = {
  ADMIN_EMAIL: 'admin@example.ga',
  ADMIN_INITIAL_PASSWORD: 'Initial-Admin-Password-2027',
  SESSION_SECRET: 'test-session-secret-at-least-32-characters',
  SUPABASE_URL: 'https://project.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key'
};

function mockSupabase(t) {
  const tables = { users: [], records: [] };
  t.mock.method(globalThis, 'fetch', async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input.href);
    const table = url.pathname.split('/').at(-1);
    const rows = tables[table];
    assert.ok(rows, `Unexpected table ${table}`);
    const method = init.method || (input instanceof Request ? input.method : 'GET');
    const bodyText = init.body || (input instanceof Request ? await input.text() : '');
    if (method === 'POST') {
      const body = JSON.parse(bodyText);
      if (table === 'users') {
        const existingIndex = rows.findIndex(row => row.email === body.email);
        if (existingIndex >= 0) rows[existingIndex] = { ...rows[existingIndex], ...body };
        else rows.push(body);
      } else {
        rows.push({ id: '00000000-0000-4000-8000-000000000001', created_at: '2027-01-01T00:00:00.000Z', ...body });
      }
      return Response.json([rows.at(-1)]);
    }
    if (method === 'PATCH') {
      const id = url.searchParams.get('id')?.slice(3);
      const row = rows.find(item => item.id === id);
      if (!row) return Response.json([]);
      Object.assign(row, JSON.parse(bodyText));
      return Response.json([row]);
    }
    let result = rows;
    const email = url.searchParams.get('email');
    if (email?.startsWith('eq.')) result = result.filter(row => row.email === email.slice(3));
    return Response.json(result);
  });
  return tables;
}

const request = (path, method = 'GET', body, headers = {}) =>
  new Request(`https://census.example.ga${path}`, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body && JSON.stringify(body)
  });

test('serves the original app through the Workers assets binding', async () => {
  const response = await worker.fetch(request('/'), {
    ASSETS: {
      fetch: async assetRequest => {
        const path = new URL(assetRequest.url).pathname;
        const file = path === '/' ? 'index.html' : path.slice(1);
        const content = await readFile(new URL(`../public/${file}`, import.meta.url), 'utf8');
        return new Response(content, { headers: { 'Content-Type': 'text/html' } });
      }
    }
  });
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /id="loginForm"/);
  assert.match(html, /app\.js/);
  assert.equal(response.headers.get('X-Frame-Options'), 'DENY');
  assert.match(response.headers.get('Content-Security-Policy'), /script-src 'self'/);

  const script = await worker.fetch(request('/app.js'), {
    ASSETS: {
      fetch: async () => new Response(await readFile(new URL('../public/app.js', import.meta.url), 'utf8'))
    }
  });
  assert.match(await script.text(), /\/api\/login/);
});

test('seeds an administrator once, forces a password change, and stores records in Supabase', async t => {
  const tables = mockSupabase(t);
  const login = await worker.fetch(request('/api/login', 'POST', {
    email: env.ADMIN_EMAIL,
    password: env.ADMIN_INITIAL_PASSWORD
  }), env);
  assert.equal(login.status, 200);
  assert.equal((await login.json()).mustChange, true);
  assert.equal(tables.users.length, 1);
  assert.match(tables.users[0].password_hash, /^pbkdf2_sha256\$/);
  const session = login.headers.get('Set-Cookie').split(';')[0];

  const passwordChange = await worker.fetch(request('/api/password', 'POST', { password: 'New-Strong-Password-2027' }, {
    Cookie: session
  }), env);
  assert.equal(passwordChange.status, 200);
  assert.equal((await passwordChange.json()).mustChange, false);

  const create = await worker.fetch(request('/api/records', 'POST', {
    type: 'menage', status: 'complet', data: { nom: 'Test' }
  }, { Cookie: passwordChange.headers.get('Set-Cookie').split(';')[0] }), env);
  assert.equal(create.status, 201);
  assert.equal(tables.records.length, 1);
  assert.equal(tables.records[0].data.nom, 'Test');

  const staticError = await worker.fetch(request('/api/records', 'GET', undefined, {
    Cookie: passwordChange.headers.get('Set-Cookie').split(';')[0]
  }), env);
  assert.equal(staticError.status, 200);
  assert.deepEqual(await staticError.json(), tables.records);
});

test('rejects cross-origin writes and invalid records', async t => {
  mockSupabase(t);
  const login = await worker.fetch(request('/api/login', 'POST', {
    email: env.ADMIN_EMAIL,
    password: env.ADMIN_INITIAL_PASSWORD
  }), env);
  const cookie = login.headers.get('Set-Cookie').split(';')[0];
  const originCheck = await worker.fetch(request('/api/logout', 'POST', {}, {
    Cookie: cookie,
    Origin: 'https://attacker.example'
  }), env);
  assert.equal(originCheck.status, 403);

  const change = await worker.fetch(request('/api/password', 'POST', { password: 'Changed-Password-2027' }, {
    Cookie: cookie
  }), env);
  const invalidRecord = await worker.fetch(request('/api/records', 'POST', {
    type: 'unknown', status: 'complet', data: {}
  }, { Cookie: change.headers.get('Set-Cookie').split(';')[0] }), env);
  assert.equal(invalidRecord.status, 400);
});

test('does not accept legacy scrypt hashes on Workers', async t => {
  const tables = mockSupabase(t);
  tables.users.push({
    email: env.ADMIN_EMAIL,
    password_hash: 'legacy-scrypt-salt:legacy-scrypt-hash',
    role: 'admin',
    must_change: false
  });
  const response = await worker.fetch(request('/api/login', 'POST', {
    email: env.ADMIN_EMAIL,
    password: 'some-password'
  }), env);
  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /Migration du mot de passe requise/);
});

test('allows a legacy account that is still required to change its default password', async t => {
  const tables = mockSupabase(t);
  tables.users.push({
    email: env.ADMIN_EMAIL,
    password_hash: 'legacy-scrypt-salt:legacy-scrypt-hash',
    role: 'admin',
    must_change: true
  });
  const login = await worker.fetch(request('/api/login', 'POST', {
    email: env.ADMIN_EMAIL,
    password: '0000000000'
  }), env);
  assert.equal(login.status, 200);
  const change = await worker.fetch(request('/api/password', 'POST', { password: 'Migrated-Password-2027' }, {
    Cookie: login.headers.get('Set-Cookie').split(';')[0]
  }), env);
  assert.equal(change.status, 200);
  assert.match(tables.users[0].password_hash, /^pbkdf2_sha256\$/);
});

test('limits repeated login attempts from one client address', async t => {
  mockSupabase(t);
  const headers = { 'CF-Connecting-IP': '192.0.2.50' };
  for (let index = 0; index < 8; index++) {
    const response = await worker.fetch(request('/api/login', 'POST', {
      email: 'unknown@example.ga',
      password: 'not-the-password'
    }, headers), env);
    assert.equal(response.status, 401);
  }
  const blocked = await worker.fetch(request('/api/login', 'POST', {
    email: 'unknown@example.ga',
    password: 'not-the-password'
  }, headers), env);
  assert.equal(blocked.status, 429);
});
