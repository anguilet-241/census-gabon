// Réinitialiser un compte : node outils/reinitialiser.js adresse@mail
// Réinitialiser tous les comptes : node outils/reinitialiser.js --all
const fs = require('fs'), path = require('path');
const env = path.join(__dirname, '..', '.env');
if (fs.existsSync(env)) for (const l of fs.readFileSync(env, 'utf8').split(/\r?\n/)) {
  const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const db = require('../db'), { hashPasswordPbkdf2 } = require('../password');
(async () => {
  const argument = process.argv[2];
  const users = argument === '--all'
    ? await db.listUsers()
    : [await db.getUser(String(argument || '').toLowerCase())].filter(Boolean);
  if (!users.length) throw new Error(argument === '--all' ? 'Aucun compte trouvé' : 'Compte introuvable');
  for (const item of users) {
    const user = await db.getUser(item.email);
    await db.saveUser({
      ...user,
      password_hash: hashPasswordPbkdf2('0000000000'),
      must_change: true
    });
    console.log(`Mot de passe réinitialisé : ${user.email}`);
  }
})().catch(error => {
  console.error('Échec de la réinitialisation :', error.message);
  process.exitCode = 1;
});
