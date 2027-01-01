# Census Gabon (prototype)

## Démarrer (Node.js 18+)
1. `node server.js`
2. Ouvrez http://localhost:3000
3. Connectez-vous : programmeur241@gmail.com / 0000000000, puis créez votre mot de passe.

Faites cette première connexion **avant** de mettre le site en ligne, ainsi que celle de chaque nouveau compte dès sa création.
Mot de passe oublié : `node outils/reinitialiser.js adresse@mail`

## Sceau
Déposez l'image officielle dans `public/img/sceau.png`. Son usage doit être autorisé.

## Supabase
1. Exécutez `schema.sql` dans le SQL Editor.
2. Dans `.env` : `DB_DRIVER=supabase`, `SUPABASE_URL=...`, `SUPABASE_KEY=...` (clé secrète, à ne jamais publier).
3. Redémarrez.

## Vos serveurs physiques
Installez PostgreSQL, exécutez `schema.sql`, `npm install pg`, puis dans `.env` :
`DB_DRIVER=postgres` et `DATABASE_URL=...`.
Les données et les comptes ne sont pas transférés automatiquement : exportez-les de Supabase (pg_dump) et importez-les.

## Limites
- Les comptes agents se créent avec « + Compte » ; ils voient toutes les fiches.
- « Signalements » enregistre seulement : aucune alerte n'est envoyée à la gendarmerie.
- Pas de scanner 3D, de carte satellite ni de mode hors connexion.
- Avant de vraies données personnelles : HTTPS, sauvegardes et autorisation des autorités compétentes.
