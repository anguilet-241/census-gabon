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

Le déploiement Cloudflare utilise Pages Functions et D1. La base `census-gabon-db` est configurée dans `wrangler.jsonc`. Appliquez-y la migration initiale :

```sh
npx wrangler d1 migrations apply census-gabon-db --remote
```

Si la base existait avant l’application et contient déjà `users` et `records` sans `login_attempts`, appliquez le contenu de `migrations/0002_login_attempts.sql` dans la console D1 de l’environnement concerné (Preview ou Production). La fonction de connexion utilise cette table pour limiter les tentatives.

Dans Cloudflare, créez un projet Pages connecté à ce dépôt. Utilisez `npm run check && npm test` comme commande de build et `public` comme répertoire de sortie. Les fonctions API sont dans `functions/`. Dans **Settings → Functions → D1 database bindings**, ajoutez le binding `DB` vers `census-gabon-db` pour les environnements de production et d’aperçu. Ajoutez `SESSION_SECRET` comme secret Pages (une valeur aléatoire longue, par exemple générée avec `openssl rand -hex 32`) ; `ADMIN_EMAIL` est facultatif. Ne stockez aucun secret dans le dépôt.

Appliquez les migrations D1 avant le premier déploiement, puis poussez les changements sur la branche configurée dans Pages. La première connexion utilise `programmeur241@gmail.com` et le mot de passe temporaire `0000000000`, sauf si `ADMIN_EMAIL` a été défini ; changez-le immédiatement. Cette base D1 est distincte des données locales, Supabase et PostgreSQL : celles-ci ne sont pas transférées automatiquement.

## Organisation

- `public/index.html`, `public/style.css` : structure et présentation.
- `public/js/` : logique de l’application, cartographie et géométrie.
- `public/data/gabon.json` : données géographiques de la carte.
- `public/img/` : sceaux et armoiries.
- `server.js`, `db/`, `schema.sql` : API Node.js, stockage et schéma SQL.
- `functions/`, `migrations/`, `wrangler.jsonc` : API Cloudflare Pages, schéma D1 et configuration.

L’imagerie satellite est chargée depuis Esri avec une connexion Internet. Les contours géographiques sont approximatifs et ne constituent pas des limites officielles. Les signalements ne transmettent aucune alerte aux services d’urgence.

## Vérifier le projet

```sh
npm run check
npm test
```
