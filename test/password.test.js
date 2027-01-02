const assert = require('node:assert/strict');
const test = require('node:test');
const { hashPassword, hashPasswordPbkdf2, passwordMatches } = require('../password');

test('verifies legacy scrypt and Cloudflare PBKDF2 password hashes', () => {
  for (const hash of [hashPassword('correct horse battery'), hashPasswordPbkdf2('correct horse battery')]) {
    assert.equal(passwordMatches('correct horse battery', hash), true);
    assert.equal(passwordMatches('wrong password', hash), false);
  }
  assert.equal(passwordMatches('anything', 'invalid-hash'), false);
});
