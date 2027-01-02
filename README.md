# Census Gabon

Application web de recensement : interface séparée, carte, comptes par province et API avec stockage local JSON, Supabase ou PostgreSQL.

## Démarrer en local

Prérequis : Node.js 18 ou plus récent.

```sh
cp .env.example .env
npm start
```

Ouvrir `http://localhost:3000`. Le premier compte est `programmeur241@gmail.com` avec le mot de passe temporaire `0000000000`. Changez-le à la première connexion. L’adresse administrateur peut être remplacée avec `ADMIN_EMAIL` dans `.env`.

Le pilote `local` conserve les comptes et fiches dans `data/` au format JSON. Ce mode convient au développement, pas à un déploiement multi-serveur.
`DATA_DIR` permet de choisir un autre dossier de données. En production, définissez également une valeur longue et aléatoire pour `SESSION_SECRET`, utilisez HTTPS et choisissez une base persistante.

## Base de données

Pour Supabase ou PostgreSQL, exécutez `schema.sql`, configurez `.env`, puis redémarrez :

- **Supabase** : `DB_DRIVER=supabase`, `SUPABASE_URL` et `SUPABASE_KEY`. Utilisez une clé secrète côté serveur, jamais dans le navigateur.
- **PostgreSQL** : installez `pg` (`npm install pg`), puis configurez `DB_DRIVER=postgres` et `DATABASE_URL`.

Les mots de passe sont hachés côté serveur. Les agents sont limités à leur province et à leurs propres fiches ; l’administration provinciale ne voit que sa province. Configurez des sauvegardes et les autorisations nécessaires avant d’utiliser des données personnelles réelles.

## Déployer sur Cloudflare Pages

Le déploiement utilise Cloudflare Pages Functions pour l’API et Supabase pour les données. Dans le SQL Editor de Supabase, exécutez `schema.sql` pour créer ou compléter les tables et la fonction RPC de limitation des connexions.

Dans **Settings → Variables and Secrets** du projet Pages, ajoutez `SUPABASE_URL`, `SUPABASE_KEY` (clé `service_role`, comme secret) et `SESSION_SECRET` (secret aléatoire long) pour Production et Preview. `ADMIN_EMAIL` est facultatif. N’ajoutez pas de liaison D1 et ne placez aucune clé dans le dépôt ou le navigateur. Utilisez `npm run check && npm test` comme commande de build et `public` comme répertoire de sortie. Les changements poussés sur la branche de production déclenchent le déploiement.

Les fiches et comptes existants restent dans Supabase. Les mots de passe historiques (scrypt) doivent être convertis avant la première connexion Cloudflare. Dans un terminal ayant accès au projet, avec `DB_DRIVER=supabase`, `SUPABASE_URL` et `SUPABASE_KEY` configurés dans `.env`, réinitialisez l’administrateur (ou tous les comptes) :

```sh
node outils/reinitialiser.js programmeur241@gmail.com
# ou, pour réinitialiser tous les comptes :
node outils/reinitialiser.js --all
```

Chaque compte réinitialisé reçoit le mot de passe temporaire `0000000000` et doit le changer à sa première connexion. L’application Node.js accepte désormais aussi le format PBKDF2 utilisé par Cloudflare. Le compte administrateur initial est `programmeur241@gmail.com`, sauf si `ADMIN_EMAIL` est défini.

## Organisation

- `public/index.html`, `public/style.css` : structure et présentation.
- `public/js/` : logique de l’application, cartographie et géométrie.
- `public/data/gabon.json` : données géographiques de la carte.
- `public/img/` : sceaux et armoiries.
- `server.js`, `db/`, `schema.sql` : API Node.js, stockage et schéma SQL.
- `functions/`, `wrangler.jsonc` : API Cloudflare Pages et configuration.

L’imagerie satellite est chargée depuis Esri avec une connexion Internet. Les contours géographiques sont approximatifs et ne constituent pas des limites officielles. Les signalements ne transmettent aucune alerte aux services d’urgence.

## Vérifier le projet

```sh
npm run check
npm test
```
