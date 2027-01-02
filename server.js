// Serveur Census Gabon : aucune dépendance (Node.js 18+)
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Lecture du fichier .env
const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
const PORT = Number(process.env.PORT || 3000);
if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535)
  throw new Error('PORT doit être un numéro entre 0 et 65535');
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'programmeur241@gmail.com').toLowerCase();
const DEFAULT_PASSWORD = '0000000000';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const db = require('./db');
const { hashPassword, passwordMatches } = require('./password');
const Geo = require('./public/js/geometry');
const GEO_DATA = require('./public/data/gabon.json');

// Clé de session : créée automatiquement au premier démarrage
let SESSION_SECRET = process.env.SESSION_SECRET;
if (!SESSION_SECRET) {
  const f = path.join(DATA_DIR, 'secret');
  if (!fs.existsSync(f)) {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  }
  SESSION_SECRET = fs.readFileSync(f, 'utf8');
}

const TYPES = ['menage', 'ilot', 'batiment', 'vehicule', 'signalement', 'cadastre', 'lits', 'zone'];
const STATUTS = ['complet', 'en_pause', 'valide', 'archive', 'ouvert', 'resolu'];
const PROVINCES = new Set([
  'estuaire', 'haut-ogooue', 'moyen-ogooue', 'ngounie', 'nyanga',
  'ogooue-ivindo', 'ogooue-lolo', 'ogooue-maritime', 'woleu-ntem'
]);
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https://server.arcgisonline.com; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
  'Permissions-Policy': 'geolocation=(self)',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY'
};

