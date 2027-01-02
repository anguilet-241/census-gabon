// Votre serveur PostgreSQL physique. Installer d'abord : npm install pg
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const q = async (sql, values) => (await pool.query(sql, values)).rows;
module.exports = {
  getUser: async email => (await q('select * from users where email=$1', [email]))[0] || null,
  listUsers: () => q('select email, role, province from users order by email'),
  saveUser: u => q(`insert into users(email,password_hash,role,province,must_change) values($1,$2,$3,$4,$5)
    on conflict(email) do update set password_hash=$2, role=$3, province=$4, must_change=$5`,
    [u.email, u.password_hash, u.role, u.province || null, u.must_change]),
  list: () => q('select * from records order by created_at desc'),
  async create({ type, status, data, province, created_by }) {
    return (await q('insert into records(type,status,data,province,created_by) values($1,$2,$3,$4,$5) returning *',
      [type, status, data, province, created_by]))[0];
  },
  async update(id, { status }) {
    return (await q('update records set status=$2 where id=$1 returning *', [id, status]))[0];
  }
};
