import { cancelReservation } from './actions';
import { ReservationForm, type Reservation, type Room } from './reservation-form';
import { loadWorkspace, Workspace } from './workspace';
import { ReservationFeedback } from './reservation-feedback';
import Link from 'next/link';
import styles from './workspace.module.css';

const dateFormat = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota', hourCycle: 'h23',
});
const dayFormat = new Intl.DateTimeFormat('es-CO', {
  weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Bogota',
});
const timeFormat = new Intl.DateTimeFormat('es-CO', {
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Bogota',
});

function reservationTime(reservation: Reservation) {
  const start = new Date(reservation.starts_at);
  const end = new Date(reservation.ends_at);
  const day = dayFormat.format(start);
  // Si una reserva cruza medianoche, ambos días deben quedar visibles.
  if (day !== dayFormat.format(end)) return dateFormat.formatRange(start, end);
  return `${day[0].toUpperCase()}${day.slice(1)} · ${timeFormat.format(start)}–${timeFormat.format(end)}`;
}

function ReservationList({ reservations, rooms, owner, title, caption }: {
  reservations: Reservation[]; rooms: Map<string, Room>; owner: string;
  title: string; caption: string;
}) {
  return (
    <section className={styles.stack}>
      <div><h2>{title}</h2><p className={styles.hint}>{reservations.length} {reservations.length === 1 ? 'reserva' : 'reservas'} · {caption}</p></div>
      {reservations.length === 0 ? <p className={styles.empty}>No hay reservas para mostrar.</p> : (
        <ul className={styles.stack}>
          {reservations.map((reservation) => {
            const active = reservation.status === 'active';
            const own = reservation.profile_id === owner;
            return (
              <li key={reservation.id} className={styles.card}>
                <p className={`${styles.badge} ${active ? styles.active : ''}`}>{active ? 'Activa' : 'Cancelada'}</p>
                <h3>{rooms.get(reservation.room_id)?.name ?? 'Sala'}</h3>
                <p>{reservationTime(reservation)}</p>
                <p className={styles.lead}>Creada por {reservation.creator?.name ?? 'Nombre no disponible'}{own ? ' · Tú' : ''}</p>
                {reservation.cancelled_at && <p className={styles.hint}>Cancelada el {dateFormat.format(new Date(reservation.cancelled_at))}</p>}
                {own && active && (
                  <div className={styles.cardActions}>
                    <Link prefetch={false} className={styles.textLink} href={`/?edit=${reservation.id}#editar-reserva`}>Editar</Link>
                    <form action={cancelReservation}>
                      <input type="hidden" name="reservationId" value={reservation.id} />
                      <button>Cancelar</button>
                    </form>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default async function HomePage({ searchParams }: {
  searchParams: Promise<{ result?: string; edit?: string }>;
}) {
  const { result, edit } = await searchParams;
  const { supabase, profile, company } = await loadWorkspace();
  const admin = profile?.role === 'admin';

  const [rooms, reservations] = await Promise.all([
    supabase.from('rooms').select('*').order('name').overrideTypes<Room[], { merge: false }>(),
    supabase.from('reservations')
      .select('id, room_id, profile_id, starts_at, ends_at, status, cancelled_at, creator:profiles(name)')
      .order('starts_at').overrideTypes<Reservation[], { merge: false }>(),
  ]);

  const roomList = rooms.data ?? [];
  const roomMap = new Map(roomList.map((room) => [room.id, room]));
  const all = reservations.data ?? [];
  const selected = all.find(r => r.id === edit && r.profile_id === profile?.id && r.status === 'active');
  const title = admin ? 'Reservas de la empresa' : 'Mis reservas';

  return (
    <Workspace name={profile?.name} company={company} admin={admin}
      footer={admin ? 'Salas · Los datos se limitan a tu empresa.' : 'Salas · Solo se muestran tus propias reservas.'}>
      <div className={styles.pageHeading}>
        <div><h1>{title}</h1><p className={styles.lead}>{admin
          ? `Todas las reservas de ${company}, en un solo lugar.`
          : 'Crea una reserva, consulta tu historial y modifica tus próximas reuniones.'}</p></div>
        {admin && <Link prefetch={false} href="/report" className={styles.button}>Reporte de ocupación</Link>}
      </div>
      <ReservationFeedback result={result} />
      {!profile || !company || rooms.error || reservations.error ? (
        <p role="alert" className={styles.feedback}>No se pudieron cargar los datos de esta cuenta.</p>
      ) : (
        <>
          <div className={styles.reservationGrid}>
            <ReservationForm rooms={roomList} />
            <div className={styles.section}>
              {admin ? (
                <ReservationList reservations={all} rooms={roomMap} owner={profile.id} title="Listado de reservas" caption="Ordenadas por fecha" />
              ) : (
                <>
                  <ReservationList reservations={all.filter(r => r.status === 'active')} rooms={roomMap} owner={profile.id} title="Próximas reservas" caption="Solo las creadas por ti" />
                  <ReservationList reservations={all.filter(r => r.status === 'cancelled')} rooms={roomMap} owner={profile.id} title="Historial de reservas" caption="Las reservas canceladas no se pueden editar" />
                </>
              )}
            </div>
          </div>
          {selected && (
            <section id="editar-reserva" className={styles.reservationGrid}>
              <div className={`${styles.stack} ${styles.editIntro}`}><h2>Editar una reserva</h2>
                <p>Reserva seleccionada: {roomMap.get(selected.room_id)?.name ?? 'Sala'}</p>
                <p>{reservationTime(selected)}</p>
                <p className={styles.hint}>Los cambios se guardan si la sala sigue disponible.</p>
              </div>
              <ReservationForm key={selected.id} rooms={roomList} reservation={selected} />
            </section>
          )}
          {admin && (
            <section className={`${styles.panel} ${styles.stack}`}>
              <h3>Administración de {company}</h3>
              <p className={styles.lead}>Gestiona los recursos y accesos de tu empresa.</p>
              <div className={styles.adminLinks}>
                <Link prefetch={false} href="/admin#crear-sala" className={styles.button}>Crear sala</Link>
                <Link prefetch={false} href="/admin#alta-usuario" className={styles.button}>Dar de alta un usuario</Link>
                <Link prefetch={false} href="/admin#carga-csv" className={styles.button}>Cargar usuarios por CSV</Link>
              </div>
            </section>
          )}
        </>
      )}
    </Workspace>
  );
}
