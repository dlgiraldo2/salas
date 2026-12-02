import { isReportMonth, occupancyCsv, type OccupancyRow } from '@/lib/occupancy';
import { getSalasSession } from '@/lib/supabase/session';

export async function GET(request: Request) {
const session = await getSalasSession();

if (session.status === 'unavailable') {
  return new Response('No se pudo validar la sesión.', { status: 503 });
}

if (session.status !== 'active') {
  const message = session.status === 'expired'
    ? 'Tu sesión venció. Inicia sesión de nuevo.'
    : 'Inicia sesión.';

  return new Response(message, {
    status: 401,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

const { supabase } = session;

  const month = new URL(request.url).searchParams.get('month');
  if (!isReportMonth(month)) return new Response('Mes inválido.', { status: 400 });

  const { data, error } = await supabase.rpc('company_occupancy', { report_month: `${month}-01` })
    .overrideTypes<OccupancyRow[], { merge: false }>();
  if (error?.code === '42501') return new Response('Acceso restringido.', { status: 403 });
  if (error || !Array.isArray(data)) {
    return new Response('No se pudo generar el reporte.', { status: 500 });
  }

  // El archivo es privado y contiene exactamente las filas agregadas del reporte.
  return new Response(occupancyCsv(month, data), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="ocupacion-${month}.csv"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
