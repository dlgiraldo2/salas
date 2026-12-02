import Link from 'next/link';
import { Inter } from 'next/font/google';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { provisionRegisteredEmail } from '@/lib/supabase/provision';
import styles from './login.module.css';
import { endSalasSession, startSalasSession } from '@/lib/supabase/session';

const inter = Inter({ subsets: ['latin'] });
const otpEmailCookie = 'salas-otp-email';

type Supabase = Awaited<ReturnType<typeof createSupabaseServerClient>>;

async function openDashboard(
  supabase: Supabase,
  userId: string,
  loginPath: string,
) {
  if (!await startSalasSession(supabase, userId)) {
    await endSalasSession(supabase);
    redirect('/login?error=session');
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('id')
    .eq('auth_user_id', userId)
    .maybeSingle();

  if (!profile) {
    const activation = await supabase.rpc('activate_company_profile');

    if (activation.error || !activation.data) {
      await endSalasSession(supabase);
      redirect(loginPath);
    }
  }

  redirect('/');
}

export default async function LoginPage({ searchParams }: {
  searchParams: Promise<{ error?: string; code?: string; sent?: string }>;
}) {
  const { error, code, sent } = await searchParams;
  const verifying = Boolean(code && sent);
  const otpEmail = verifying ? (await cookies()).get(otpEmailCookie)?.value : undefined;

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

    const cookieStore = await cookies();
    const enteredEmail = formData.get('email');
    const email = enteredEmail ?? cookieStore.get(otpEmailCookie)?.value;
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+$/.test(email.trim()) || email.length > 254) {
      redirect('/login?code=1&error=send');
    }
    const normalizedEmail = email.trim().toLowerCase();
    const provision = await provisionRegisteredEmail(normalizedEmail);
    if (provision === 'unavailable') redirect('/login?code=1&error=send');

    if (provision === 'ready') {
      const supabase = await createSupabaseServerClient();
      const { error } = await supabase.auth.signInWithOtp({
        email: normalizedEmail, options: { shouldCreateUser: false },
      });
      if (error) redirect('/login?code=1&error=send');
    }
    // Conserva el destinatario entre pasos sin colocarlo en la URL.
    cookieStore.set(otpEmailCookie, normalizedEmail, {
      httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/login', maxAge: 600,
    });
    redirect('/login?code=1&sent=1');
  }

  async function verifyCode(formData: FormData) {
    'use server';

    const cookieStore = await cookies();
    const email = cookieStore.get(otpEmailCookie)?.value ?? formData.get('email');
    const value = formData.get('token');
    const token = typeof value === 'string' ? value.replaceAll(' ', '') : '';
    const invalid = '/login?code=1&sent=1&error=1';
    if (typeof email !== 'string' || typeof token !== 'string' || !/^\d{6,10}$/.test(token)) {
      redirect(invalid);
    }
    const supabase = await createSupabaseServerClient();
    const result = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token, type: 'email' });
    if (result.error || !result.data.user) redirect(invalid);
    cookieStore.set(otpEmailCookie, '', { path: '/login', maxAge: 0 });
    await openDashboard(supabase, result.data.user.id, '/login?code=1&error=profile');
  }

  const messages = new Map([
    ['profile', 'No se pudo activar tu perfil. Consulta con tu administrador.'],
    ['send', 'No se pudo enviar el código. Intenta de nuevo.'],
    ['inactive', 'Tu sesión venció por inactividad. Inicia sesión de nuevo.'],
    ['session', 'No se pudo validar tu sesión. Intenta iniciar sesión nuevamente.'],
  ]);
  const message = messages.get(error ?? '') ?? (code
    ? 'Código incorrecto. Revisa los dígitos e inténtalo de nuevo.'
    : 'Revisa tu correo y contraseña e intenta de nuevo.');

  return (
    <div className={`${styles.page} ${inter.className}`}>
      <header className={styles.header}>
        <p className={styles.wordmark}>salas</p>
        <p>RESERVAS DE ESPACIOS DE TRABAJO</p>
      </header>

      <main className={styles.content}>
        <section className={styles.intro} aria-labelledby="login-intro">
          <p className={styles.eyebrow}>TU EQUIPO, EN EL MISMO LUGAR</p>
          <h2 id="login-intro">Menos coordinación.<br />Más colaboración.</h2>
          <p className={styles.lead}>Reserva una sala, encuentra tu espacio y sigue con lo importante.</p>
          <div className={styles.benefits}>
            <h3>Un espacio para cada reunión</h3>
            <p>Consulta las salas de tu empresa y gestiona tus reservas desde un único lugar.</p>
          </div>
          <p className={styles.steps}>01&nbsp; Accede <span aria-hidden="true">/</span> 02&nbsp; Elige sala <span aria-hidden="true">/</span> 03&nbsp; Reserva</p>
        </section>

        <section className={styles.panel} aria-labelledby="login-title">
          <h1 id="login-title">{verifying ? 'Revisa tu correo' : code ? 'Recibe un código' : 'Bienvenido a Salas'}</h1>
          <p>{verifying ? (otpEmail ? `Si tu correo está registrado, recibirás un código en ${otpEmail}.`
            : 'Si tu correo está registrado, recibirás un código para iniciar sesión.')
            : code ? 'Te enviaremos un código para acceder sin contraseña.' : 'Accede con el correo de tu empresa.'}</p>

          {/* Los estados de contraseña y código comparten el panel y conservan sus acciones de servidor. */}
          <form action={code ? (sent ? verifyCode : sendCode) : signIn} className={styles.form}>
            {(!verifying || !otpEmail) && <div className={styles.field}>
              <label htmlFor="login-email">Correo electrónico</label>
              <input id="login-email" name="email" type="email" autoComplete="username" maxLength={254}
                placeholder="ana@acme.es" aria-describedby="login-email-hint" required />
              <p id="login-email-hint">Usa el correo de tu empresa.</p>
            </div>}
            {!code && (
              <div className={styles.field}>
                <label htmlFor="login-password">Contraseña</label>
                <input id="login-password" name="password" type="password" autoComplete="current-password"
                  placeholder="••••••••••••" aria-describedby="login-password-hint" required />
                <p id="login-password-hint">Introduce tu contraseña.</p>
              </div>
            )}
            {verifying && (
              <div className={styles.field}>
                <label htmlFor="login-token">Código de verificación</label>
                <input id="login-token" name="token" inputMode="numeric" autoComplete="one-time-code"
                  placeholder="123 456" pattern="[0-9]{3} ?[0-9]{3,7}" required />
                {error && <p className={styles.error} role="alert">{message}</p>}
              </div>
            )}
            {error && !verifying && <p className={styles.error} role="alert">{message}</p>}
            <button type="submit" className={styles.primary}>
              {verifying ? 'Verificar e iniciar sesión' : code ? 'Enviar código' : 'Iniciar sesión'}
            </button>
          </form>

          {!code && <p className={styles.separator}>O accede sin contraseña</p>}
          {verifying && <>
            {otpEmail ? <form action={sendCode} className={styles.form}>
              <button className={styles.secondary}>Solicitar otro código</button>
            </form> : <Link className={styles.secondary} href="/login?code=1">Solicitar otro código</Link>}
            <p className={styles.spam}>¿No lo encuentras? Revisa la carpeta de spam.</p>
          </>}
          <Link className={code ? styles.resend : styles.secondary} href={code ? '/login' : '/login?code=1'}>
            {code ? 'Volver al acceso con contraseña' : 'Recibir un código por correo'}
          </Link>
        </section>
      </main>

      <footer className={styles.footer}>Salas · Acceso seguro para tu empresa</footer>
    </div>
  );
}
