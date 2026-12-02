import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClient } from '@supabase/supabase-js';

test('dos solicitudes simultáneas dejan exactamente una reserva activa', async (testCleanup) => {
  const {
    NEXT_PUBLIC_SUPABASE_URL: url,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key,
    SUPABASE_SECRET_KEY: secret,
    SALAS_TEST_EMAIL: email,
    SALAS_TEST_PASSWORD: password,
    SALAS_TEST_ROOM_ID: roomId,
  } = process.env;
  assert.ok(url && key && secret && email && password && roomId,
    'Configura la conexión en .env.local y las tres variables SALAS_TEST en .env.test.local.');

  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const login = await supabase.auth.signInWithPassword({ email, password });
  const authFailure = login.error?.code ?? login.error?.name ?? 'sin usuario';
  assert.ok(!login.error && login.data.user, `Falló el inicio de sesión de prueba (${authFailure}).`);

  const claims = await supabase.auth.getClaims();
  const sessionId = claims.data?.claims.session_id;
  assert.ok(!claims.error && typeof sessionId === 'string', 'No se pudo identificar la sesión de prueba.');
  const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const started = await admin.rpc('start_salas_session', {
    auth_session_id: sessionId, account_id: login.data.user.id,
  });
  assert.ok(!started.error && started.data === true, 'No se pudo activar la sesión de prueba.');
  testCleanup.after(async () => {
    await supabase.rpc('end_salas_session');
    await supabase.auth.signOut({ scope: 'local' });
  });

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, company_id, role')
    .eq('auth_user_id', login.data.user.id)
    .single();
  // El administrador puede contar todas las reservas de la sala bajo RLS.
  assert.ok(!profileError && profile?.role === 'admin', 'Se requiere un perfil administrador.');
  const room = await supabase.from('rooms').select('id').eq('id', roomId).single();
  assert.ok(!room.error && room.data, 'La sala de pruebas debe pertenecer a la empresa del perfil.');

  const start = Date.now() + 30 * 24 * 60 * 60 * 1000;
  const schedule = {
    company_id: profile.company_id,
    profile_id: profile.id,
    room_id: roomId,
    starts_at: new Date(start).toISOString(),
    ends_at: new Date(start + 30 * 60 * 1000).toISOString(),
  };
  const activeOverlaps = () => supabase
    .from('reservations')
    .select('id')
    .eq('room_id', roomId)
    .eq('status', 'active')
    .lt('starts_at', schedule.ends_at)
    .gt('ends_at', schedule.starts_at);

  const before = await activeOverlaps();
  assert.ok(!before.error, 'No se pudo comprobar la disponibilidad inicial.');
  assert.deepEqual(before.data, [], 'El intervalo de prueba ya está ocupado.');

  const insert = () => supabase.from('reservations').insert(schedule).select('id').single();
  // Ambas escrituras se inician antes de esperar cualquiera de sus respuestas.
  const attempts = await Promise.allSettled([insert(), insert()]);
  const results = attempts.flatMap((attempt) => attempt.status === 'fulfilled' ? [attempt.value] : []);
  const savedIds = results.flatMap(({ data, error }) => !error && data ? [data.id] : []);

  try {
    assert.equal(results.length, 2, 'Las dos solicitudes deben devolver una respuesta.');
    assert.equal(savedIds.length, 1, 'Debe guardarse exactamente una solicitud.');
    assert.deepEqual(results.flatMap(({ error }) => error ? [error.code] : []), ['23P01']);

    const after = await activeOverlaps();
    assert.ok(!after.error, 'No se pudo consultar el estado persistido.');
    assert.deepEqual(after.data, [{ id: savedIds[0] }]);
  } finally {
    // Cancela únicamente las filas creadas por esta ejecución mediante el flujo normal.
    if (savedIds.length > 0) {
      const cleanup = await supabase
        .from('reservations')
        .update({ status: 'cancelled' })
        .in('id', savedIds)
        .select('id, status');
      assert.ok(!cleanup.error && cleanup.data?.length === savedIds.length &&
        cleanup.data.every(({ status }) => status === 'cancelled'),
      `No se pudieron cancelar todas las reservas de prueba: ${savedIds.join(', ')}`);
    }
  }
});
