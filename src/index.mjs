const DEFAULT_PASSWORD = '0000000000';
const PASSWORD_ITERATIONS = 310000;
const TYPES = ['menage', 'ilot', 'batiment', 'vehicule', 'signalement', 'cadastre', 'lits'];
const STATUSES = ['complet', 'en_pause', 'valide', 'archive', 'ouvert', 'resolu'];
const loginAttempts = new Map();

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }
  });

const base64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const fromBase64url = value => Uint8Array.from(
  atob(value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - value.length % 4) % 4)),
  character => character.charCodeAt(0)
);
const constantTimeEqual = (left, right) => {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++)
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
};
const validPassword = password =>
  password.length >= 10 && password !== DEFAULT_PASSWORD && !/^(.)\1*$/.test(password);

async function derivePassword(password, salt, iterations = PASSWORD_ITERATIONS) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256
  ));
}

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePassword(password, salt);
  return `pbkdf2_sha256$${PASSWORD_ITERATIONS}$${base64url(salt)}$${base64url(hash)}`;
}

async function passwordMatches(password, stored) {
  const [algorithm, rawIterations, rawSalt, rawHash, extra] = String(stored).split('$');
  const iterations = Number(rawIterations);
  if (extra !== undefined || algorithm !== 'pbkdf2_sha256' || !Number.isSafeInteger(iterations) ||
      iterations < 100000 || iterations > 1000000 || !rawSalt || !rawHash) return false;
  const expected = fromBase64url(rawHash);
  const actual = await derivePassword(password, fromBase64url(rawSalt), iterations);
  if (actual.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < actual.length; index++) difference |= actual[index] ^ expected[index];
  return difference === 0;
}

async function hmac(env, value) {
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32)
    throw new Error('SESSION_SECRET must contain at least 32 characters');
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  return base64url(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value)));
}

async function supabase(env, table, query = '', options = {}) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY)
    throw new Error('Supabase bindings are not configured');
  const base = new URL(env.SUPABASE_URL);
  if (base.protocol !== 'https:') throw new Error('SUPABASE_URL must use HTTPS');
  const url = new URL(`/rest/v1/${table}${query}`, base);
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const headers = {
    apikey: key,
    'Content-Type': 'application/json',
    Prefer: options.prefer || 'return=representation'
  };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  const response = await fetch(url, { ...options, headers });
  if (!response.ok) {
    console.error(`Supabase request failed: ${response.status} ${table}`);
    throw new Error('Database request failed');
  }
  if (response.status === 204) return [];
  return response.json();
}

const userByEmail = async (env, email) => {
  const query = new URLSearchParams({ select: '*', email: `eq.${email}`, limit: '1' });
  return (await supabase(env, 'users', `?${query}`))[0] || null;
};

async function saveUser(env, user) {
  const query = new URLSearchParams({ on_conflict: 'email' });
  await supabase(env, 'users', `?${query}`, {
    method: 'POST',
    body: JSON.stringify(user),
    prefer: 'resolution=merge-duplicates,return=representation'
  });
}

async function seedAdmin(env, email) {
  if (!env.ADMIN_INITIAL_PASSWORD || !validPassword(env.ADMIN_INITIAL_PASSWORD))
    throw new Error('ADMIN_INITIAL_PASSWORD must meet the password requirements');
  const existing = await userByEmail(env, email);
  if (existing) return existing;
  const user = {
    email,
    password_hash: await hashPassword(env.ADMIN_INITIAL_PASSWORD),
    role: 'admin',
    must_change: true
  };
  await saveUser(env, user);
  return (await userByEmail(env, email)) || user;
}

async function sessionCookie(env, user, requestUrl) {
  const encodedEmail = base64url(new TextEncoder().encode(user.email));
  const expires = Date.now() + 8 * 60 * 60 * 1000;
  const payload = `${encodedEmail}.${expires}.${user.password_hash}`;
  const token = `${encodedEmail}.${expires}.${await hmac(env, payload)}`;
  const secure = requestUrl.protocol === 'https:' ? '; Secure' : '';
  return `session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${secure}`;
}

const profile = user => ({ email: user.email, role: user.role, mustChange: user.must_change });

async function currentUser(request, env) {
  const cookie = request.headers.get('Cookie') || '';
  const match = cookie.match(/(?:^|;\s*)session=([A-Za-z0-9_-]+)\.(\d+)\.([A-Za-z0-9_-]+)/);
  if (!match || Number(match[2]) <= Date.now()) return null;
  const email = new TextDecoder().decode(fromBase64url(match[1]));
  const user = await userByEmail(env, email);
  if (!user || !user.password_hash) return null;
  const signature = await hmac(env, `${match[1]}.${match[2]}.${user.password_hash}`);
  return constantTimeEqual(signature, match[3]) ? user : null;
}

async function readJson(request) {
  if (!(request.headers.get('Content-Type') || '').toLowerCase().startsWith('application/json'))
    throw new Error('JSON attendu');
  const length = Number(request.headers.get('Content-Length') || 0);
  if (length > 100000) throw new Error('Requête trop volumineuse');
  const text = await request.text();
  if (text.length > 100000) throw new Error('Requête trop volumineuse');
  try {
    return JSON.parse(text || '{}');
  } catch {
    throw new Error('JSON invalide');
  }
}

function sameOrigin(request) {
  const origin = request.headers.get('Origin');
  return !origin || new URL(origin).origin === new URL(request.url).origin;
}

