begin;

-- El correo identifica un único perfil, incluso si cambia el uso de mayúsculas.
create unique index profiles_email_normalized_key on public.profiles (lower(btrim(email)));
grant select (email, auth_user_id) on public.profiles to service_role;

create function public.register_company_members(members jsonb)
returns table (row_number integer, reason text)
language plpgsql security definer set search_path = ''
as $$
declare
  tenant uuid;
begin
  select p.company_id into tenant from private.current_profile() p where p.role = 'admin';
  if tenant is null then
    raise exception 'Acceso restringido a administradores.' using errcode = '42501';
  end if;

  if members is null or jsonb_typeof(members) <> 'array' then
    raise exception 'Carga inválida.' using errcode = '22023';
  end if;
  if jsonb_array_length(members) not between 1 and 500 then
    raise exception 'La carga debe tener entre 1 y 500 usuarios.' using errcode = '22023';
  end if;

  -- Serializa altas para informar duplicados incluso entre cargas simultáneas.
  lock table public.profiles in share row exclusive mode;

  return query
    with input as (
      select ordinality::integer as position,
        btrim(value->>'name') as name,
        lower(btrim(value->>'email')) as email,
        btrim(value->>'area') as area
      from jsonb_array_elements(members) with ordinality
    )
    select i.position, issue.message
    from input i
    cross join lateral (values
      (coalesce(length(i.name), 0) not between 1 and 100, 'El nombre debe tener entre 1 y 100 caracteres.'),
      (coalesce(length(i.area), 0) not between 1 and 100, 'El área debe tener entre 1 y 100 caracteres.'),
      (coalesce(i.email, '') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
        or length(i.email) > 254, 'El correo no es válido.'),
      ((select count(*) from input d where d.email = i.email) > 1, 'El correo se repite en la carga.'),
      (exists (select 1 from public.profiles p where lower(btrim(p.email)) = i.email),
        'El correo no está disponible.')
    ) issue(invalid, message)
    where issue.invalid
    order by i.position, issue.message;

  -- RETURN QUERY acumula los errores antes de decidir si se inserta el lote.
  if found then return; end if;

  insert into public.profiles (company_id, name, email, area, role)
  select tenant, btrim(value->>'name'), lower(btrim(value->>'email')), btrim(value->>'area'), 'member'
  from jsonb_array_elements(members);
end;
$$;

create function public.activate_company_profile()
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  account_id uuid := auth.uid();
  verified_email text;
begin
  if account_id is null then return false; end if;
  if exists (select 1 from public.profiles p where p.auth_user_id = account_id) then
    return true;
  end if;

  -- La sesión y la marca de aprovisionamiento proceden de Auth.
  select lower(btrim(u.email)) into verified_email
  from auth.users u
  where u.id = account_id and u.email_confirmed_at is not null
    and u.raw_app_meta_data->>'salas_provisioned' = 'true';

  update public.profiles p set auth_user_id = account_id
  where lower(btrim(p.email)) = verified_email and p.auth_user_id is null;

  return found;
end;
$$;

create function public.company_occupancy(report_month date)
returns table (area text, minutes numeric)
language plpgsql stable security invoker set search_path = ''
as $$
declare
  tenant uuid;
  month_start timestamptz;
  month_end timestamptz;
begin
  select p.company_id into tenant from private.current_profile() p where p.role = 'admin';
  if tenant is null then
    raise exception 'Acceso restringido a administradores.' using errcode = '42501';
  end if;
  if report_month is null or extract(day from report_month) <> 1
    or report_month not between date '0001-01-01' and date '9999-12-01' then
    raise exception 'Se requiere el primer día de un mes válido.' using errcode = '22023';
  end if;

  month_start := report_month::timestamp at time zone 'America/Bogota';
  month_end := (report_month + interval '1 month') at time zone 'America/Bogota';

  -- El umbral usa el padrón completo, incluidos quienes no reservaron en el mes.
  return query
    with roster as (
      select p.id, btrim(p.area) as name,
        count(*) over (partition by lower(btrim(p.area))) as headcount,
        min(btrim(p.area)) over (partition by lower(btrim(p.area))) as display_name
      from public.profiles p where p.company_id = tenant
    ),
    occupancy as (
      select case when p.headcount < 5 or lower(p.name) = 'otras áreas'
        then 'Otras áreas' else p.display_name end as area_label,
        extract(epoch from (least(r.ends_at, month_end) - greatest(r.starts_at, month_start))) / 60
          as occupied_minutes
      from public.reservations r join roster p on p.id = r.profile_id
      where r.company_id = tenant and r.status = 'active'
        and r.starts_at < month_end and r.ends_at > month_start
    )
    select o.area_label, round(sum(o.occupied_minutes), 2)
    from occupancy o group by o.area_label order by o.area_label;
end;
$$;

revoke all on function public.register_company_members(jsonb), public.activate_company_profile(),
  public.company_occupancy(date) from public, anon;
grant execute on function public.register_company_members(jsonb), public.activate_company_profile(),
  public.company_occupancy(date) to authenticated;

commit;
