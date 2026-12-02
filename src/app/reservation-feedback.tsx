import styles from './workspace.module.css';

const messages = new Map([
  ['created', 'Reserva creada.'], ['updated', 'Reserva actualizada.'],
  ['cancelled', 'Reserva cancelada. Puedes consultarla en el historial.'], ['room', 'Sala creada.'],
  ['missing-room', 'Selecciona una sala para continuar.'],
  ['invalid-dates', 'Completa una fecha y hora válidas para el inicio y el fin.'],
  ['invalid-range', 'La fecha y hora de fin deben ser posteriores al inicio.'],
  ['conflict', 'La sala ya está reservada durante parte de ese horario.'],
  ['error', 'No se pudo completar la operación. Revisa los datos e intenta de nuevo.'],
]);

export function ReservationFeedback({ result }: { result?: string }) {
  const message = messages.get(result ?? '');
  const success = ['created', 'updated', 'cancelled', 'room'].includes(result ?? '');
  return message && <p id="reservation-feedback" className={styles.feedback} role={success ? 'status' : 'alert'}>{message}</p>;
}


