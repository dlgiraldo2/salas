import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMemberCsv } from '../src/lib/member-csv.ts';
import { isReportMonth, occupancyCsv } from '../src/lib/occupancy.ts';

test('interpreta CSV con BOM, delimitador regional y campos entre comillas', () => {
  const parsed = parseMemberCsv(
    '\uFEFFnombre;correo;área\r\n"Ana ""A""";ana@example.test;"Logística; Quito"\r\n',
  );
  assert.deepEqual(parsed, {
    members: [{ name: 'Ana "A"', email: 'ana@example.test', area: 'Logística; Quito' }],
    rowNumbers: [2],
    issues: [],
  });
});

test('conserva la línea real después de un campo multilínea y reporta filas incompletas', () => {
  const parsed = parseMemberCsv('nombre,correo,area\n"Ana\nPérez",ana@example.test,TI\nLuis,luis@example.test\n');
  assert.deepEqual(parsed.rowNumbers, [2]);
  assert.deepEqual(parsed.issues.map(({ row }) => row), [4]);
});

test('rechaza comillas abiertas y CSV sin usuarios', () => {
  assert.equal(parseMemberCsv('nombre,correo,área\n"Ana').issues[0].row, 2);
  assert.equal(parseMemberCsv('nombre,correo,área\n').issues[0].row, 1);
});

test('admite una columna de rol opcional sin desplazar los números de fila', () => {
  const parsed = parseMemberCsv('nombre;correo;área;rol\nAna;ana@example.test;TI;administrador\nLuis;luis@example.test;TI\n');
  assert.deepEqual(parsed.members, [{ name: 'Ana', email: 'ana@example.test', area: 'TI', role: 'administrador' }]);
  assert.deepEqual(parsed.rowNumbers, [2]);
  assert.equal(parsed.issues[0].row, 3);
});

test('valida meses y neutraliza fórmulas al exportar nombres de área', () => {
  assert.equal(isReportMonth('2026-12'), true);
  assert.equal(isReportMonth('2026-13'), false);
  assert.equal(isReportMonth('0000-01'), false);
  const rows = [{ area: '=1+1', minutes: 30 }, { area: 'Compras, "A"', minutes: 15.5 }];
  assert.equal(occupancyCsv('2026-12', rows),
    '\uFEFFMes,Área,Minutos ocupados\r\n2026-12,"\'=1+1",30\r\n2026-12,"Compras, ""A""",15.5\r\n');
});
