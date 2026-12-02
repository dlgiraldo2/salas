'use server';

import { redirect } from 'next/navigation';
import { getSalasSession, sessionLoginPath } from '@/lib/supabase/session';
import { parseMemberCsv, type MemberInput, type MemberIssue } from '@/lib/member-csv';

async function getAccount() {
  const session = await getSalasSession();
  if (session.status !== 'active') redirect(sessionLoginPath(session.status));

  const { supabase, userId } = session;

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, company_id, role')
    .eq('auth_user_id', userId)
    .single();

  if (!profile) redirect('/?result=error');
  return { supabase, profile };
}

function parseBogotaTime(value: FormDataEntryValue | null) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    return null;
  }

  const calendarCheck = new Date(`${value}:00Z`);
  if (
    Number.isNaN(calendarCheck.getTime()) ||
    calendarCheck.toISOString().slice(0, 16) !== value
  ) {
    return null;
  }

  return new Date(`${value}:00-05:00`).toISOString();
}

export async function saveReservation(formData: FormData) {
  const { supabase, profile } = await getAccount();
  const id = formData.get('reservationId');
  const roomId = formData.get('roomId');
  const date = formData.get('date');
  const startsAt = parseBogotaTime(date === null ? formData.get('startsAt') : `${date}T${formData.get('startTime')}`);
  const endsAt = parseBogotaTime(date === null ? formData.get('endsAt') : `${formData.get('endDate') ?? date}T${formData.get('endTime')}`);
  const destination = formData.get('returnToAdmin') === '1' && profile.role === 'admin' ? '/admin' : '/';
  const respond = (result: string) => {
    const params = new URLSearchParams({ result });
    if (destination === '/' && typeof id === 'string' && /^[\da-f-]{36}$/i.test(id) && result !== 'updated') {
      params.set('edit', id);
    }
    redirect(`${destination}?${params}#reservation-feedback`);
  };

  if (typeof roomId !== 'string' || !roomId) {
    return respond('missing-room');
  }

  if (!startsAt || !endsAt) {
    return respond('invalid-dates');
  }

  if (endsAt <= startsAt) {
    return respond('invalid-range');
  }

  const schedule = { room_id: roomId, starts_at: startsAt, ends_at: endsAt };
  const editing = typeof id === 'string' && id.length > 0;

  const { data, error } = editing
    ? await supabase
        .from('reservations')
        .update(schedule)
        .eq('id', id)
        .eq('status', 'active')
        .select('id')
        .maybeSingle()
    : await supabase
        .from('reservations')
        .insert({ ...schedule, company_id: profile.company_id, profile_id: profile.id })
        .select('id')
        .single();

  // La restricción de exclusión decide el resultado incluso bajo concurrencia.
  if (error?.code === '23P01') return respond('conflict');
  if (error || !data) return respond('error');

  return respond(editing ? 'updated' : 'created');
}

export async function cancelReservation(formData: FormData) {
  const { supabase } = await getAccount();
  const id = formData.get('reservationId');

  if (typeof id !== 'string' || !id) redirect('/?result=error');

  const { data, error } = await supabase
    .from('reservations')
    .update({ status: 'cancelled' })
    .eq('id', id)
    .eq('status', 'active')
    .select('id')
    .maybeSingle();

  if (error || !data) redirect('/?result=error');
  redirect('/?result=cancelled');
}

export async function createRoom(formData: FormData) {
  const { supabase, profile } = await getAccount();
  const value = formData.get('name');
  const name = typeof value === 'string' ? value.trim() : '';
  const rawCapacity = String(formData.get('capacity') ?? '').trim();
  const capacity = rawCapacity ? Number(rawCapacity) : null;
  const location = String(formData.get('location') ?? '').trim();
  const equipment = String(formData.get('equipment') ?? '').trim();

  if (profile.role !== 'admin') redirect('/');
  if (!name || name.length > 100 || location.length > 200 || equipment.length > 300 ||
    (capacity !== null && (!/^\d+$/.test(rawCapacity) || !Number.isInteger(capacity) || capacity < 1 || capacity > 10000))) {
    redirect('/admin?result=error#reservation-feedback');
  }

  const { error } = await supabase
    .from('rooms')
    .insert({
      company_id: profile.company_id, name,
      ...(capacity !== null && { capacity }),
      ...(location && { location }),
      ...(equipment && { equipment }),
    });

  if (error) redirect('/admin?result=error#reservation-feedback');
  redirect('/admin?result=room#reservation-feedback');
}

type MemberState = { message?: string; issues?: MemberIssue[] };

export async function registerMembers(_previous: MemberState, formData: FormData): Promise<MemberState> {
  const { supabase, profile } = await getAccount();
  if (profile.role !== 'admin') return { message: 'Acceso restringido a administradores.', issues: [] };

  let members: MemberInput[];
  let rowNumbers: number[];
  if (formData.get('mode') === 'batch') {
    const file = formData.get('csv');
    if (!(file instanceof File) || !file.size || file.size > 256 * 1024) {
      return { message: 'Selecciona un CSV de hasta 256 KB.', issues: [] };
    }
    const parsed = parseMemberCsv(await file.text());
    if (parsed.issues.length) return { message: 'Corrige el archivo y vuelve a cargarlo.', issues: parsed.issues };
    ({ members, rowNumbers } = parsed);
  } else {
    members = [{
      name: String(formData.get('name') ?? ''),
      email: String(formData.get('email') ?? ''),
      area: String(formData.get('area') ?? ''),
      role: String(formData.get('role') ?? 'member'),
    }];
    rowNumbers = [1];
  }
  if (members.length > 500) return { message: 'Carga hasta 500 usuarios por archivo.', issues: [] };

  // Una llamada valida e inserta todo el lote dentro de la misma transacción.
  const { data, error } = await supabase
    .rpc('register_company_members', { members })
    .overrideTypes<{ row_number: number; reason: string }[], { merge: false }>();
  if (error || !Array.isArray(data)) {
    return { message: 'No se pudo procesar el alta. Intenta de nuevo.', issues: [] };
  }
  if (data.length) {
    return {
      message: 'Corrige los errores antes de volver a guardar.',
      issues: data.map(({ row_number, reason }) => ({ row: rowNumbers[row_number - 1], message: reason })),
    };
  }
  return { message: `Usuarios dados de alta: ${members.length}. Pueden ingresar con un código de correo.` };
}
