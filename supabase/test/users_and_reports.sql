begin;

do $$
declare
  tenant_a uuid := gen_random_uuid();
  tenant_b uuid := gen_random_uuid();
  account_a uuid := gen_random_uuid();
  account_b uuid := gen_random_uuid();
  account_member uuid := gen_random_uuid();
  admin_a uuid := gen_random_uuid();
  admin_b uuid := gen_random_uuid();
  member_a uuid := gen_random_uuid();
  room_a uuid := gen_random_uuid();
  room_b uuid := gen_random_uuid();
  suffix text := gen_random_uuid()::text || '@example.test';
  issue_count integer;
  report jsonb;
begin
  -- Todos los usuarios y las reservas son desechables y se revierten al terminar.
  insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
  values (account_a, 'a-' || suffix, now(), '{}'), (account_b, 'b-' || suffix, now(), '{}'),
    (account_member, 'member-' || suffix, now(), '{"salas_provisioned":true}');
  insert into public.companies (id, name) values (tenant_a, 'Pruebas A'), (tenant_b, 'Pruebas B');
  insert into public.profiles (id, auth_user_id, company_id, name, email, area, role)
  values (admin_a, account_a, tenant_a, 'Admin A', 'a-' || suffix, 'Operaciones', 'admin'),
    (admin_b, account_b, tenant_b, 'Admin B', 'b-' || suffix, 'Otra empresa', 'admin'),
    (member_a, null, tenant_a, 'Miembro A', 'member-' || suffix, 'Compras', 'member');
  insert into public.rooms (id, company_id, name)
  values (room_a, tenant_a, 'Sala A'), (room_b, tenant_b, 'Sala B');

  perform set_config('request.jwt.claim.sub', account_a::text, true);
  set local role authenticated;

  select count(*) into issue_count from public.register_company_members(jsonb_build_array(
    jsonb_build_object('name', 'Válido', 'email', 'valid-' || suffix, 'area', 'Operaciones'),
    jsonb_build_object('name', '', 'email', 'incorrecto', 'area', 'Operaciones')
  )) where row_number = 2;
  if issue_count <> 2 or exists (
    select 1 from public.profiles where email = 'valid-' || suffix
  ) then raise exception 'La carga inválida no se rechazó de forma atómica'; end if;

  select count(*) into issue_count from public.register_company_members((
    select jsonb_agg(jsonb_build_object(
      'name', 'Usuario ' || n, 'email', n || '-' || suffix, 'area', 'Operaciones'
    )) from generate_series(1, 4) n
  ));
  if issue_count <> 0 or (
    select count(*) from public.profiles where company_id = tenant_a and area = 'Operaciones'
  ) <> 5 then raise exception 'Falló la carga válida o el padrón'; end if;

  reset role;
  insert into public.reservations (company_id, room_id, profile_id, starts_at, ends_at)
  values (tenant_a, room_a, admin_a, '2090-01-31 23:30-05', '2090-02-01 00:30-05'),
    (tenant_a, room_a, member_a, '2090-02-01 00:30-05', '2090-02-01 01:30-05'),
    (tenant_b, room_b, admin_b, '2090-02-01 00:00-05', '2090-02-01 10:00-05');
  insert into public.reservations (company_id, room_id, profile_id, starts_at, ends_at, status, cancelled_at)
  values (tenant_a, room_a, admin_a, '2090-02-01 01:30-05', '2090-02-01 02:30-05', 'cancelled', now());

  set local role authenticated;
  select jsonb_object_agg(area, minutes) into report from public.company_occupancy('2090-02-01');
  if report is distinct from '{"Operaciones":30,"Otras áreas":60}'::jsonb then
    raise exception 'Reporte con umbral, límites de mes o aislamiento incorrecto: %', report;
  end if;

  perform set_config('request.jwt.claim.sub', account_member::text, true);
  -- Comprueba el resultado de la escritura con una consulta posterior.
  if not public.activate_company_profile() then
    raise exception 'La función no pudo activar el perfil';
  end if;
  if not exists (
    select 1 from public.profiles where id = member_a and auth_user_id = account_member
  ) then raise exception 'Falló la activación del perfil'; end if;

  begin
    perform public.company_occupancy('2090-02-01');
    raise exception 'El colaborador pudo consultar el reporte';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.register_company_members('[]');
    raise exception 'El colaborador pudo acceder al alta';
  exception when insufficient_privilege then null;
  end;
  reset role;
end
$$;

rollback;
