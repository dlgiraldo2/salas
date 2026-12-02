begin;

create table private.salas_sessions (
  session_id uuid primary key references auth.sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  last_activity_at timestamptz not null default clock_timestamp()
);

alter table private.salas_sessions enable row level security;
revoke all on private.salas_sessions from public, anon, authenticated;

create function public.start_salas_session(auth_session_id uuid, account_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  insert into private.salas_sessions (session_id, user_id)
  select s.id, s.user_id
  from auth.sessions s
  where s.id = auth_session_id and s.user_id = account_id
  on conflict (session_id) do nothing;

  return exists (
    select 1
    from private.salas_sessions s
    where s.session_id = auth_session_id
      and s.user_id = account_id
      and s.last_activity_at > clock_timestamp() - interval '30 minutes'
  );
end;
$$;

create function private.salas_session_is_active()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from private.salas_sessions s
    where s.session_id = (auth.jwt()->>'session_id')::uuid
      and s.user_id = auth.uid()
      and s.last_activity_at > statement_timestamp() - interval '30 minutes'
  );
$$;

create function public.touch_salas_session()
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  update private.salas_sessions s
  set last_activity_at = greatest(s.last_activity_at, clock_timestamp())
  where s.session_id = (auth.jwt()->>'session_id')::uuid
    and s.user_id = auth.uid()
    and s.last_activity_at > clock_timestamp() - interval '30 minutes';

  return found;
end;
$$;

create function public.end_salas_session()
returns void
language sql security definer set search_path = ''
as $$
  update private.salas_sessions s
  set last_activity_at = '-infinity'
  where s.session_id = (auth.jwt()->>'session_id')::uuid
    and s.user_id = auth.uid();
$$;

revoke all on function public.start_salas_session(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.start_salas_session(uuid, uuid) to service_role;

revoke all on function private.salas_session_is_active(),
  public.touch_salas_session(), public.end_salas_session()
  from public, anon;
grant execute on function public.touch_salas_session(),
  public.end_salas_session() to authenticated;

create or replace function private.current_profile()
returns table (profile_id uuid, company_id uuid, role text)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.company_id, p.role
  from public.profiles p
  where p.auth_user_id = (select auth.uid())
    and (select private.salas_session_is_active());
$$;

create or replace function public.activate_company_profile()
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  account_id uuid := auth.uid();
  verified_email text;
begin
  if account_id is null or not private.salas_session_is_active() then
    return false;
  end if;

  if exists (
    select 1 from public.profiles p where p.auth_user_id = account_id
  ) then
    return true;
  end if;

  select lower(btrim(u.email)) into verified_email
  from auth.users u
  where u.id = account_id
    and u.email_confirmed_at is not null
    and u.raw_app_meta_data->>'salas_provisioned' = 'true';

  update public.profiles p
  set auth_user_id = account_id
  where lower(btrim(p.email)) = verified_email and p.auth_user_id is null;

  return found;
end;
$$;

commit;