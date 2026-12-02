import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createRoom } from '../actions';
import { MembersForm } from '../members-form';
import { ReservationFeedback } from '../reservation-feedback';
import { ReservationForm, type Room } from '../reservation-form';
import { loadWorkspace, Workspace } from '../workspace';
import styles from '../workspace.module.css';

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ result?: string }> }) {
  const { result } = await searchParams;
  const { supabase, profile, company } = await loadWorkspace();
  if (profile?.role !== 'admin') redirect('/');
  // Las salas antiguas siguen disponibles aunque sus metadatos sean nulos.
  const rooms = await supabase.from('rooms').select('*').order('name').overrideTypes<Room[], { merge: false }>();

  return (
    <Workspace name={profile.name} company={company} admin compact footer={`Salas · Administración limitada a tu empresa ${company}`}>
      <Link prefetch={false} href="/" className={styles.textLink}>← Volver a reservas</Link>
      <div><h1>Administración de {company}</h1><p className={styles.lead}>Gestiona las salas, los accesos y las reservas de tu empresa.</p></div>
      <ReservationFeedback result={result} />
      <div className={styles.adminGrid}>
        <form id="crear-sala" action={createRoom} className={`${styles.panel} ${styles.form}`}>
          <div><h2>Crear sala</h2><p className={styles.lead}>Añade un espacio disponible para reservar.</p></div>
          <label className={styles.field}>Nombre de la sala<input name="name" required maxLength={100} placeholder="Sala Este" /><span className={styles.hint}>Usa un nombre fácil de identificar.</span></label>
          <label className={styles.field}>Capacidad<input name="capacity" type="number" min={1} max={10000} placeholder="6" /><span className={styles.hint}>Número máximo de personas.</span></label>
          <label className={styles.field}>Ubicación<input name="location" maxLength={200} placeholder="Planta 1 · Ala este" /><span className={styles.hint}>Indica dónde se encuentra la sala.</span></label>
          <label className={styles.field}>Equipamiento<input name="equipment" maxLength={300} placeholder="Pantalla, pizarra y videollamada" /><span className={styles.hint}>Separa los recursos con comas.</span></label>
          <button className={styles.primary}>Crear sala</button>
        </form>
        <MembersForm />
        <MembersForm batch />
        {rooms.error ? <p role="alert" className={styles.feedback}>No se pudieron cargar las salas.</p> : <ReservationForm rooms={rooms.data} owner={profile.name} inAdmin />}
      </div>
    </Workspace>
  );
}
