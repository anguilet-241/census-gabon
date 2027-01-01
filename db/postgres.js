// Votre serveur PostgreSQL physique. Installer d'abord : npm install pg
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const q = async (sql, values) => (await pool.query(sql, values)).rows;
module.exports = {
  getUser: async email => (await q('select * from users where email=$1', [email]))[0] || null,
  saveUser: u => q(`insert into users(email,password_hash,role,must_change) values($1,$2,$3,$4)
    on conflict(email) do update set password_hash=$2, role=$3, must_change=$4`,
    [u.email, u.password_hash, u.role, u.must_change]),
  list: () => q('select * from records order by created_at desc'),
  async create({ type, status, data }) {
    return (await q('insert into records(type,status,data) values($1,$2,$3) returning *', [type, status, data]))[0];
  },
  async update(id, { status }) {
    return (await q('update records set status=$2 where id=$1 returning *', [id, status]))[0];
  }
};
