begin;

create extension if not exists btree_gist with schema extensions;

alter table public.reservations
  add constraint reservations_no_active_overlap
  exclude using gist (
    room_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  )
  where (status = 'active');

grant insert (company_id, name) on public.rooms to authenticated;

create policy room_insert_admin on public.rooms
for insert to authenticated
with check (
  company_id = (select company_id from private.current_profile())
  and (select role from private.current_profile()) = 'admin'
);

grant insert (company_id, room_id, profile_id, starts_at, ends_at)
on public.reservations to authenticated;

grant update (room_id, starts_at, ends_at, status)
on public.reservations to authenticated;

create policy reservation_insert_own on public.reservations
for insert to authenticated
with check (
  company_id = (select company_id from private.current_profile())
  and profile_id = (select profile_id from private.current_profile())
  and status = 'active'
);

create policy reservation_update_own_active on public.reservations
for update to authenticated
using (
  company_id = (select company_id from private.current_profile())
  and profile_id = (select profile_id from private.current_profile())
  and status = 'active'
)
with check (
  company_id = (select company_id from private.current_profile())
  and profile_id = (select profile_id from private.current_profile())
);

create function private.record_reservation_cancellation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'active' and new.status = 'cancelled' then
    if row(new.room_id, new.starts_at, new.ends_at)
       is distinct from row(old.room_id, old.starts_at, old.ends_at) then
      raise exception 'La sala y el horario deben conservarse al cancelar.';
    end if;

    new.cancelled_at := statement_timestamp();
  end if;

  return new;
end;
$$;

create trigger record_reservation_cancellation
before update on public.reservations
for each row execute function private.record_reservation_cancellation();

commit;