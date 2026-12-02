begin;

do $$
declare
  cuenta record;
  usuario_id uuid;
  sesion_id uuid;
  empresa_visible text;
  perfiles_visibles integer;
  salas_visibles integer;
  reservas_visibles integer;
begin
  for cuenta in
    select * from (values
      ('admin.a@example.com',       'Empresa A', 2),
      ('colaborador.a@example.com', 'Empresa A', 1),
      ('admin.b@example.com',       'Empresa B', 2),
      ('colaborador.b@example.com', 'Empresa B', 1)
    ) as datos(correo, empresa, cantidad)
  loop
    select id into strict usuario_id
    from auth.users
    where email = cuenta.correo;

    insert into auth.sessions (id, user_id, created_at, updated_at)
    values (gen_random_uuid(), usuario_id, now(), now()) returning id into sesion_id;
    perform public.start_salas_session(sesion_id, usuario_id);
    perform set_config('request.jwt.claims',
      jsonb_build_object('sub', usuario_id, 'session_id', sesion_id)::text, true);
    set local role authenticated;

    select string_agg(name, ', ' order by name) into empresa_visible
    from public.companies;

    select count(*) into perfiles_visibles from public.profiles;
    select count(*) into salas_visibles from public.rooms;
    select count(*) into reservas_visibles from public.reservations;

    reset role;

    if empresa_visible is distinct from cuenta.empresa
      or perfiles_visibles <> cuenta.cantidad
      or salas_visibles <> 1
      or reservas_visibles <> cuenta.cantidad
    then
      raise exception 'Falló %: empresa=%, perfiles=%, salas=%, reservas=%',
        cuenta.correo, empresa_visible, perfiles_visibles,
        salas_visibles, reservas_visibles;
    end if;
  end loop;
end
$$;

select '4 de 4 cuentas pasaron la prueba de aislamiento' as resultado;

rollback;