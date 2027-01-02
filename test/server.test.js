const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');

test('API enforces authentication, account scopes and private local storage', async t => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'census-gabon-'));
  const server = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: {
      ...process.env,
      ADMIN_EMAIL: 'admin@example.test',
      DATA_DIR: dataDir,
      DB_DRIVER: 'local',
      PORT: '0',
      SESSION_SECRET: 'test-only-session-secret'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stderr = '';
  server.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  let resolvePort;
  let rejectReady;
  const ready = new Promise((resolve, reject) => {
    resolvePort = resolve;
    rejectReady = reject;
  });
  let startupOutput = '';
  server.stdout.setEncoding('utf8').on('data', chunk => {
    startupOutput += chunk;
    const match = startupOutput.match(/http:\/\/localhost:(\d+)/);
    if (match) resolvePort(Number(match[1]));
  });
  server.once('error', rejectReady);
  server.once('exit', code => rejectReady(new Error(`Server stopped (${code}): ${stderr}`)));

  t.after(async () => {
    if (server.exitCode === null) {
      const exited = once(server, 'exit');
      server.kill();
      await exited;
    }
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  const timeout = setTimeout(() => rejectReady(new Error(`Server startup timed out: ${stderr}`)), 10000);
  timeout.unref();
  const port = await ready;
  clearTimeout(timeout);
  const base = `http://127.0.0.1:${port}`;

  async function request(url, { method = 'GET', body, cookie } = {}) {
    const response = await fetch(base + url, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(cookie ? { Cookie: cookie } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const data = response.headers.get('content-type')?.includes('application/json')
      ? await response.json()
      : await response.text();
    return {
      response,
      data,
      cookie: response.headers.get('set-cookie')?.split(';')[0] || cookie
    };
  }

  async function login(email, password = '0000000000') {
    const result = await request('/api/login', { method: 'POST', body: { email, password } });
    assert.equal(result.response.status, 200);
    assert.match(result.response.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
    return result.cookie;
  }

  const page = await request('/');
  assert.equal(page.response.status, 200);
  assert.match(page.response.headers.get('content-security-policy'), /default-src 'self'/);

  let admin = await login('admin@example.test');
  assert.equal((await request('/api/records', { cookie: admin })).response.status, 403);
  const updatedAdmin = await request('/api/password', {
    method: 'POST',
    cookie: admin,
    body: { password: 'AdminPassword2027!' }
  });
  assert.equal(updatedAdmin.response.status, 200);
  admin = updatedAdmin.cookie;
  assert.equal((await request('/api/me', { cookie: admin })).data.mustChange, false);

  for (const email of ['agent-a@example.test', 'agent-b@example.test']) {
    const created = await request('/api/users', {
      method: 'POST',
      cookie: admin,
      body: { email, role: 'agent', province: 'estuaire' }
    });
    assert.equal(created.response.status, 201);
  }
  assert.equal((await request('/api/users', { cookie: admin })).data.length, 3);
  const nationalRecord = await request('/api/records', {
    method: 'POST',
    cookie: admin,
    body: {
      type: 'menage',
      status: 'complet',
      data: { nom: 'Fiche nationale', zone: 'SD-001', notes: '', gps: '0.39, 9.45' }
    }
  });
  assert.equal(nationalRecord.data.province, 'estuaire');
  assert.equal((await request('/api/records', {
    method: 'POST',
    cookie: admin,
    body: { type: 'menage', status: 'complet', data: { gps: 'invalide' } }
  })).response.status, 400);

  async function activateAgent(email) {
    let cookie = await login(email);
    const changed = await request('/api/password', {
      method: 'POST',
      cookie,
      body: { password: 'AgentPassword2027!' }
    });
    assert.equal(changed.response.status, 200);
    cookie = changed.cookie;
    return cookie;
  }

  const agentA = await activateAgent('agent-a@example.test');
  const agentB = await activateAgent('agent-b@example.test');
  assert.equal((await request('/api/users', { cookie: agentA })).response.status, 403);

  async function createRecord(cookie, name) {
    const result = await request('/api/records', {
      method: 'POST',
      cookie,
      body: {
        type: 'menage',
        status: 'en_pause',
        data: { nom: name, zone: 'SD-001', notes: '', gps: null }
      }
    });
    assert.equal(result.response.status, 201);
    return result.data;
  }

  const recordA = await createRecord(agentA, 'Fiche A');
  const recordB = await createRecord(agentB, 'Fiche B');
  assert.deepEqual((await request('/api/records', { cookie: agentA })).data.map(r => r.id), [recordA.id]);
  assert.equal((await request('/api/records', {
    method: 'POST',
    cookie: agentA,
    body: {
      type: 'menage',
      status: 'complet',
      data: { nom: 'Hors province', zone: 'SD-002', gps: '-1.5, 13.5' }
    }
  })).response.status, 403);
  assert.equal((await request(`/api/records/${recordB.id}`, {
    method: 'PATCH',
    cookie: agentA,
    body: { status: 'complet' }
  })).response.status, 404);
  assert.equal((await request('/api/records', {
    method: 'POST',
    cookie: agentA,
    body: { type: 'menage', status: 'valide', data: { nom: 'Fiche C' } }
  })).response.status, 403);
  assert.equal((await request(`/api/records/${recordA.id}`, {
    method: 'PATCH',
    cookie: agentA,
    body: { status: 'valide' }
  })).response.status, 403);
  assert.equal((await request(`/api/records/${recordA.id}`, {
    method: 'PATCH',
    cookie: agentA,
    body: { status: 'complet' }
  })).response.status, 200);

  const recordsFile = await fs.stat(path.join(dataDir, 'records.json'));
  assert.equal(recordsFile.mode & 0o777, 0o600);

  const malformed = await fetch(base + '/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{'
  });
  assert.equal(malformed.status, 400);
  const oversized = await fetch(base + '/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'x'.repeat(100001) })
  });
  assert.equal(oversized.status, 413);
});
