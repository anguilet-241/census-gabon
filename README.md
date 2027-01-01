# Census Gabon

Programme d'enquêtes.

## Déploiement derrière Cloudflare Tunnel

Le workflow `.github/workflows/deploy-cloudflare-tunnel.yml` extrait l'application de `1 census-gabon.zip`, vérifie la syntaxe Node.js, transfère une release par SSH et redémarre `census-gabon.service`. Il conserve la configuration et les données sous `DEPLOY_PATH/shared`, et tente de restaurer la release précédente si le contrôle de santé local échoue. Le workflow ne crée pas le serveur ni le tunnel Cloudflare : ils doivent déjà être configurés.

### Préparer le serveur

- Installer Node.js 18+, `rsync`, `curl` et `sudo`.
- Configurer `census-gabon.service` pour lancer `node server.js` depuis `DEPLOY_PATH/current`, écouter sur le port 3000 et démarrer après chaque redémarrage du serveur.
- Créer `DEPLOY_PATH/shared/.env` avec `DB_DRIVER=supabase` et `SUPABASE_URL`/`SUPABASE_KEY`, ou avec `DB_DRIVER=postgres` et `DATABASE_URL`. Pour PostgreSQL, installer `pg` dans `DEPLOY_PATH/shared/node_modules`.
- Le compte SSH de déploiement doit pouvoir écrire dans `DEPLOY_PATH` et exécuter sans invite `sudo systemctl restart census-gabon.service` ainsi que `sudo systemctl is-active --quiet census-gabon.service`.
- Configurer le tunnel Cloudflare pour acheminer le nom d'hôte public vers `http://localhost:3000`, puis vérifier que `cloudflared` reste actif après redémarrage.
- Créer la base Supabase/PostgreSQL et appliquer `schema.sql` avant le premier déploiement. Changez le mot de passe initial de l'administrateur avant d'exposer le service au public.

### Configurer GitHub

Dans **Settings → Secrets and variables → Actions**, ajouter ces variables du dépôt :

- `DEPLOY_HOST` : nom DNS ou adresse du serveur SSH.
- `DEPLOY_USER` : compte SSH de déploiement.
- `DEPLOY_PATH` : chemin absolu, par exemple `/opt/census-gabon`.
- `DEPLOY_HEALTHCHECK_URL` (facultatif) : URL publique complète du site Cloudflare; si renseignée, le workflow la vérifie après le déploiement.

Ajouter ces secrets du dépôt :

- `DEPLOY_SSH_PRIVATE_KEY` : clé privée dédiée au déploiement.
- `DEPLOY_KNOWN_HOSTS` : entrée de clé d'hôte SSH vérifiée pour `DEPLOY_HOST`.

Un push sur `main` qui modifie `1 census-gabon.zip` déclenche le déploiement. Il est aussi possible de le lancer manuellement depuis l'onglet **Actions**.
