'use server';

import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { parseMemberCsv, type MemberInput, type MemberIssue } from '@/lib/member-csv';

async function getAccount() {
  const supabase = await createSupabaseServerClient();
  const { data: auth, error } = await supabase.auth.getClaims();
  const userId = auth?.claims?.sub;

  if (error || !userId) redirect('/login');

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
  const startsAt = parseBogotaTime(formData.get('startsAt'));
  const endsAt = parseBogotaTime(formData.get('endsAt'));

  if (typeof roomId !== 'string' || !roomId) {
    redirect('/?result=missing-room#reservation-feedback');
  }

  if (!startsAt || !endsAt) {
    redirect('/?result=invalid-dates#reservation-feedback');
  }

  if (endsAt <= startsAt) {
    redirect('/?result=invalid-range#reservation-feedback');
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
  if (error?.code === '23P01') redirect('/?result=conflict#reservation-feedback');
  if (error || !data) redirect('/?result=error');

  redirect(editing ? '/?result=updated' : '/?result=created');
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

  if (profile.role !== 'admin' || !name || name.length > 100) {
    redirect('/?result=error');
  }

  const { error } = await supabase
    .from('rooms')
    .insert({ company_id: profile.company_id, name });

  if (error) redirect('/?result=error');
  redirect('/?result=room');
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
