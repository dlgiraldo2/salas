begin;

-- Los metadatos son opcionales para conservar las salas existentes.
alter table public.rooms
  add column capacity integer check (capacity between 1 and 10000),
  add column location text check (length(location) <= 200),
  add column equipment text check (length(equipment) <= 300);

grant insert (capacity, location, equipment) on public.rooms to authenticated;

create function private.normalize_member_role(input text)
returns text
language sql immutable set search_path = ''
as $$
  select case lower(btrim(coalesce(input, '')))
    when '' then 'member'
    when 'member' then 'member'
    when 'colaborador' then 'member'
    when 'admin' then 'admin'
    when 'administrador' then 'admin'
  end
$$;

revoke all on function private.normalize_member_role(text) from public, anon, authenticated;

-- La misma transacción valida los roles y deriva la empresa del administrador.
create or replace function public.register_company_members(members jsonb)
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
        btrim(value->>'area') as area,
        private.normalize_member_role(value->>'role') as member_role
      from jsonb_array_elements(members) with ordinality
    )
    select i.position, issue.message
    from input i
    cross join lateral (values
      (coalesce(length(i.name), 0) not between 1 and 100, 'El nombre debe tener entre 1 y 100 caracteres.'),
      (coalesce(length(i.area), 0) not between 1 and 100, 'El área debe tener entre 1 y 100 caracteres.'),
      (coalesce(i.email, '') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
        or length(i.email) > 254, 'El correo no es válido.'),
      (i.member_role is null, 'El rol debe ser colaborador o administrador.'),
      ((select count(*) from input d where d.email = i.email) > 1, 'El correo se repite en la carga.'),
      (exists (select 1 from public.profiles p where lower(btrim(p.email)) = i.email),
        'El correo no está disponible.')
    ) issue(invalid, message)
    where issue.invalid
    order by i.position, issue.message;

  -- RETURN QUERY acumula los errores antes de decidir si se inserta el lote.
  if found then return; end if;

  insert into public.profiles (company_id, name, email, area, role)
  select tenant, btrim(value->>'name'), lower(btrim(value->>'email')), btrim(value->>'area'), private.normalize_member_role(value->>'role')
  from jsonb_array_elements(members);
end;
$$;

commit;
