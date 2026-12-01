begin;

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null
);

create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  company_id uuid not null references public.companies(id),
  name text not null,
  email text not null unique,
  area text not null,
  role text not null check (role in ('admin', 'member')),
  unique (company_id, id)
);

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  name text not null,
  unique (company_id, id)
);

create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  room_id uuid not null,
  profile_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'active' check (status in ('active', 'cancelled')),
  cancelled_at timestamptz,
  foreign key (company_id, room_id) references public.rooms(company_id, id),
  foreign key (company_id, profile_id) references public.profiles(company_id, id),
  check (ends_at > starts_at),
  check ((status = 'cancelled') = (cancelled_at is not null))
);

create schema if not exists private;
grant usage on schema private to authenticated;

create function private.current_profile()
returns table (profile_id uuid, company_id uuid, role text)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.company_id, p.role
  from public.profiles as p
  where p.auth_user_id = (select auth.uid());
$$;

revoke all on function private.current_profile() from public, anon;
grant execute on function private.current_profile() to authenticated;

alter table public.companies enable row level security;
alter table public.profiles enable row level security;
alter table public.rooms enable row level security;
alter table public.reservations enable row level security;

revoke all on public.companies, public.profiles, public.rooms, public.reservations
from public, anon, authenticated;

grant select on public.companies, public.profiles, public.rooms, public.reservations
to authenticated;

create policy company_read on public.companies
for select to authenticated
using (id = (select company_id from private.current_profile()));

create policy room_read on public.rooms
for select to authenticated
using (company_id = (select company_id from private.current_profile()));

create policy profile_read on public.profiles
for select to authenticated
using (
  company_id = (select company_id from private.current_profile())
  and (
    id = (select profile_id from private.current_profile())
    or (select role from private.current_profile()) = 'admin'
  )
);

create policy reservation_read on public.reservations
for select to authenticated
using (
  company_id = (select company_id from private.current_profile())
  and (
    profile_id = (select profile_id from private.current_profile())
    or (select role from private.current_profile()) = 'admin'
  )
);

commit;