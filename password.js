const crypto = require('crypto');
const scrypt = (p, salt) => crypto.scryptSync(p, salt, 64);
exports.hashPassword = p => {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${scrypt(p, salt).toString('hex')}`;
};
exports.passwordMatches = (p, stored) => {
  const [salt, hash] = stored.split(':');
  return crypto.timingSafeEqual(scrypt(p, Buffer.from(salt, 'hex')), Buffer.from(hash, 'hex'));
};
