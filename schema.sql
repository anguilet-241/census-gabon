-- À exécuter dans Supabase (SQL Editor) ou sur votre serveur PostgreSQL 13+
create table if not exists records (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  type text not null check (type in ('menage','ilot','batiment','vehicule','signalement','cadastre','lits')),
  status text not null check (status in ('complet','en_pause','valide','archive','ouvert','resolu')),
  data jsonb not null default '{}'
);
-- RLS activé sans règle : aucun accès public ; seul le serveur (clé secrète) lit et écrit.
alter table records enable row level security;

create table if not exists users (
  email text primary key,
  password_hash text not null,
  role text not null check (role in ('admin','agent')),
  must_change boolean not null default true
);
alter table users enable row level security;
