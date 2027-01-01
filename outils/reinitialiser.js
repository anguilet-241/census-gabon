// Mot de passe oublié : node outils/reinitialiser.js adresse@mail
const fs = require('fs'), path = require('path');
const env = path.join(__dirname, '..', '.env');
if (fs.existsSync(env)) for (const l of fs.readFileSync(env, 'utf8').split(/\r?\n/)) {
  const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const db = require('../db'), { hashPassword } = require('../password');
(async () => {
  const user = await db.getUser(String(process.argv[2] || '').toLowerCase());
  if (!user) return console.log('Compte introuvable');
  await db.saveUser({ ...user, password_hash: hashPassword('0000000000'), must_change: true });
  console.log('Mot de passe réinitialisé');
  process.exit(0);
})();
