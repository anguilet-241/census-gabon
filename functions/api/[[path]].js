import Geo from '../../public/js/geometry.js';

const GEO_DATA = (await import('../../public/data/gabon.json', {
  with: { type: 'json' }
})).default;
const DEFAULT_PASSWORD = '0000000000';
const PASSWORD_ITERATIONS = 210000;
const MAX_BODY_SIZE = 100000;
const SESSION_DURATION = 8 * 60 * 60;
const LOGIN_WINDOW = 15 * 60;
const MAX_LOGIN_ATTEMPTS = 8;
const TYPES = new Set(['menage', 'ilot', 'batiment', 'vehicule', 'signalement', 'cadastre', 'lits', 'zone']);
const STATUSES = new Set(['complet', 'en_pause', 'valide', 'archive', 'ouvert', 'resolu']);
const PROVINCES = new Set(Object.keys(GEO_DATA.provinces));
const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https://server.arcgisonline.com; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
  'Permissions-Policy': 'geolocation=(self)',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY'
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
      ...SECURITY_HEADERS,
      ...headers
    }
  });
}

async function readJson(request) {
  if (!(request.headers.get('content-type') || '').startsWith('application/json'))
    throw new HttpError(415, 'JSON attendu');
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, 'JSON invalide');
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BODY_SIZE) {
      await reader.cancel();
      throw new HttpError(413, 'Requête trop volumineuse');
    }
    chunks.push(value);
  }
  try {
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    const value = JSON.parse(DECODER.decode(bytes));
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error('Objet JSON attendu');
    return value;
  } catch {
    throw new HttpError(400, 'JSON invalide');
  }
}

