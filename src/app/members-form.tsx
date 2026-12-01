'use client';

import { useActionState } from 'react';
import { registerMembers } from './actions';

export function MembersForm({ batch = false }: { batch?: boolean }) {
  const [state, action, pending] = useActionState(registerMembers, {});

  return (
    <form action={action} className="space-y-3 rounded border p-4">
      <h3 className="font-semibold">{batch ? 'Cargar usuarios por CSV' : 'Dar de alta un usuario'}</h3>
      <input type="hidden" name="mode" value={batch ? 'batch' : 'single'} />
      {batch ? (
        <label className="block">
          Archivo CSV con encabezado nombre,correo,área
          <input type="file" name="csv" accept=".csv,text/csv" required className="block w-full border p-2" />
        </label>
      ) : (
        <>
          <label className="block">Nombre <input name="name" maxLength={100} required className="block w-full rounded border p-2" /></label>
          <label className="block">Correo <input name="email" type="email" maxLength={254} required className="block w-full rounded border p-2" /></label>
          <label className="block">Área <input name="area" maxLength={100} required className="block w-full rounded border p-2" /></label>
        </>
      )}
      <button disabled={pending} className="rounded border px-4 py-2">
        {pending ? 'Guardando…' : batch ? 'Cargar usuarios' : 'Crear usuario'}
      </button>
      {state.message && <p role={state.issues ? 'alert' : 'status'}>{state.message}</p>}
      {state.issues && (
        <ul className="list-disc pl-6" aria-label="Errores de la carga">
          {state.issues.map(({ row, message }, index) => (
            <li key={index}>{batch ? `Fila ${row}: ` : ''}{message}</li>
          ))}
        </ul>
      )}
    </form>
  );
}
