export type MemberInput = { name: string; email: string; area: string; role?: string };
export type MemberIssue = { row: number; message: string };

export function parseMemberCsv(text: string) {
  const source = text.replace(/^\uFEFF/, '');
  const members: MemberInput[] = [];
  const rowNumbers: number[] = [];
  const issues: MemberIssue[] = [];
  const header = /^(?:"nombre"|nombre)([,;])(?:"correo"|correo)\1(?:"área"|"area"|área|area)(\1(?:"rol"|rol))?(?:\r\n|\n|$)/iu;
  const match = header.exec(source);
  if (!match) {
    return { members, rowNumbers, issues: [{ row: 1, message: 'Usa el encabezado nombre,correo,área.' }] };
  }

  const separator = match[1];
  const hasRole = Boolean(match[2]);
  // Una celda entre comillas admite delimitadores, saltos de línea y comillas dobles.
  const cell = new RegExp(`(?:"((?:[^"]|"")*)"|([^"${separator}\\r\\n]*))(${separator}|\\r\\n|\\n|$)`, 'y');
  let offset = match[0].length;
  let line = 2;

  while (offset < source.length) {
    const row = line;
    const values: string[] = [];
    let delimiter: string;
    do {
      cell.lastIndex = offset;
      const field = cell.exec(source);
      if (!field) {
        issues.push({ row, message: 'Formato de comillas o salto de línea inválido.' });
        return { members, rowNumbers, issues };
      }
      const [raw, quoted, plain, boundary] = field;
      values.push((quoted?.replaceAll('""', '"') ?? plain).trim());
      offset += raw.length;
      line += raw.split('\n').length - 1;
      delimiter = boundary;
    } while (delimiter === separator);

    if (values.length === 1 && values[0] === '') continue;
    if (values.length !== (hasRole ? 4 : 3)) {
      issues.push({ row, message: 'La fila debe tener las mismas columnas que el encabezado.' });
      continue;
    }
    const [name, email, area, role] = values;
    members.push({ name, email, area, ...(hasRole && { role }) });
    rowNumbers.push(row);
  }

  if (members.length === 0 && issues.length === 0) {
    issues.push({ row: 1, message: 'El CSV no contiene usuarios.' });
  }
  return { members, rowNumbers, issues };
}
