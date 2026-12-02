import Link from 'next/link';
import { redirect } from 'next/navigation';
import { currentBogotaMonth, isReportMonth, type OccupancyRow } from '@/lib/occupancy';
import { loadWorkspace, Workspace } from '../workspace';
import styles from '../workspace.module.css';

const monthFormat = new Intl.DateTimeFormat('es-CO', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const minutesFormat = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 });

export default async function ReportPage({ searchParams }: {
  searchParams: Promise<{ month?: string }>;
}) {
  const { supabase, profile, company } = await loadWorkspace();
  if (profile?.role !== 'admin') redirect('/');
  const { month = currentBogotaMonth() } = await searchParams;
  if (!isReportMonth(month)) redirect('/report');

  // La función SQL aplica el mismo alcance y umbral que la descarga.
  const { data, error } = await supabase.rpc('company_occupancy', { report_month: `${month}-01` })
    .overrideTypes<OccupancyRow[], { merge: false }>();
  if (error?.code === '42501') redirect('/');
  const label = monthFormat.format(new Date(`${month}-01T00:00:00Z`));
  const monthLabel = label[0].toUpperCase() + label.slice(1);

  return (
    <Workspace company={company} admin compact footer={`Salas · Reporte limitado a la empresa ${company}`}>
      <section className={`${styles.section} ${styles.report}`}>
        <Link prefetch={false} href="/" className={styles.textLink}>← Volver a reservas</Link>
        <div><h1>Reporte de ocupación</h1><p className={styles.lead}>Consulta el uso de las salas de tu empresa por área.</p></div>
        <form className={`${styles.panel} ${styles.monthFilter}`}>
          <label className={styles.field}>Mes
            <input name="month" type="month" required defaultValue={month} />
            <span className={styles.hint}>Selecciona el mes que quieres consultar.</span>
          </label>
          <button className={styles.primary}>Consultar</button>
        </form>
        <div className={styles.reportGrid}>
          {error || !Array.isArray(data) ? <p role="alert" className={styles.feedback}>No se pudo cargar el reporte.</p> : (
            <section className={`${styles.panel} ${styles.stack}`}>
              <div className={styles.cardHeading}>
                <div><h2>{monthLabel}</h2><p className={styles.hint}>{data.length
                  ? `${data.length} ${data.length === 1 ? 'área' : 'áreas'} · ${minutesFormat.format(data.reduce((total, row) => total + row.minutes, 0))} minutos ocupados en total`
                  : 'Sin datos para el mes seleccionado'}</p></div>
                {data.length > 0 && <a className={styles.button} href={`/report/csv?month=${month}`}>Descargar CSV</a>}
              </div>
              {data.length === 0 ? (
                <>
                  <div className={styles.empty}><h3>Sin resultados</h3><p>No hay ocupación registrada para este mes. Selecciona otro período y pulsa «Consultar».</p></div>
                  <button className={styles.button} disabled>Descargar CSV · No disponible</button>
                  <p className={styles.hint}>La descarga estará disponible cuando haya resultados.</p>
                </>
              ) : (
                <table className={styles.table}>
                  <thead><tr><th scope="col">Área</th><th scope="col">Minutos ocupados</th></tr></thead>
                  <tbody>{data.map(({ area, minutes }) => <tr key={area}><th scope="row">{area}</th><td>{minutesFormat.format(minutes)}</td></tr>)}</tbody>
                </table>
              )}
            </section>
          )}
          <aside className={styles.notice}><h3>Datos agregados</h3>
            <p className={styles.lead}>Este reporte no incluye nombres ni información individual.</p>
            <p className={styles.lead}>Las áreas con menos de cinco usuarios se agrupan bajo «Otras áreas».</p>
          </aside>
        </div>
      </section>
    </Workspace>
  );
}
