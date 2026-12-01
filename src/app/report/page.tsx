import Link from 'next/link';
import { redirect } from 'next/navigation';
import { currentBogotaMonth, isReportMonth, type OccupancyRow } from '@/lib/occupancy';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export default async function ReportPage({ searchParams }: {
  searchParams: Promise<{ month?: string }>;
}) {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims?.sub) redirect('/login');
  const { month = currentBogotaMonth() } = await searchParams;
  if (!isReportMonth(month)) redirect('/report');

  // La función SQL aplica el mismo alcance y umbral que la descarga.
  const { data, error } = await supabase.rpc('company_occupancy', { report_month: `${month}-01` })
    .overrideTypes<OccupancyRow[], { merge: false }>();
  if (error?.code === '42501') redirect('/');

  return (
    <main className="mx-auto w-full max-w-2xl space-y-5 p-8">
      <Link href="/" className="underline">Volver a Salas</Link>
      <h1 className="text-2xl font-semibold">Ocupación por área</h1>
      <form className="flex flex-wrap items-end gap-3">
        <label>Mes
          <input name="month" type="month" required defaultValue={month} className="block rounded border p-2" />
        </label>
        <button className="rounded border px-4 py-2">Consultar</button>
      </form>
      {error || !Array.isArray(data) ? <p role="alert">No se pudo cargar el reporte.</p> : (
        <>
          <a className="inline-block rounded border px-4 py-2" href={`/report/csv?month=${month}`}>Descargar CSV</a>
          {data.length === 0 ? <p>No hay ocupación registrada en ese mes.</p> : (
            <table className="w-full text-left">
              <thead><tr className="border-b"><th scope="col">Área</th><th scope="col">Minutos ocupados</th></tr></thead>
              <tbody>{data.map(({ area, minutes }) => (
                <tr key={area} className="border-b">
                  <th scope="row" className="py-2 font-normal">{area}</th>
                  <td>{new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 }).format(minutes)}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </>
      )}
    </main>
  );
}
