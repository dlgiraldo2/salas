'use client';

import { useActionState } from 'react';
import { registerMembers } from './actions';
import styles from './workspace.module.css';

export function MembersForm({ batch = false }: { batch?: boolean }) {
  const [state, action, pending] = useActionState(registerMembers, {});

  return (
    <form id={batch ? 'carga-csv' : 'alta-usuario'} action={action} className={`${styles.panel} ${styles.form}`}>
      <div><h2>{batch ? 'Cargar usuarios por CSV' : 'Dar de alta un usuario'}</h2>
        <p className={styles.lead}>{batch ? 'Da de alta varios usuarios en una sola carga.' : 'Crea un acceso individual a Salas.'}</p></div>
      <input type="hidden" name="mode" value={batch ? 'batch' : 'single'} />
      {batch ? (
        <>
          <div className={styles.notice}><strong>Prepara tu archivo</strong>
            <p className={styles.lead}>Incluye las columnas nombre, correo, área y, opcionalmente, rol.</p>
            <p className={styles.hint}>Roles admitidos: colaborador y administrador. Guarda el archivo en formato CSV UTF-8.</p>
          </div>
          <a href="/plantilla-usuarios.csv" className={styles.button} download>Descargar plantilla CSV</a>
          <label className={`${styles.field} ${styles.upload}`}>Archivo de usuarios
            <input type="file" name="csv" accept=".csv,text/csv" required />
            <span className={styles.hint}>Solo archivos .csv</span>
          </label>
          <p className={styles.hint}>Si hay errores, se indicará la fila y el campo que debes corregir.</p>
        </>
      ) : (
        <>
          <label className={styles.field}>Nombre completo<input name="name" maxLength={100} required placeholder="Lucía Pérez" /><span className={styles.hint}>Nombre y apellidos del usuario.</span></label>
          <label className={styles.field}>Correo electrónico<input name="email" type="email" maxLength={254} required placeholder="lucia@acme.es" /><span className={styles.hint}>Usa el correo de tu empresa.</span></label>
          <label className={styles.field}>Área<input name="area" maxLength={100} required placeholder="Operaciones" /><span className={styles.hint}>Se utilizará en los reportes.</span></label>
          <label className={styles.field}>Rol<select name="role" defaultValue="member"><option value="member">Colaborador</option><option value="admin">Administrador</option></select>
            <span className={styles.hint}>El administrador puede gestionar accesos y consultar las reservas de la empresa.</span></label>
        </>
      )}
      {state.message && <p className={styles.feedback} role={state.issues ? 'alert' : 'status'}>{state.message}</p>}
      {state.issues && state.issues.length > 0 && (
        <ul className="list-disc pl-6" aria-label="Errores de la carga">
          {state.issues.map(({ row, message }, index) => <li key={index}>{batch ? `Fila ${row}: ` : ''}{message}</li>)}
        </ul>
      )}
      <button disabled={pending} className={styles.primary}>{pending ? 'Guardando…' : batch ? 'Cargar usuarios' : 'Crear usuario'}</button>
    </form>
  );
}
