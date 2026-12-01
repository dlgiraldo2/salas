import { createClient } from '@supabase/supabase-js';

export async function provisionRegisteredEmail(email: string) {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) return 'unavailable';

  // El cliente privilegiado se usa solo para preparar una identidad sin contraseña.
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await admin.from('profiles').select('auth_user_id')
    .eq('email', email).maybeSingle();
  if (error) return 'unavailable';
  if (!data) return 'unknown';

  if (!data.auth_user_id) {
    // Auth trata una identidad sin confirmar como un alta pública al pedir un OTP.
    // Sin contraseña, el acceso inicial a la cuenta requiere el código del buzón.
    const created = await admin.auth.admin.createUser({
      email,
      email_confirm: true,
      app_metadata: { salas_provisioned: true },
    });
    if (created.error && !['email_exists', 'user_already_exists'].includes(created.error.code ?? '')) {
      return 'unavailable';
    }
  }
  return 'ready';
}
