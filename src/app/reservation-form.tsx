'use client';

import { useState } from 'react';
import Link from 'next/link';
import { saveReservation } from './actions';
import styles from './workspace.module.css';

export type Room = { id: string; name: string; capacity?: number | null; location?: string | null; equipment?: string | null };
export type Reservation = {
  id: string; room_id: string; profile_id: string; starts_at: string; ends_at: string;
  cancelled_at: string | null; status: string; creator: { name: string } | null;
};

const dateTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function toFields(value?: string) {
  return value ? dateTime.format(new Date(value)).split(' ') : ['', ''];
}

export function ReservationForm({ rooms, reservation, owner, inAdmin }: {
  rooms: Room[]; reservation?: Reservation; owner?: string; inAdmin?: boolean;
}) {
  const [roomId, setRoomId] = useState(reservation?.room_id ?? rooms[0]?.id ?? '');
  const room = rooms.find(({ id }) => id === roomId);
  const roomDetails = [room?.location, room?.equipment].filter(Boolean).join(' · ');
  const [date, start] = toFields(reservation?.starts_at);
  const [endDate, end] = toFields(reservation?.ends_at);
  const [otherDay, setOtherDay] = useState(Boolean(endDate && endDate !== date));

  return (
    <section className={`${styles.panel} ${styles.stack}`}>
      <div><h2>{reservation ? 'Editar reserva' : 'Nueva reserva'}</h2>
        <p className={styles.lead}>{reservation ? 'Actualiza la sala, la fecha o el horario.' : 'Elige una sala y define el horario.'}</p></div>
      {rooms.length === 0 ? <p>Aún no hay salas disponibles.</p> : (
        <form action={saveReservation} className={styles.form}>
          {reservation && <input type="hidden" name="reservationId" value={reservation.id} />}
          {inAdmin && <input type="hidden" name="returnToAdmin" value="1" />}
          <label className={styles.field}>Sala
            <select name="roomId" value={roomId} onChange={e => setRoomId(e.target.value)} required>
              {rooms.map((option) => <option key={option.id} value={option.id}>
                {option.name}{option.capacity ? ` · ${option.capacity} personas` : ''}
              </option>)}
            </select>
            {roomDetails && <span className={styles.hint}>{roomDetails}</span>}
          </label>
          <label className={styles.field}>Fecha<input name="date" type="date" defaultValue={date} required />
            <span className={styles.hint}>Selecciona el día de inicio.</span>
          </label>
          <div className={styles.columns}>
            <label className={styles.field}>Desde<input name="startTime" type="time" defaultValue={start} required /></label>
            <label className={styles.field}>Hasta<input name="endTime" type="time" defaultValue={end} required /></label>
          </div>
          {/* La fecha adicional conserva las reservas que atraviesan la medianoche. */}
          <div>
            <label className={styles.hint}><input type="checkbox" checked={otherDay} onChange={e => setOtherDay(e.target.checked)} /> Termina en otra fecha</label>
            <p className={styles.hint}>Los horarios corresponden a la hora de Colombia.</p>
          </div>
          {otherDay && <label className={styles.field}>Fecha de fin<input name="endDate" type="date" defaultValue={endDate} required /></label>}
          {owner && <p className={styles.hint}>La reserva se creará a nombre de {owner}.</p>}
          <button className={styles.primary}>{reservation ? 'Guardar cambios' : 'Crear reserva'}</button>
          {reservation && <Link prefetch={false} href="/" className={styles.button}>Descartar cambios</Link>}
        </form>
      )}
    </section>
  );
}
