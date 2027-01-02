const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { pathToFileURL } = require('node:url');

class MemoryD1 {
  users = new Map();
  attempts = new Map();

  prepare(query) {
    const db = this;
    let values = [];
    const normalized = query.trim().replace(/\s+/g, ' ');
    return {
      bind(...params) {
        values = params;
        return this;
      },
      async first() {
        if (normalized.startsWith('SELECT email FROM users')) {
          const user = db.users.get(values[0]);
          return user ? { email: user.email } : null;
        }
        if (normalized.startsWith('SELECT * FROM users')) return db.users.get(values[0]) || null;
        if (normalized.startsWith('SELECT attempts FROM login_attempts')) {
          const attempts = db.attempts.get(values[0]);
          return attempts ? { attempts: attempts.attempts } : null;
        }
        throw new Error(`Unexpected D1 query: ${normalized}`);
      },
      async run() {
        if (normalized.startsWith('INSERT OR IGNORE INTO users')) {
          const [email, password_hash] = values;
          if (!db.users.has(email))
            db.users.set(email, { email, password_hash, role: 'admin', province: null, must_change: 1 });
          return;
        }
        if (normalized.startsWith('INSERT OR IGNORE INTO login_attempts')) {
          const [ip, window_started] = values;
          if (!db.attempts.has(ip)) db.attempts.set(ip, { window_started, attempts: 0 });
          return;
        }
        if (normalized.startsWith('UPDATE login_attempts')) {
          const [cutoff, , now, ip] = values;
          const attempt = db.attempts.get(ip);
          if (attempt.window_started <= cutoff) {
            attempt.window_started = now;
            attempt.attempts = 1;
          } else {
            attempt.attempts++;
          }
          return;
        }
        if (normalized.startsWith('DELETE FROM login_attempts')) {
          db.attempts.delete(values[0]);
          return;
        }
        throw new Error(`Unexpected D1 mutation: ${normalized}`);
      }
    };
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

test('Pages Function logs in through D1 and signs a session with Worker APIs', async () => {
  const { onRequest } = await loadPagesFunction();
  const missingConfig = await onRequest({
    request: new Request('https://census.example/api/me'),
    env: {}
  });
  assert.equal(missingConfig.status, 503);
  assert.match((await missingConfig.json()).error, /Configuration Cloudflare/);

  const env = { DB: new MemoryD1(), SESSION_SECRET: 'test-only-session-secret' };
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
});
