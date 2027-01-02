// Supabase via son API REST. La clé secrète reste côté serveur, jamais dans le navigateur.
const { SUPABASE_URL, SUPABASE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_KEY) throw new Error('SUPABASE_URL et SUPABASE_KEY requis dans .env');

async function call(query, options = {}, table = 'records') {
  const headers = { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', Prefer: options.prefer || 'return=representation' };
  if (SUPABASE_KEY.startsWith('eyJ')) headers.Authorization = `Bearer ${SUPABASE_KEY}`;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}${query}`, { ...options, headers });
  if (!r.ok) throw new Error(`Supabase ${r.status} : ${await r.text()}`);
  return r.json();
}
module.exports = {
  async getUser(email) { return (await call(`?email=eq.${encodeURIComponent(email)}`, {}, 'users'))[0] || null; },
  async listUsers() { return call('?select=email,role,province&order=email', {}, 'users'); },
  async saveUser(user) {
    await call('?on_conflict=email', { method: 'POST', body: JSON.stringify(user),
      prefer: 'resolution=merge-duplicates,return=representation' }, 'users');
  },
  // Supabase renvoie au plus 1000 lignes par requête : on lit page par page.
  async list() {
    const all = [];
    for (let offset = 0; ; offset += 1000) {
      const page = await call(`?select=*&order=created_at.desc,id&limit=1000&offset=${offset}`);
      all.push(...page);
      if (page.length < 1000) return all;
    }
  },
  async create(r) { return (await call('', { method: 'POST', body: JSON.stringify(r) }))[0]; },
  async update(id, patch) {
    return (await call(`?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(patch) }))[0];
  }
};
