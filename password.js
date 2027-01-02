const crypto = require('crypto');
const scrypt = (p, salt) => crypto.scryptSync(p, salt, 64);
exports.hashPassword = p => {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${scrypt(p, salt).toString('hex')}`;
};
exports.hashPasswordPbkdf2 = p => {
  const salt = crypto.randomBytes(16);
  const hash = crypto.pbkdf2Sync(p, salt, 210000, 32, 'sha256');
  return `pbkdf2_sha256$210000$${salt.toString('hex')}$${hash.toString('hex')}`;
};
exports.passwordMatches = (p, stored) => {
  const value = String(stored || '');
  if (value.startsWith('pbkdf2_sha256$')) {
    const [algorithm, iterationText, saltHex, hashHex, extra] = value.split('$');
    const iterations = Number(iterationText);
    if (algorithm !== 'pbkdf2_sha256' || extra !== undefined ||
        !Number.isInteger(iterations) || iterations < 100000 || iterations > 500000 ||
        !/^(?:[0-9a-f]{2}){16}$/i.test(saltHex || '') ||
        !/^(?:[0-9a-f]{2}){32}$/i.test(hashHex || '')) return false;
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(hashHex, 'hex');
    return crypto.timingSafeEqual(
      crypto.pbkdf2Sync(p, salt, iterations, expected.length, 'sha256'),
      expected
    );
  }

  const [saltHex, hashHex, extra] = value.split(':');
  if (extra !== undefined || !/^(?:[0-9a-f]{2}){16}$/i.test(saltHex || '') ||
      !/^(?:[0-9a-f]{2}){64}$/i.test(hashHex || '')) return false;
  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(hashHex, 'hex');
  return crypto.timingSafeEqual(scrypt(p, salt), expected);
};
