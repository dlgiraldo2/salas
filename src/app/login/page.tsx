import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { provisionRegisteredEmail } from '@/lib/supabase/provision';

type Supabase = Awaited<ReturnType<typeof createSupabaseServerClient>>;

async function openDashboard(supabase: Supabase, userId: string, loginPath: string) {
  const { data: profile } = await supabase.from('profiles').select('id')
    .eq('auth_user_id', userId).maybeSingle();
  if (!profile) {
    // La activación solo vincula el correo confirmado por Supabase Auth.
    const activation = await supabase.rpc('activate_company_profile');
    if (activation.error || !activation.data) {
      await supabase.auth.signOut({ scope: 'local' });
      redirect(loginPath);
    }
  }
  redirect('/');
}

export default async function LoginPage({ searchParams }: {
  searchParams: Promise<{ error?: string; code?: string; sent?: string }>;
}) {
  const { error, code, sent } = await searchParams;

  async function signIn(formData: FormData) {
    'use server';

    const email = formData.get('email');
    const password = formData.get('password');
    if (typeof email !== 'string' || typeof password !== 'string') redirect('/login?error=1');

    const supabase = await createSupabaseServerClient();
    const result = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (result.error) redirect('/login?error=1');
    await openDashboard(supabase, result.data.user.id, '/login?error=profile');
  }

  async function sendCode(formData: FormData) {
    'use server';

    const email = formData.get('email');
    if (typeof email !== 'string' || !email.trim() || email.length > 254) {
      redirect('/login?code=1&error=send');
    }
    const normalizedEmail = email.trim().toLowerCase();
    const provision = await provisionRegisteredEmail(normalizedEmail);
    if (provision === 'unknown') redirect('/login?code=1&sent=1');
    if (provision === 'unavailable') redirect('/login?code=1&error=send');

    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signInWithOtp({
      email: normalizedEmail, options: { shouldCreateUser: false },
    });
    redirect(error ? '/login?code=1&error=send' : '/login?code=1&sent=1');
  }

  async function verifyCode(formData: FormData) {
    'use server';

    const email = formData.get('email');
    const token = formData.get('token');
    const invalid = '/login?code=1&sent=1&error=1';
    if (typeof email !== 'string' || typeof token !== 'string' || !/^\d{6,10}$/.test(token)) {
      redirect(invalid);
    }
    const supabase = await createSupabaseServerClient();
    const result = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token, type: 'email' });
    if (result.error || !result.data.user) redirect(invalid);
    await openDashboard(supabase, result.data.user.id, '/login?code=1&error=profile');
  }

  const messages = new Map([
    ['profile', 'No se pudo activar tu perfil. Consulta con tu administrador.'],
    ['send', 'No se pudo enviar el código. Intenta de nuevo.'],
  ]);
  const message = messages.get(error ?? '') ?? (code
    ? 'Revisa el correo y el código e intenta de nuevo.'
    : 'Revisa tu correo y contraseña e intenta de nuevo.');

  return (
    <main className="mx-auto max-w-md p-8">
      <h1 className="text-2xl font-semibold">Iniciar sesión en Salas</h1>
      <form action={code ? (sent ? verifyCode : sendCode) : signIn} className="mt-6 space-y-4">
        <label className="block">
          Correo electrónico
          <input name="email" type="email" autoComplete="username" maxLength={254}
            required className="mt-1 block w-full rounded border px-3 py-2" />
        </label>
        {!code && (
          <label className="block">
            Contraseña
            <input name="password" type="password" autoComplete="current-password"
              required className="mt-1 block w-full rounded border px-3 py-2" />
          </label>
        )}
        {code && sent && (
          <label className="block">
            Código recibido por correo
            <input name="token" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}"
              required className="mt-1 block w-full rounded border px-3 py-2" />
          </label>
        )}
        {error && <p role="alert">{message}</p>}
        <button className="rounded bg-blue-700 px-4 py-2 text-white">
          {code && !sent ? 'Enviar código' : 'Entrar'}
        </button>
      </form>
      <nav className="mt-4 flex gap-4">
        <Link className="underline" href={code ? '/login' : '/login?code=1'}>
          {code ? 'Usar contraseña' : 'Ingresar con código de correo'}
        </Link>
        {code && sent && <Link className="underline" href="/login?code=1">Solicitar otro código</Link>}
      </nav>
    </main>
  );
}
