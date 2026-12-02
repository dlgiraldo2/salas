import type { ReactNode } from 'react';
import { Inter } from 'next/font/google';
import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import styles from './workspace.module.css';
import {
  endSalasSession,
  getSalasSession,
  sessionLoginPath,
} from '@/lib/supabase/session';

const inter = Inter({ subsets: ['latin'] });

export async function loadWorkspace() {
  const session = await getSalasSession({ page: true });
  if (session.status !== 'active') redirect(sessionLoginPath(session.status));

  const { supabase, userId } = session;

  const [profile, company] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, name, role')
      .eq('auth_user_id', userId)
      .single(),
    supabase.from('companies').select('name').single(),
  ]);

  return { supabase, profile: profile.data, company: company.data?.name ?? '' };
}

export function Workspace({ children, name, company, admin, footer, compact = false }: {
  children: ReactNode; name?: string; company: string; admin?: boolean; footer: string; compact?: boolean;
}) {
  async function signOut() {
    'use server';
    const supabase = await createSupabaseServerClient();
    await endSalasSession(supabase);
    redirect('/login');
  }

  return (
    <div className={`${styles.page} ${inter.className}`}>
      <header className={styles.header} data-compact={compact}>
        <p className={styles.brand}>salas</p>
        <div className={styles.identity}>
          {name && <strong>{name}</strong>}
          {company && <p>{company} · {admin ? 'Administrador' : 'Colaborador'}</p>}
        </div>
        <form action={signOut}><button className={styles.button}>Cerrar sesión</button></form>
      </header>
      <main className={styles.main}>{children}</main>
      <footer className={styles.footer}>{footer}</footer>
    </div>
  );
}
