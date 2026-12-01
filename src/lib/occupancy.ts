export type OccupancyRow = { area: string; minutes: number };

export function isReportMonth(value: unknown): value is string {
  return typeof value === 'string' && /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function currentBogotaMonth() {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'America/Bogota', year: 'numeric', month: '2-digit',
  }).formatToParts();
  return `${parts.find(({ type }) => type === 'year')?.value}-${parts.find(({ type }) => type === 'month')?.value}`;
}

export function occupancyCsv(month: string, rows: OccupancyRow[]) {
  // Protege la hoja de cálculo contra fórmulas en nombres de área administrables.
  const escape = (text: string) => {
    const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(text) ? `'${text}` : text;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  return '\uFEFFMes,Área,Minutos ocupados\r\n' + rows
    .map(({ area, minutes }) => `${month},${escape(area)},${minutes}\r\n`).join('');
}
