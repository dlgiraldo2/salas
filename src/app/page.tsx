import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { cancelReservation, createRoom, saveReservation } from './actions';
import { MembersForm } from './members-form';

type Room = { id: string; name: string };
type Reservation = {
  id: string;
  room_id: string;
  profile_id: string;
  starts_at: string;
  ends_at: string;
  cancelled_at: string | null;
  status: string;
  creator: { name: string } | null;
};

const dateFormat = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/Bogota',
});

const inputDateFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Bogota',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const messages = new Map([
  ['created', 'Reserva creada.'],
  ['updated', 'Reserva actualizada.'],
  ['cancelled', 'Reserva cancelada. Puedes consultarla en el historial.'],
  ['room', 'Sala creada.'],
    ['missing-room', 'Selecciona una sala para continuar.'],
    ['invalid-dates', 'Completa una fecha y hora válidas para el inicio y el fin.'],
    ['invalid-range', 'La fecha y hora de fin deben ser posteriores al inicio.'],
  ['conflict', 'La sala ya está reservada durante parte de ese horario.'],
  ['error', 'No se pudo completar la operación. Revisa los datos e intenta de nuevo.'],
]);

function toInputDate(value: string) {
  const parts = Object.fromEntries(
    inputDateFormat.formatToParts(new Date(value)).map(({ type, value }) => [type, value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

function ReservationForm({ rooms, reservation }: { rooms: Room[]; reservation?: Reservation }) {
  return (
    <form action={saveReservation} className="grid gap-3">
      {reservation && <input type="hidden" name="reservationId" value={reservation.id} />}

      <label>
        Sala
        <select
          name="roomId"
          defaultValue={reservation?.room_id ?? rooms[0]?.id}
          required
          className="block w-full rounded border p-2"
        >
          {rooms.map((room) => (
            <option key={room.id} value={room.id}>{room.name}</option>
          ))}
        </select>
      </label>

      <label>
        Inicio (hora de Colombia)
        <input
          type="datetime-local"
          name="startsAt"
          defaultValue={reservation && toInputDate(reservation.starts_at)}
          required
          className="block w-full rounded border p-2"
        />
      </label>

      <label>
        Fin (hora de Colombia)
        <input
          type="datetime-local"
          name="endsAt"
          defaultValue={reservation && toInputDate(reservation.ends_at)}
          required
          className="block w-full rounded border p-2"
        />
      </label>

      <button className="w-fit rounded bg-blue-700 px-4 py-2 text-white">
        {reservation ? 'Guardar cambios' : 'Crear reserva'}
      </button>
    </form>
  );
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ result?: string }>;
}) {
  const { result } = await searchParams;
  const supabase = await createSupabaseServerClient();
  const { data: auth, error } = await supabase.auth.getClaims();
  const userId = auth?.claims?.sub;

  if (error || !userId) redirect('/login');

  const [profile, company, rooms, reservations] = await Promise.all([
    supabase.from('profiles').select('id, name, role').eq('auth_user_id', userId).single(),
    supabase.from('companies').select('name').single(),
    supabase.from('rooms').select('id, name').order('name'),
    supabase
        .from('reservations')
        .select('id, room_id, profile_id, starts_at, ends_at, status, cancelled_at, creator:profiles(name)')
        .order('starts_at')
        .overrideTypes<Reservation[], { merge: false }>(),
  ]);

  async function signOut() {
    'use server';
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut({ scope: 'local' });
    redirect('/login');
  }

  const message = messages.get(result ?? '');

  const isError =
  result === 'missing-room' ||
  result === 'invalid-dates' ||
  result === 'invalid-range' ||
  result === 'conflict' ||
  result === 'error';

  return (
    <main className="mx-auto w-full max-w-2xl space-y-6 p-8">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Salas</h1>
        <form action={signOut}>
          <button className="rounded border px-4 py-2">Cerrar sesión</button>
        </form>
      </header>

     {message && (
  <p
    id="reservation-feedback"
    role={isError ? 'alert' : 'status'}
    className={`scroll-mt-4 rounded border p-3 ${
      isError
        ? 'border-red-500 bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-100'
        : ''
    }`}
  >
    {message}
  </p>
)}

      {profile.error || company.error || rooms.error || reservations.error ? (
        <p role="alert">No se pudieron cargar los datos de esta cuenta.</p>
      ) : (
        <>
          <p>
            {profile.data.name} · {company.data.name} ·{' '}
            {profile.data.role === 'admin' ? 'Administrador' : 'Colaborador'}
          </p>

          {profile.data.role === 'admin' && (
            <section className="space-y-3">
              <h2 className="text-lg font-semibold">Administración</h2>
              <Link className="inline-block underline" href="/report">Ver reporte mensual de ocupación</Link>
              <form action={createRoom} className="space-y-2 rounded border p-4">
                <label>
                  Nombre de la nueva sala
                  <input name="name" required maxLength={100} className="block w-full rounded border p-2" />
                </label>
                <button className="rounded border px-4 py-2">Crear sala</button>
              </form>
              <MembersForm />
              <MembersForm batch />
            </section>
          )}

          <section className="space-y-3 rounded border p-4">
            <h2 className="text-lg font-semibold">Nueva reserva</h2>
            {rooms.data.length > 0
              ? <ReservationForm rooms={rooms.data} />
              : <p>Aún no hay salas disponibles.</p>}
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Reservas ({reservations.data.length})</h2>
            {reservations.data.length === 0 && <p>No hay reservas para mostrar.</p>}

            <ul className="space-y-3">
              {reservations.data.map((reservation) => (
                <li key={reservation.id} className="space-y-2 rounded border p-4">
                  <p className="font-medium">
                    {rooms.data.find((room) => room.id === reservation.room_id)?.name ?? 'Sala'}
                  </p>
                  <p className="text-sm">
                    Creada por: {reservation.creator?.name ?? 'Nombre no disponible'}
                </p>
                  <p>
                    {dateFormat.formatRange(new Date(reservation.starts_at), new Date(reservation.ends_at))}
                    {' · '}{reservation.status === 'active' ? 'Activa' : 'Cancelada'}
                  </p>
                  {reservation.cancelled_at && (
                    <p className="text-sm">Cancelada el {dateFormat.format(new Date(reservation.cancelled_at))}</p>
                  )}

                  {reservation.profile_id === profile.data.id && reservation.status === 'active' && (
                    <>
                      <details>
                        <summary className="cursor-pointer">Editar reserva</summary>
                        <div className="pt-3">
                          <ReservationForm rooms={rooms.data} reservation={reservation} />
                        </div>
                      </details>
                      <form action={cancelReservation}>
                        <input type="hidden" name="reservationId" value={reservation.id} />
                        <button className="rounded border px-3 py-1">Cancelar reserva</button>
                      </form>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </main>
  );
}
