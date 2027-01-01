// Pour changer de base : modifiez DB_DRIVER dans .env (local | supabase | postgres).
// Chaque pilote expose les mêmes fonctions : list(), create(), update().
const driver = process.env.DB_DRIVER || 'local';
if (!['local', 'supabase', 'postgres'].includes(driver)) throw new Error('DB_DRIVER inconnu : ' + driver);
module.exports = { name: driver, ...require('./' + driver) };
