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

create table if not exists login_attempts (
  ip text primary key,
  window_started bigint not null,
  attempts integer not null check (attempts >= 0)
);
alter table login_attempts enable row level security;
grant select, insert, update, delete on public.users, public.records, public.login_attempts to service_role;

create or replace function public.census_allow_login(
  p_ip text,
  p_now bigint,
  p_cutoff bigint,
  p_max_attempts integer
) returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  current_attempts integer;
begin
  insert into public.login_attempts as existing (ip, window_started, attempts)
  values (p_ip, p_now, 1)
  on conflict (ip) do update
    set attempts = case
          when existing.window_started <= p_cutoff then 1
          else existing.attempts + 1
        end,
        window_started = case
          when existing.window_started <= p_cutoff then p_now
          else existing.window_started
        end
  returning attempts into current_attempts;
  return current_attempts <= p_max_attempts;
end;
$$;

revoke all on function public.census_allow_login(text, bigint, bigint, integer) from public;
revoke all on function public.census_allow_login(text, bigint, bigint, integer) from anon, authenticated;
grant execute on function public.census_allow_login(text, bigint, bigint, integer) to service_role;
