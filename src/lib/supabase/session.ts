import { headers } from 'next/headers';
import { createSupabaseAdminClient } from './admin';
import { createSupabaseServerClient } from './server';

type Supabase = Awaited<ReturnType<typeof createSupabaseServerClient>>;

export async function startSalasSession(supabase: Supabase, userId: string) {
  const { data, error } = await supabase.auth.getClaims();
  const sessionId = data?.claims.session_id;

  if (error || data?.claims.sub !== userId || typeof sessionId !== 'string') {
    return false;
  }

  const admin = createSupabaseAdminClient();
  if (!admin) return false;

  const started = await admin.rpc('start_salas_session', {
    auth_session_id: sessionId,
    account_id: userId,
  });

  return !started.error && started.data === true;
}

export async function getSalasSession({ page = false } = {}) {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getClaims();
  const userId = data?.claims.sub;

  if (error || !userId) return { status: 'unauthenticated' } as const;

  if (page) {
    const requestHeaders = await headers();
    const purpose = requestHeaders.get('sec-purpose')
      ?? requestHeaders.get('purpose')
      ?? '';

    if (requestHeaders.has('next-router-prefetch') || /prefetch/i.test(purpose)) {
      return { status: 'prefetch' } as const;
    }
  }

  const activity = await supabase.rpc('touch_salas_session');

  if (activity.error) return { status: 'unavailable' } as const;
  if (activity.data !== true) return { status: 'expired' } as const;

  return { status: 'active', supabase, userId } as const;
}

export async function endSalasSession(supabase: Supabase) {
  await supabase.rpc('end_salas_session');
  await supabase.auth.signOut({ scope: 'local' });
}

export function sessionLoginPath(status: string) {
  if (status === 'expired') return '/login?error=inactive';
  if (status === 'unavailable') return '/login?error=session';
  return '/login';
}