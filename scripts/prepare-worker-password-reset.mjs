import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { webcrypto } from 'node:crypto';

function readHidden(prompt) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function')
    throw new Error('Lancez cet outil dans un terminal interactif de confiance.');
  stdout.write(prompt);
  stdin.setRawMode(true);
  stdin.resume();
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = error => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      stdout.write('\n');
      if (error) reject(error);
      else resolve(value);
    };
    const onData = chunk => {
      for (const character of chunk.toString()) {
        if (character === '\u0003') return finish(new Error('Annulé.'));
        if (character === '\r' || character === '\n') return finish();
        if (character === '\u007f' || character === '\b') value = value.slice(0, -1);
        else if (character >= ' ') value += character;
      }
    };
    stdin.on('data', onData);
  });
}

async function makeHash(password) {
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const key = await webcrypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']
  );
  const hash = new Uint8Array(await webcrypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 310000 }, key, 256
  ));
  return `pbkdf2_sha256$310000$${Buffer.from(salt).toString('base64url')}$${Buffer.from(hash).toString('base64url')}`;
}

const sqlQuote = value => `'${value.replaceAll("'", "''")}'`;

try {
  const terminal = createInterface({ input: stdin, output: stdout });
  const email = (await terminal.question('E-mail du compte existant à réinitialiser : ')).trim().toLowerCase();
  terminal.close();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Adresse e-mail invalide.');
  const password = await readHidden('Mot de passe temporaire (saisie masquée) : ');
  if (password.length < 10 || password === '0000000000' || /^(.)\1*$/.test(password))
    throw new Error('Utilisez au moins 10 caractères, différents du mot de passe initial et non répétitifs.');
  const passwordHash = await makeHash(password);
  console.log('\nExécutez cette requête dans le SQL Editor Supabase, puis communiquez le mot de passe temporaire au titulaire par un canal sûr :\n');
  console.log(`UPDATE public.users SET password_hash = ${sqlQuote(passwordHash)}, must_change = true WHERE email = ${sqlQuote(email)} RETURNING email;`);
  console.log('\nVérifiez que la requête a retourné exactement un compte. Ne sauvegardez pas le mot de passe temporaire dans le dépôt.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
