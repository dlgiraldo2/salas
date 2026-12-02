begin;

do $$
declare
  tenant_a uuid := gen_random_uuid();
  tenant_b uuid := gen_random_uuid();
  account_a uuid := gen_random_uuid();
  account_b uuid := gen_random_uuid();
  account_member uuid := gen_random_uuid();
  session_a uuid := gen_random_uuid();
  session_member uuid := gen_random_uuid();
  other_session_a uuid := gen_random_uuid();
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
  insert into auth.sessions (id, user_id, created_at, updated_at)
  values (session_a, account_a, now(), now()), (session_member, account_member, now(), now()),
    (other_session_a, account_a, now(), now());
  if public.start_salas_session(session_a, account_member)
    or not public.start_salas_session(session_a, account_a)
    or not public.start_salas_session(session_member, account_member)
    or not public.start_salas_session(other_session_a, account_a) then
    raise exception 'Falló el registro de sesiones de Salas';
  end if;
  insert into public.companies (id, name) values (tenant_a, 'Pruebas A'), (tenant_b, 'Pruebas B');
  insert into public.profiles (id, auth_user_id, company_id, name, email, area, role)
  values (admin_a, account_a, tenant_a, 'Admin A', 'a-' || suffix, 'Operaciones', 'admin'),
    (admin_b, account_b, tenant_b, 'Admin B', 'b-' || suffix, 'Otra empresa', 'admin'),
    (member_a, null, tenant_a, 'Miembro A', 'member-' || suffix, 'Compras', 'member');
  insert into public.rooms (id, company_id, name)
  values (room_a, tenant_a, 'Sala A'), (room_b, tenant_b, 'Sala B');

  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', account_a, 'session_id', session_a)::text, true);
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

  -- Los metadatos mantienen la política de inserción y los roles explícitos se validan en SQL.
  insert into public.rooms (company_id, name, capacity, location, equipment)
    values (tenant_a, 'Sala equipada', 8, 'Planta 1', 'Pantalla');
  if not exists (select 1 from public.rooms where company_id = tenant_a and capacity = 8) then
    raise exception 'No se conservaron los metadatos de sala';
  end if;
  begin
    insert into public.rooms (company_id, name, capacity) values (tenant_b, 'Sala ajena', 8);
    raise exception 'Se pudo crear una sala en otra empresa';
  exception when insufficient_privilege then null;
  end;

  select count(*) into issue_count from public.register_company_members(jsonb_build_array(
    jsonb_build_object('name', 'Otro admin', 'email', 'new-admin-' || suffix, 'area', 'TI', 'role', 'administrador'),
    jsonb_build_object('name', 'Otro usuario', 'email', 'new-user-' || suffix, 'area', 'TI', 'role', 'superadmin')
  )) where row_number = 2;
  if issue_count <> 1 or exists (select 1 from public.profiles where email = 'new-admin-' || suffix) then
    raise exception 'No se rechazó un rol inválido de forma atómica';
  end if;

  select count(*) into issue_count from public.register_company_members(jsonb_build_array(
    jsonb_build_object('name', 'Otro admin', 'email', 'new-admin-' || suffix, 'area', 'TI', 'role', 'administrador')
  ));
  if issue_count <> 0 or not exists (
    select 1 from public.profiles where email = 'new-admin-' || suffix and company_id = tenant_a and role = 'admin'
  ) then raise exception 'No se conservó el rol administrador de la empresa'; end if;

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

  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', account_member, 'session_id', session_member)::text, true);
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

  -- Simula el paso del tiempo sin esperar treinta minutos.
  update private.salas_sessions set last_activity_at = statement_timestamp() - interval '30 minutes'
  where session_id = session_a;
  if public.start_salas_session(session_a, account_a) then
    raise exception 'Se pudo volver a registrar una sesión vencida';
  end if;

  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', account_a, 'session_id', session_a)::text, true);
  set local role authenticated;
  if public.touch_salas_session() or public.activate_company_profile()
    or exists (select 1 from public.reservations) then
    raise exception 'La sesión vencida permitió actividad, activación o lectura';
  end if;
  begin
    perform public.company_occupancy('2090-02-01');
    raise exception 'La sesión vencida pudo consultar el reporte';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.register_company_members('[]');
    raise exception 'La sesión vencida pudo acceder al alta';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.rooms (company_id, name) values (tenant_a, 'Sesión vencida');
    raise exception 'La sesión vencida pudo crear una sala';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.start_salas_session(session_a, account_a);
    raise exception 'El usuario pudo llamar a la función reservada al servidor';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', account_a, 'session_id', other_session_a)::text, true);
  if not public.touch_salas_session() or not exists (select 1 from public.reservations) then
    raise exception 'La expiración afectó a otra sesión de la misma cuenta';
  end if;
  perform public.end_salas_session();
  if public.touch_salas_session() or exists (select 1 from public.reservations) then
    raise exception 'El cierre manual dejó la sesión activa';
  end if;
  reset role;
end
$$;

rollback;
