# Census Gabon

Application d'enquêtes avec interface web, API et stockage Supabase. Les vrais fichiers du projet sont versionnés ici (`public/`, `src/`, `schema.sql`); le ZIP d'origine est conservé pour référence.

## Exécuter localement

Node.js 18+ :

```sh
node server.js
```

Le serveur local utilise `DB_DRIVER=local` par défaut. La configuration Supabase et le pilote local historique sont dans `db/`.

## Déployer sur Cloudflare Workers

`src/index.mjs` porte l'API et `public/` contient l'interface. `wrangler.jsonc` sert les fichiers statiques depuis Workers Assets, dirige `/api/*` vers l'API Worker, déclare `previews: {}`, active les URL `workers.dev` pour le Worker et active `preview_urls` pour les previews. Il faut aussi activer le domaine `workers.dev` dans le tableau de bord Cloudflare du compte, ou configurer un domaine de preview. Les comptes et fiches sont stockés dans Supabase via son API REST; la clé de service Supabase reste un secret Worker et n'est jamais envoyée au navigateur.

1. Dans le SQL Editor du projet Supabase, exécuter `schema.sql`. Les tables existantes ne sont pas supprimées ni vidées.
2. Dans **Settings → Secrets and variables → Actions** du dépôt, créer ces secrets :
   - `CLOUDFLARE_API_TOKEN` : jeton Cloudflare limité à l'édition des Workers pour le compte concerné.
   - `CLOUDFLARE_ACCOUNT_ID` : identifiant du compte Cloudflare.
   - `SUPABASE_URL` : URL HTTPS du projet Supabase.
   - `SUPABASE_SERVICE_ROLE_KEY` : clé serveur Supabase (service role/secret), jamais une clé publique.
   - `SESSION_SECRET` : valeur aléatoire d'au moins 32 caractères.
   - `ADMIN_EMAIL` : adresse du compte administrateur initial.
   - `ADMIN_INITIAL_PASSWORD` : mot de passe initial fort, utilisé uniquement si ce compte n'existe pas déjà.
3. Vérifier les comptes Supabase déjà présents avant de publier le Worker. Les comptes encore sur le mot de passe initial et `must_change=true` peuvent se connecter une première fois avec ce mot de passe et devront le remplacer. Les anciens hachages `scrypt` des comptes qui ont déjà choisi leur mot de passe ne peuvent pas être vérifiés par ce Worker : il répond explicitement qu'une migration est requise, sans effacer ni modifier le compte. Réinitialiser ces mots de passe de manière contrôlée avant mise en production; ne pas exposer le site tant que le compte administrateur n'est pas accessible.
4. Ouvrir une PR vers `main` : les tests et la vérification de syntaxe s'exécutent sans déployer. Après fusion sur `main`, GitHub Actions déploie le Worker et renseigne les secrets. Le workflow peut aussi être lancé depuis **Actions → Test and deploy Census Gabon Worker → Run workflow**.

Cloudflare Workers Builds peut aussi être déjà relié au dépôt. Avant de fusionner et d'activer ce workflow, suspendre l'ancien déploiement automatique Cloudflare pour éviter deux déploiements concurrents du même Worker. Le déploiement sera alors piloté uniquement par GitHub Actions.

Pour réinitialiser le mot de passe d'un compte existant qui a déjà quitté l'état initial, lancer `node scripts/prepare-worker-password-reset.mjs` dans un terminal local de confiance. L'outil demande l'adresse et un mot de passe temporaire sans l'afficher, puis génère une mise à jour SQL du hachage sans toucher au compte, à son rôle ni aux fiches. Vérifier que Supabase met à jour exactement un compte et transmettre le mot de passe au titulaire par un canal sûr; son prochain login lui imposera un nouveau mot de passe. Répéter cette opération uniquement pour les comptes identifiés et autorisés.

## Vérification

```sh
npm run build
npm test
```

Une fois déployé, vérifier l'URL Workers fournie par Cloudflare, l'affichage de la page de connexion et le parcours de connexion/changement de mot de passe avec un compte de test. La géolocalisation ne fonctionne qu'en contexte HTTPS et après autorisation du navigateur.