const sign = v => crypto.createHmac('sha256', SESSION_SECRET).update(v).digest('hex');
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// La signature inclut le mot de passe haché : le changer ferme les anciennes sessions.
async function currentUser(req) {
  const m = (req.headers.cookie || '').match(/(?:^|;\s*)session=([\w-]+)\.(\d+)\.([a-f0-9]+)/);
  if (!m || Number(m[2]) <= Date.now()) return null;
  const user = await db.getUser(Buffer.from(m[1], 'base64url').toString());
  return user && same(sign(`${m[1]}.${m[2]}.${user.password_hash}`), m[3]) ? user : null;
}
function sessionCookie(req, user) {
  const v = `${Buffer.from(user.email).toString('base64url')}.${Date.now() + 8 * 3600000}`;
  return cookie(req, `${v}.${sign(`${v}.${user.password_hash}`)}`, 28800);
}
const profile = u => ({ email: u.email, role: u.role, province: u.province || null, mustChange: u.must_change });
const recordProvince = record => record.province || (record.type === 'zone' && record.data.province) || null;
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
function cookie(req, value, maxAge) {
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  return `session=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;
}
function send(res, code, body, headers = {}) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
    ...headers
  });
  res.end(JSON.stringify(body));
}
const requestError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
function readJson(req) {
  return new Promise((resolve, reject) => {
    if (!(req.headers['content-type'] || '').startsWith('application/json'))
      return reject(requestError(415, 'JSON attendu'));
    const maxLength = 100000;
    const contentLength = Number(req.headers['content-length']);
    if (Number.isFinite(contentLength) && contentLength > maxLength)
      return reject(requestError(413, 'Requête trop volumineuse'));
    let raw = '';
    let size = 0;
    let tooLarge = false;
    req.on('data', chunk => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > maxLength) {
        tooLarge = true;
        reject(requestError(413, 'Requête trop volumineuse'));
        return;
      }
      raw += chunk;
    });
    req.on('end', () => {
      if (tooLarge) return;
      try { resolve(JSON.parse(raw || '{}')); }
      catch { reject(requestError(400, 'JSON invalide')); }
    });
    req.on('error', reject);
  });
}

const attempts = new Map(); // limite les essais de connexion

async function api(req, res, url) {
  if (url.pathname === '/api/login' && req.method === 'POST') {
    const ip = req.socket.remoteAddress;
    const a = attempts.get(ip) || { n: 0, until: 0 };
    if (a.until < Date.now()) { a.n = 0; a.until = Date.now() + 15 * 60000; }
    if (++a.n > 8) return send(res, 429, { error: 'Trop d\'essais. Réessayez dans 15 minutes.' });
    attempts.set(ip, a);
    const { email = '', password = '' } = await readJson(req);
    const user = await db.getUser(String(email).trim().toLowerCase());
    if (!user || !passwordMatches(String(password), user.password_hash))
      return send(res, 401, { error: 'Identifiants incorrects' });
    attempts.delete(ip);
    return send(res, 200, profile(user), { 'Set-Cookie': sessionCookie(req, user) });
  }
  if (url.pathname === '/api/logout' && req.method === 'POST')
    return send(res, 200, {}, { 'Set-Cookie': cookie(req, '', 0) });

  const user = await currentUser(req);
  if (!user) return send(res, 401, { error: 'Connexion requise' });
  if (url.pathname === '/api/me' && req.method === 'GET') return send(res, 200, profile(user));

  if (url.pathname === '/api/password' && req.method === 'POST') {
    const password = String((await readJson(req)).password || '');
    if (password.length < 10 || password === DEFAULT_PASSWORD || /^(.)\1*$/.test(password))
      return send(res, 400, { error: '10 caractères minimum, différent du mot de passe par défaut et non répétitif.' });
    const updated = { ...user, password_hash: hashPassword(password), must_change: false };
    await db.saveUser(updated);
    return send(res, 200, profile(updated), { 'Set-Cookie': sessionCookie(req, updated) });
  }
  if (user.must_change) return send(res, 403, { error: 'Changez d\'abord votre mot de passe' });

  if (url.pathname === '/api/users' && req.method === 'GET') {
    if (user.role === 'agent') return send(res, 403, { error: 'Accès réservé à l’administration' });
    const users = await db.listUsers();
    return send(res, 200, users
      .filter(u => user.role === 'admin' || u.province === user.province)
      .map(({ email, role, province }) => ({ email, role, province })));
  }
  if (url.pathname === '/api/users' && req.method === 'POST') {
    if (user.role !== 'admin') return send(res, 403, { error: 'Réservé à l\'administrateur' });
    const { email: rawEmail, role, province } = await readJson(req);
    const email = String(rawEmail || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return send(res, 400, { error: 'E-mail invalide' });
    if (!['agent', 'administration'].includes(role) || !PROVINCES.has(province))
      return send(res, 400, { error: 'Rôle ou province invalide' });
    if (await db.getUser(email)) return send(res, 409, { error: 'Ce compte existe déjà' });
    await db.saveUser({ email, password_hash: hashPassword(DEFAULT_PASSWORD), role, province, must_change: true });
    return send(res, 201, { email });
  }

  if (url.pathname === '/api/records' && req.method === 'GET') {
    return send(res, 200, (await db.list()).filter(record => visibleTo(user, record)));
  }
  if (url.pathname === '/api/records' && req.method === 'POST') {
    const { type, status, data } = await readJson(req);
    if (!TYPES.includes(type) || !STATUTS.includes(status) || !data || typeof data !== 'object' || Array.isArray(data))
      return send(res, 400, { error: 'Données invalides' });
    if (user.role === 'agent' && !['complet', 'en_pause', 'ouvert'].includes(status))
      return send(res, 403, { error: 'Statut réservé à l’administration' });
    const records = await db.list();
    const locatedProvince = gpsProvince(data.gps);
    if (locatedProvince === undefined) return send(res, 400, { error: 'Position GPS invalide' });
    if (user.province && locatedProvince && locatedProvince !== user.province)
      return send(res, 403, { error: 'La position GPS est hors de votre province' });
    if (type === 'zone') {
      if (user.role === 'agent') return send(res, 403, { error: 'Réservé à l’administration' });
      if (status !== 'valide') return send(res, 400, { error: 'Une zone doit être validée à sa création' });
      if (!PROVINCES.has(data.province)) return send(res, 400, { error: 'Province invalide' });
      if (user.role === 'administration' && user.province !== data.province)
        return send(res, 403, { error: 'Vous ne pouvez pas modifier cette province' });
      const error = Geo.check(data, records, GEO_DATA.provinces);
      if (error) return send(res, 400, { error });
      if (data.agent) {
        const agent = await db.getUser(String(data.agent).toLowerCase());
        if (!agent || agent.role !== 'agent' || agent.province !== data.province)
          return send(res, 400, { error: 'Agent responsable invalide' });
      }
    }
    const province = type === 'zone' ? data.province : user.province || locatedProvince;
    return send(res, 201, await db.create({ type, status, data, province, created_by: user.email }));
  }
  const m = url.pathname.match(/^\/api\/records\/([0-9a-f-]{36})$/);
  if (m && req.method === 'PATCH') {
    const { status } = await readJson(req);
    if (!STATUTS.includes(status)) return send(res, 400, { error: 'Statut invalide' });
    const records = await db.list();
    const record = records.find(item => item.id === m[1]);
    if (!record || !visibleTo(user, record)) return send(res, 404, { error: 'Fiche introuvable' });
    if (user.role === 'agent' &&
        (record.created_by !== user.email ||
         !((record.status === 'en_pause' && status === 'complet') ||
           (record.status === 'ouvert' && status === 'resolu'))))
      return send(res, 403, { error: 'Cette action est réservée à l’administration' });
    if (user.role === 'administration' && record.type === 'zone' && record.data.province !== user.province)
      return send(res, 403, { error: 'Vous ne pouvez pas modifier cette province' });
    if (record.type === 'zone' && status === 'archive' &&
        records.some(item => item.type === 'zone' && item.status !== 'archive' && item.data.parent === record.id))
      return send(res, 409, { error: 'Supprimez d’abord les îlots de ce secteur' });
    const updated = await db.update(m[1], { status });
    if (!updated) return send(res, 404, { error: 'Fiche introuvable' });
    return send(res, 200, updated);
  }
  send(res, 404, { error: 'Introuvable' });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    const file = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile())
      return send(res, 404, { error: 'Introuvable' });
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      ...SECURITY_HEADERS
    });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    if (!e.statusCode || e.statusCode >= 500) console.error(e.message);
    send(res, e.statusCode || 500, { error: e.statusCode ? e.message : 'Erreur serveur' });
  }
});

// Crée le compte administrateur principal s'il n'existe pas encore
(async () => {
  if (!await db.getUser(ADMIN_EMAIL))
    await db.saveUser({ email: ADMIN_EMAIL, password_hash: hashPassword(DEFAULT_PASSWORD), role: 'admin', must_change: true });
  server.listen(PORT, () => console.log(`Census Gabon : http://localhost:${server.address().port} (base : ${db.name})`));
})().catch(e => { console.error('Démarrage impossible :', e.message); process.exit(1); });