function bytesToHex(bytes) {
  return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(value) {
  if (!/^(?:[0-9a-f]{2})+$/i.test(value)) return null;
  return Uint8Array.from(value.match(/.{2}/g), pair => parseInt(pair, 16));
}

function base64Url(value) {
  const bytes = ENCODER.encode(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
  const binary = atob(base64);
  return DECODER.decode(Uint8Array.from(binary, character => character.charCodeAt(0)));
}

async function sessionKey(secret) {
  return crypto.subtle.importKey('raw', ENCODER.encode(secret), {
    name: 'HMAC',
    hash: 'SHA-256'
  }, false, ['sign', 'verify']);
}

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', ENCODER.encode(password), 'PBKDF2', false, ['deriveBits']);
  const result = await crypto.subtle.deriveBits({
    name: 'PBKDF2',
    salt,
    iterations: PASSWORD_ITERATIONS,
    hash: 'SHA-256'
  }, key, 256);
  return `pbkdf2_sha256$${PASSWORD_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(result))}`;
}

async function passwordMatches(password, stored) {
  const [algorithm, iterationText, saltHex, hashHex, extra] = String(stored || '').split('$');
  const iterations = Number(iterationText);
  const salt = hexToBytes(saltHex || '');
  const expected = hexToBytes(hashHex || '');
  if (algorithm !== 'pbkdf2_sha256' || extra !== undefined ||
      !Number.isInteger(iterations) || iterations < 100000 || iterations > 500000 ||
      !salt || salt.length !== 16 || !expected || expected.length !== 32) return false;
  const key = await crypto.subtle.importKey('raw', ENCODER.encode(password), 'PBKDF2', false, ['deriveBits']);
  const result = new Uint8Array(await crypto.subtle.deriveBits({
    name: 'PBKDF2',
    salt,
    iterations,
    hash: 'SHA-256'
  }, key, 256));
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= result[i] ^ expected[i];
  return difference === 0;
}

function profile(user) {
  return {
    email: user.email,
    role: user.role,
    province: user.province || null,
    mustChange: Boolean(user.must_change)
  };
}

function cookie(value, request, maxAge) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `session=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;
}

async function setSession(user, request, secret) {
  const encodedEmail = base64Url(user.email);
  const expires = Date.now() + SESSION_DURATION * 1000;
  const payload = `${encodedEmail}.${expires}`;
  const key = await sessionKey(secret);
  const signature = await crypto.subtle.sign('HMAC', key, ENCODER.encode(`${payload}.${user.password_hash}`));
  return cookie(`${payload}.${bytesToHex(new Uint8Array(signature))}`, request, SESSION_DURATION);
}

async function currentUser(request, env) {
  const raw = request.headers.get('cookie') || '';
  const token = raw.split(';').map(part => part.trim()).find(part => part.startsWith('session='))?.slice(8);
  const match = token?.match(/^([\w-]+)\.(\d+)\.([0-9a-f]{64})$/i);
  if (!match || Number(match[2]) <= Date.now()) return null;
  let email;
  try { email = decodeBase64Url(match[1]); }
  catch { return null; }
  const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
  if (!user) return null;
  const signature = hexToBytes(match[3]);
  const key = await sessionKey(env.SESSION_SECRET);
  const valid = await crypto.subtle.verify('HMAC', key, signature,
    ENCODER.encode(`${match[1]}.${match[2]}.${user.password_hash}`));
  return valid ? user : null;
}

async function ensureAdmin(db, address) {
  const email = String(address || 'programmeur241@gmail.com').trim().toLowerCase();
  let user = await db.prepare('SELECT email FROM users WHERE email = ?').bind(email).first();
  if (!user) {
    const passwordHash = await hashPassword(DEFAULT_PASSWORD);
    await db.prepare(`INSERT OR IGNORE INTO users(email,password_hash,role,province,must_change)
      VALUES(?,?,'admin',NULL,1)`).bind(email, passwordHash).run();
    user = await db.prepare('SELECT email FROM users WHERE email = ?').bind(email).first();
  }
  return user;
}

async function allowLogin(db, ip) {
  const now = Math.floor(Date.now() / 1000);
  const cutoff = now - LOGIN_WINDOW;
  await db.prepare('INSERT OR IGNORE INTO login_attempts(ip,window_started,attempts) VALUES(?,?,0)')
    .bind(ip, now).run();
  await db.prepare(`UPDATE login_attempts
    SET attempts = CASE WHEN window_started <= ? THEN 1 ELSE attempts + 1 END,
        window_started = CASE WHEN window_started <= ? THEN ? ELSE window_started END
    WHERE ip = ?`).bind(cutoff, cutoff, now, ip).run();
  const result = await db.prepare('SELECT attempts FROM login_attempts WHERE ip = ?').bind(ip).first();
  return result.attempts <= MAX_LOGIN_ATTEMPTS;
}

function recordFromRow(row) {
  return { ...row, data: JSON.parse(row.data) };
}

async function listRecords(db) {
  const { results } = await db.prepare('SELECT * FROM records ORDER BY created_at DESC, id').all();
  return results.map(recordFromRow);
}

function recordProvince(record) {
  return record.province || (record.type === 'zone' && record.data.province) || null;
}

function visibleTo(user, record) {
  if (user.role === 'admin') return true;
  if (recordProvince(record) !== user.province) return false;
  return user.role === 'administration' || record.type === 'zone' || record.created_by === user.email;
}

function gpsProvince(gps) {
  if (gps == null || gps === '') return null;
  if (typeof gps !== 'string') return undefined;
  const values = gps.split(',').map(value => value.trim());
  if (values.length !== 2 || values.some(value => !value)) return undefined;
  const point = values.map(Number);
  if (!point.every(Number.isFinite) || Math.abs(point[0]) > 90 || Math.abs(point[1]) > 180)
    return undefined;
  return Object.entries(GEO_DATA.provinces)
    .find(([, rings]) => rings.some(ring => Geo.inside(point, ring)))?.[0] || null;
}

async function handleRequest(request, env) {
  const { pathname } = new URL(request.url);
  const { method } = request;
  const db = env.DB;

  if (pathname === '/api/logout' && method === 'POST')
    return json({}, 200, { 'Set-Cookie': cookie('', request, 0) });

  if (pathname === '/api/login' && method === 'POST') {
    await ensureAdmin(db, env.ADMIN_EMAIL);
    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    if (!await allowLogin(db, ip))
      throw new HttpError(429, 'Trop d’essais. Réessayez dans 15 minutes.');
    const { email: rawEmail = '', password = '' } = await readJson(request);
    const email = String(rawEmail).trim().toLowerCase();
    const user = await db.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
    if (!user || !await passwordMatches(String(password), user.password_hash))
      throw new HttpError(401, 'Identifiants incorrects');
    await db.prepare('DELETE FROM login_attempts WHERE ip = ?').bind(ip).run();
    return json(profile(user), 200, { 'Set-Cookie': await setSession(user, request, env.SESSION_SECRET) });
  }

  const user = await currentUser(request, env);
  if (!user) throw new HttpError(401, 'Connexion requise');
  if (pathname === '/api/me' && method === 'GET') return json(profile(user));

  if (pathname === '/api/password' && method === 'POST') {
    const { password = '' } = await readJson(request);
    const value = String(password);
    if (value.length < 10 || value === DEFAULT_PASSWORD || /^(.)\1*$/.test(value))
      throw new HttpError(400, '10 caractères minimum, différent du mot de passe par défaut et non répétitif.');
    const passwordHash = await hashPassword(value);
    await db.prepare('UPDATE users SET password_hash = ?, must_change = 0 WHERE email = ?')
      .bind(passwordHash, user.email).run();
    const updated = { ...user, password_hash: passwordHash, must_change: 0 };
    return json(profile(updated), 200, { 'Set-Cookie': await setSession(updated, request, env.SESSION_SECRET) });
  }
  if (user.must_change) throw new HttpError(403, 'Changez d’abord votre mot de passe');

  if (pathname === '/api/users' && method === 'GET') {
    if (user.role === 'agent') throw new HttpError(403, 'Accès réservé à l’administration');
    const { results } = await db.prepare('SELECT email,role,province FROM users ORDER BY email').all();
    return json(results.filter(item => user.role === 'admin' || item.province === user.province));
  }

  if (pathname === '/api/users' && method === 'POST') {
    if (user.role !== 'admin') throw new HttpError(403, 'Réservé à l’administrateur');
    const { email: rawEmail, role, province } = await readJson(request);
    const email = String(rawEmail || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'E-mail invalide');
    if (!['agent', 'administration'].includes(role) || !PROVINCES.has(province))
      throw new HttpError(400, 'Rôle ou province invalide');
    if (await db.prepare('SELECT email FROM users WHERE email = ?').bind(email).first())
      throw new HttpError(409, 'Ce compte existe déjà');
    const passwordHash = await hashPassword(DEFAULT_PASSWORD);
    await db.prepare(`INSERT INTO users(email,password_hash,role,province,must_change)
      VALUES(?,?,?,?,1)`).bind(email, passwordHash, role, province).run();
    return json({ email }, 201);
  }

  if (pathname === '/api/records' && method === 'GET')
    return json((await listRecords(db)).filter(record => visibleTo(user, record)));

  if (pathname === '/api/records' && method === 'POST') {
    const { type, status, data } = await readJson(request);
    if (!TYPES.has(type) || !STATUSES.has(status) || !data || typeof data !== 'object' || Array.isArray(data))
      throw new HttpError(400, 'Données invalides');
    if (user.role === 'agent' && !['complet', 'en_pause', 'ouvert'].includes(status))
      throw new HttpError(403, 'Statut réservé à l’administration');
    const records = await listRecords(db);
    const locatedProvince = gpsProvince(data.gps);
    if (locatedProvince === undefined) throw new HttpError(400, 'Position GPS invalide');
    if (user.province && locatedProvince && locatedProvince !== user.province)
      throw new HttpError(403, 'La position GPS est hors de votre province');
    if (type === 'zone') {
      if (user.role === 'agent') throw new HttpError(403, 'Réservé à l’administration');
      if (status !== 'valide') throw new HttpError(400, 'Une zone doit être validée à sa création');
      if (!PROVINCES.has(data.province)) throw new HttpError(400, 'Province invalide');
      if (user.role === 'administration' && user.province !== data.province)
        throw new HttpError(403, 'Vous ne pouvez pas modifier cette province');
      const error = Geo.check(data, records, GEO_DATA.provinces);
      if (error) throw new HttpError(400, error);
      if (data.agent) {
        const agent = await db.prepare('SELECT role,province FROM users WHERE email = ?')
          .bind(String(data.agent).toLowerCase()).first();
        if (!agent || agent.role !== 'agent' || agent.province !== data.province)
          throw new HttpError(400, 'Agent responsable invalide');
      }
    } else if (!String(data.nom || '').trim() || !String(data.zone || '').trim()) {
      throw new HttpError(400, 'Nom et zone sont obligatoires');
    }
    const province = type === 'zone' ? data.province : user.province || locatedProvince;
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    await db.prepare(`INSERT INTO records(id,created_at,type,status,province,created_by,data)
      VALUES(?,?,?,?,?,?,?)`).bind(id, createdAt, type, status, province, user.email, JSON.stringify(data)).run();
    return json({ id, created_at: createdAt, type, status, province, created_by: user.email, data }, 201);
  }

  const match = pathname.match(/^\/api\/records\/([0-9a-f-]{36})$/i);
  if (match && method === 'PATCH') {
    const { status } = await readJson(request);
    if (!STATUSES.has(status)) throw new HttpError(400, 'Statut invalide');
    const records = await listRecords(db);
    const record = records.find(item => item.id === match[1]);
    if (!record || !visibleTo(user, record)) throw new HttpError(404, 'Fiche introuvable');
    if (user.role === 'agent' &&
        (record.created_by !== user.email ||
         !((record.status === 'en_pause' && status === 'complet') ||
           (record.status === 'ouvert' && status === 'resolu'))))
      throw new HttpError(403, 'Cette action est réservée à l’administration');
    if (user.role === 'administration' && record.type === 'zone' && record.data.province !== user.province)
      throw new HttpError(403, 'Vous ne pouvez pas modifier cette province');
    if (record.type === 'zone' && status === 'archive' &&
        records.some(item => item.type === 'zone' && item.status !== 'archive' && item.data.parent === record.id))
      throw new HttpError(409, 'Supprimez d’abord les îlots de ce secteur');
    await db.prepare('UPDATE records SET status = ? WHERE id = ?').bind(status, record.id).run();
    return json({ ...record, status });
  }

  throw new HttpError(404, 'Introuvable');
}

export async function onRequest({ request, env }) {
  if (!env.DB || !env.SESSION_SECRET)
    return json({ error: 'Configuration Cloudflare incomplète (D1 ou SESSION_SECRET).' }, 503);
  try {
    return await handleRequest(request, env);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error('Échec de la requête API Cloudflare:', error);
    return json({ error: 'Erreur serveur' }, 500);
  }
}
