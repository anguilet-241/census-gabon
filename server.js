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
const { PORT = 3000 } = process.env;
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'programmeur241@gmail.com').toLowerCase();
const DEFAULT_PASSWORD = '0000000000';
const db = require('./db');
const { hashPassword, passwordMatches } = require('./password');

// Clé de session : créée automatiquement au premier démarrage
let SESSION_SECRET = process.env.SESSION_SECRET;
if (!SESSION_SECRET) {
  const f = path.join(__dirname, 'data', 'secret');
  if (!fs.existsSync(f)) {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  }
  SESSION_SECRET = fs.readFileSync(f, 'utf8');
}

const TYPES = ['menage', 'ilot', 'batiment', 'vehicule', 'signalement', 'cadastre', 'lits'];
const STATUTS = ['complet', 'en_pause', 'valide', 'archive', 'ouvert', 'resolu'];
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' };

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
const profile = u => ({ email: u.email, role: u.role, mustChange: u.must_change });
function cookie(req, value, maxAge) {
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  return `session=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;
}
function send(res, code, body, headers = {}) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    if (!(req.headers['content-type'] || '').startsWith('application/json')) return reject(new Error('JSON attendu'));
    let raw = '';
    req.on('data', c => { raw += c; if (raw.length > 100000) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch { reject(new Error('JSON invalide')); } });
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
  if (url.pathname === '/api/me') return send(res, 200, profile(user));

  if (url.pathname === '/api/password' && req.method === 'POST') {
    const password = String((await readJson(req)).password || '');
    if (password.length < 10 || password === DEFAULT_PASSWORD || /^(.)\1*$/.test(password))
      return send(res, 400, { error: '10 caractères minimum, différent du mot de passe par défaut et non répétitif.' });
    const updated = { ...user, password_hash: hashPassword(password), must_change: false };
    await db.saveUser(updated);
    return send(res, 200, profile(updated), { 'Set-Cookie': sessionCookie(req, updated) });
  }
  if (user.must_change) return send(res, 403, { error: 'Changez d\'abord votre mot de passe' });

  if (url.pathname === '/api/users' && req.method === 'POST') {
    if (user.role !== 'admin') return send(res, 403, { error: 'Réservé à l\'administrateur' });
    const email = String((await readJson(req)).email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return send(res, 400, { error: 'E-mail invalide' });
    if (await db.getUser(email)) return send(res, 409, { error: 'Ce compte existe déjà' });
    await db.saveUser({ email, password_hash: hashPassword(DEFAULT_PASSWORD), role: 'agent', must_change: true });
    return send(res, 201, { email });
  }

  if (url.pathname === '/api/records' && req.method === 'GET') return send(res, 200, await db.list());
  if (url.pathname === '/api/records' && req.method === 'POST') {
    const { type, status, data } = await readJson(req);
    if (!TYPES.includes(type) || !STATUTS.includes(status) || !data || typeof data !== 'object')
      return send(res, 400, { error: 'Données invalides' });
    return send(res, 201, await db.create({ type, status, data }));
  }
  const m = url.pathname.match(/^\/api\/records\/([0-9a-f-]{36})$/);
  if (m && req.method === 'PATCH') {
    const { status } = await readJson(req);
    if (!STATUTS.includes(status)) return send(res, 400, { error: 'Statut invalide' });
    return send(res, 200, await db.update(m[1], { status }));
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
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY' });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    console.error(e.message);
    send(res, 500, { error: 'Erreur serveur' });
  }
});

// Crée le compte administrateur principal s'il n'existe pas encore
(async () => {
  if (!await db.getUser(ADMIN_EMAIL))
    await db.saveUser({ email: ADMIN_EMAIL, password_hash: hashPassword(DEFAULT_PASSWORD), role: 'admin', must_change: true });
  server.listen(PORT, () => console.log(`Census Gabon : http://localhost:${PORT} (base : ${db.name})`));
})().catch(e => { console.error('Démarrage impossible :', e.message); process.exit(1); });