async function api(request, env, url) {
  if (request.method !== 'GET' && !sameOrigin(request)) return json({ error: 'Origine invalide' }, 403);

  if (url.pathname === '/api/login' && request.method === 'POST') {
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const now = Date.now();
    let attempt = loginAttempts.get(ip);
    if (!attempt || attempt.until < now) attempt = { count: 0, until: now + 15 * 60 * 1000 };
    if (++attempt.count > 8) {
      loginAttempts.set(ip, attempt);
      return json({ error: 'Trop d’essais. Réessayez dans 15 minutes.' }, 429);
    }
    loginAttempts.set(ip, attempt);
    if (loginAttempts.size > 10000) {
      for (const [address, value] of loginAttempts) {
        if (value.until < now) loginAttempts.delete(address);
      }
    }
    const { email = '', password = '' } = await readJson(request);
    const normalizedEmail = String(email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) return json({ error: 'Identifiants incorrects' }, 401);
    let user = await userByEmail(env, normalizedEmail);
    const adminEmail = String(env.ADMIN_EMAIL || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail))
      throw new Error('ADMIN_EMAIL is not configured with a valid address');
    if (!user && normalizedEmail === adminEmail &&
        env.ADMIN_INITIAL_PASSWORD && password === env.ADMIN_INITIAL_PASSWORD) {
      user = await seedAdmin(env, normalizedEmail);
    }
    if (!user) return json({ error: 'Identifiants incorrects' }, 401);

    const valid = await passwordMatches(String(password), user.password_hash);
    const legacyInitialPassword = user.must_change && String(user.password_hash).includes(':') &&
      String(password) === DEFAULT_PASSWORD;
    if (!valid && !legacyInitialPassword && String(user.password_hash).includes(':'))
      return json({ error: 'Migration du mot de passe requise; contactez l’administrateur.' }, 409);
    if (!valid && !legacyInitialPassword) return json({ error: 'Identifiants incorrects' }, 401);

    loginAttempts.delete(ip);
    return json(profile(user), 200, { 'Set-Cookie': await sessionCookie(env, user, url) });
  }

  if (url.pathname === '/api/logout' && request.method === 'POST')
    return json({}, 200, { 'Set-Cookie': 'session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0; Secure' });

  const user = await currentUser(request, env);
  if (!user) return json({ error: 'Connexion requise' }, 401);
  if (url.pathname === '/api/me' && request.method === 'GET') return json(profile(user));

  if (url.pathname === '/api/password' && request.method === 'POST') {
    const password = String((await readJson(request)).password || '');
    if (!validPassword(password))
      return json({ error: '10 caractères minimum, différent du mot de passe par défaut et non répétitif.' }, 400);
    const updated = { ...user, password_hash: await hashPassword(password), must_change: false };
    await saveUser(env, updated);
    return json(profile(updated), 200, { 'Set-Cookie': await sessionCookie(env, updated, url) });
  }

  if (user.must_change) return json({ error: 'Changez d’abord votre mot de passe' }, 403);

  if (url.pathname === '/api/users' && request.method === 'POST') {
    if (user.role !== 'admin') return json({ error: 'Réservé à l’administrateur' }, 403);
    const email = String((await readJson(request)).email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'E-mail invalide' }, 400);
    if (await userByEmail(env, email)) return json({ error: 'Ce compte existe déjà' }, 409);
    const temporaryPassword = base64url(crypto.getRandomValues(new Uint8Array(18)));
    await saveUser(env, {
      email,
      password_hash: await hashPassword(temporaryPassword),
      role: 'agent',
      must_change: true
    });
    return json({ email, temporaryPassword }, 201);
  }

  if (url.pathname === '/api/records' && request.method === 'GET') {
    const all = [];
    for (let offset = 0; ; offset += 1000) {
      const query = new URLSearchParams({
        select: '*',
        order: 'created_at.desc,id',
        limit: '1000',
        offset: String(offset)
      });
      const page = await supabase(env, 'records', `?${query}`);
      all.push(...page);
      if (page.length < 1000) return json(all);
    }
  }
  if (url.pathname === '/api/records' && request.method === 'POST') {
    const { type, status, data } = await readJson(request);
    if (!TYPES.includes(type) || !STATUSES.includes(status) || !data ||
        typeof data !== 'object' || Array.isArray(data))
      return json({ error: 'Données invalides' }, 400);
    const result = await supabase(env, 'records', '', {
      method: 'POST',
      body: JSON.stringify({ type, status, data })
    });
    return json(result[0], 201);
  }
  const recordMatch = url.pathname.match(/^\/api\/records\/([0-9a-f-]{36})$/);
  if (recordMatch && request.method === 'PATCH') {
    const { status } = await readJson(request);
    if (!STATUSES.includes(status)) return json({ error: 'Statut invalide' }, 400);
    const query = new URLSearchParams({ id: `eq.${recordMatch[1]}` });
    const result = await supabase(env, 'records', `?${query}`, {
      method: 'PATCH',
      body: JSON.stringify({ status })
    });
    if (!result.length) return json({ error: 'Fiche introuvable' }, 404);
    return json(result[0]);
  }
  return json({ error: 'Introuvable' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/api/')) {
        const response = await api(request, env, url);
        response.headers.set('X-Content-Type-Options', 'nosniff');
        response.headers.set('X-Frame-Options', 'DENY');
        response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
        return response;
      }
      const response = await env.ASSETS.fetch(request);
      const headers = new Headers(response.headers);
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('X-Frame-Options', 'DENY');
      headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
      headers.set('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    } catch (error) {
      if (error.message === 'JSON attendu' || error.message === 'JSON invalide' ||
          error.message === 'Requête trop volumineuse')
        return json({ error: error.message }, 400);
      console.error(error.message);
      return json({ error: 'Erreur serveur' }, 500);
    }
  }
};
