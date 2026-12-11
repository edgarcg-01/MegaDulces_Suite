import type { PoolClient } from 'pg';
import { clonarFila } from './kepler-filas';

/** Un cliente de `pg` que sólo anota lo que le mandan y devuelve una fila clonada. */
function clienteFalso(): { c: PoolClient; sql: string[] } {
  const sql: string[] = [];
  const c = {
    query: async (q: string) => { sql.push(q); return { rowCount: 1, rows: [{ t: '(0,1)' }] }; },
  } as unknown as PoolClient;
  return { c, sql };
}

describe('clonarFila: el nombre de la tabla temporal', () => {
  it('[CC.38] acepta la plantilla de la ficha de CFDI (_kdfe33m10, 9 caracteres)', async () => {
    const { c, sql } = clienteFalso();
    await clonarFila(c, '_kdfe33m10', '_kdfe33m1', { c3: '0000001' });
    expect(sql[0]).toContain('INSERT INTO _kdfe33m1 SELECT * FROM _kdfe33m10');
  });

  it('sigue aceptando los nombres cortos de siempre y las tablas de md', async () => {
    const { c } = clienteFalso();
    await expect(clonarFila(c, '_kdm10', '_kdm1', {})).resolves.toBeUndefined();
    await expect(clonarFila(c, 'md.kdm1', '_h', {})).resolves.toBeUndefined();
  });

  it('rechaza un nombre de más de 10 caracteres tras el guion bajo', async () => {
    const { c, sql } = clienteFalso();
    await expect(clonarFila(c, '_abcdefghijk', '_kdm1', {})).rejects.toThrow('Tabla inválida: _abcdefghijk');
    expect(sql).toHaveLength(0);
  });

  it('rechaza un nombre que trae SQL, mayúsculas o espacios', async () => {
    const { c, sql } = clienteFalso();
    await expect(clonarFila(c, '_x; DROP', '_kdm1', {})).rejects.toThrow('Tabla inválida');
    await expect(clonarFila(c, '_KDM10', '_kdm1', {})).rejects.toThrow('Tabla inválida');
    await expect(clonarFila(c, '_kdm1', 'md.kdm1 x', {})).rejects.toThrow('Tabla inválida');
    expect(sql).toHaveLength(0);
  });
});
