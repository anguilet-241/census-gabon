// Base locale (fichier JSON) : pour essayer sans Internet. Pas pour la production.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const dir = path.join(__dirname, '..', 'data');
const file = path.join(dir, 'records.json'), usersFile = path.join(dir, 'users.json');
const read = (file) => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
const write = (file, rows) => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(rows, null, 2));
  fs.renameSync(file + '.tmp', file);
};
module.exports = {
  async list() { return read(file).reverse(); },
  async getUser(email) { return read(usersFile).find(u => u.email === email) || null; },
  async saveUser(user) { write(usersFile, [...read(usersFile).filter(u => u.email !== user.email), user]); },
  async create(r) {
    const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...r };
    write(file, [...read(file), row]);
    return row;
  },
  async update(id, { status }) {
    const rows = read(file), row = rows.find(r => r.id === id);
    if (!row) throw new Error('Fiche introuvable');
    row.status = status; write(file, rows);
    return row;
  }
};
