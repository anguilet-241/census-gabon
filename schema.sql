-- À exécuter dans Supabase (SQL Editor) ou sur votre serveur PostgreSQL 13+
create table if not exists records (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  type text not null check (type in ('menage','ilot','batiment','vehicule','signalement','cadastre','lits','zone')),
  status text not null check (status in ('complet','en_pause','valide','archive','ouvert','resolu')),
  province text,
  created_by text,
  data jsonb not null default '{}'
);
alter table records add column if not exists province text;
alter table records add column if not exists created_by text;
alter table records drop constraint if exists records_type_check;
alter table records add constraint records_type_check
  check (type in ('menage','ilot','batiment','vehicule','signalement','cadastre','lits','zone'));
create index if not exists records_province_created_at_idx on records (province, created_at desc);
-- RLS activé sans règle : aucun accès public ; seul le serveur (clé secrète) lit et écrit.
alter table records enable row level security;

create table if not exists users (
  email text primary key,
  password_hash text not null,
  role text not null check (role in ('admin','administration','agent')),
  province text,
  must_change boolean not null default true
);
alter table users add column if not exists province text;
alter table users drop constraint if exists users_role_check;
alter table users add constraint users_role_check
  check (role in ('admin','administration','agent'));
alter table users enable row level security;
