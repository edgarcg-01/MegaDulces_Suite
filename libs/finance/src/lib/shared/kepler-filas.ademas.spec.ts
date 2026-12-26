import type { PoolClient } from 'pg';

import { sumarAcumuladoAcreedor } from './kepler-filas';

/**
 * `[PGP.265]` D8 — El gasto sube DOS columnas de `kdxg` en el mismo movimiento: el cargo del mes y ese cargo sin IVA.
 * Lo esperado sale de lo medido en Kepler (anexo de cancelación de gasto §3, punto 10): diciembre es `c58` y `c22`.
 */
function clienteFalso(filas: number) {
  const q: Array<{ sql: string; params: unknown[] }> = [];
  const query = async (text: string, vals?: unknown[]) => {
    const sql = String(text).replace(/\s+/g, ' ').trim();
    q.push({ sql, params: vals ?? [] });
    if (/FROM pg_attribute/.test(sql)) {
      return { rows: Array.from({ length: 58 }, (_, i) => ({ n: `c${i + 1}`, t: i < 3 ? 'character varying' : [3, 5, 6].includes(i) ? 'timestamp without time zone' : 'numeric' })), rowCount: 58 };
    }
    return { rows: [], rowCount: /^UPDATE/.test(sql) ? filas : 1 };
  };
  return { c: { query } as unknown as PoolClient, q };
}
const GASTO = {
  sucursal: '00', acreedor: 'GG006', columna: 'c58', importe: 1160, fecha: '2026-12-22', fechas: ['c4', 'c6'] as const,
  ademas: { columna: 'c22', importe: 1000 },
};

describe('[PGP.265] D8 · sumarAcumuladoAcreedor con dos columnas', () => {
  it('sube las dos en UNA sentencia, con el mismo filtro de sucursal y acreedor', async () => {
    const { c, q } = clienteFalso(1);
    expect(await sumarAcumuladoAcreedor(c, GASTO)).toBe('actualizada');
    const u = q.filter((x) => x.sql.startsWith('UPDATE md.kdxg'));
    expect(u).toHaveLength(1);
    expect(u[0].sql).toContain('c58 = c58 + $1');
    expect(u[0].sql).toContain('c22 = c22 + $5');
    expect(u[0].sql).toContain('btrim(c2) = $3 AND btrim(c3) = $4');
    expect(u[0].params).toEqual([1160, '2026-12-22', '00', 'GG006', 1000]);
  });

  it('si la fila nace con este gasto, nace con las dos', async () => {
    const { c, q } = clienteFalso(0);
    expect(await sumarAcumuladoAcreedor(c, GASTO)).toBe('creada');
    const i = q.find((x) => x.sql.startsWith('INSERT INTO md.kdxg'));
    const cols = /\(([^)]*)\) VALUES/.exec(i?.sql ?? '')?.[1].split(', ') ?? [];
    expect(i?.params[cols.indexOf('c58')]).toBe(1160);
    expect(i?.params[cols.indexOf('c22')]).toBe(1000);
    expect(i?.params[cols.indexOf('c21')]).toBe(0);
  });

  it('⛔ el pago y la nota no la llevan: sin `ademas`, ni un parámetro de más', async () => {
    const { c, q } = clienteFalso(1);
    const { ademas: _, ...pago } = GASTO;
    await sumarAcumuladoAcreedor(c, pago);
    expect(q[0].sql).not.toContain('$5');
    expect(q[0].params).toHaveLength(4);
  });

  it.each([
    ['una columna que no es de Kepler', { columna: 'c22; DROP TABLE md.kdxg', importe: 1 }, /Columna inválida/],
    ['la misma del cargo', { columna: 'c58', importe: 1 }, /se repite/],
    ['una de fecha', { columna: 'c6', importe: 1 }, /se repite/],
    ['un importe que no es número', { columna: 'c22', importe: Number.NaN }, /Importe inválido/],
  ])('⛔ %s → no llega a SQL', async (_n, ademas, error) => {
    const { c, q } = clienteFalso(1);
    await expect(sumarAcumuladoAcreedor(c, { ...GASTO, ademas })).rejects.toThrow(error);
    expect(q).toHaveLength(0);
  });
});
