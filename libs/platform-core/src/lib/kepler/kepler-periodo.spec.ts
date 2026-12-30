import type { PoolClient } from 'pg';

import { periodoSinAbrir, tablaCentrosDe, tablaCuentasDe, tablaPolizaAnterior, tablaPolizaDelMes } from './kepler-contable';

/** `[PGP.267]` El año nuevo: los acumulados salen de la tabla de la póliza, y sin periodo abierto no se escribe. */
describe('el periodo de Kepler', () => {
  it('⭐ los acumulados son del año de SU póliza', () => {
    expect(tablaCuentasDe('kdc22612')).toBe('kdc126');
    expect(tablaCentrosDe('kdc22612')).toBe('kdcn26');
    expect(tablaCuentasDe('kdc22701')).toBe('kdc127');
    expect(tablaCentrosDe('kdc22701')).toBe('kdcn27');
    expect(tablaCuentasDe(tablaPolizaDelMes('2027-01-01') as string)).toBe('kdc127');
    expect(tablaCuentasDe(tablaPolizaDelMes('2026-12-31') as string)).toBe('kdc126');
  });

  it('el mes anterior cruza el año', () => {
    expect(tablaPolizaAnterior('kdc22701')).toBe('kdc22612');
    expect(tablaPolizaAnterior('kdc22612')).toBe('kdc22611');
    expect(tablaPolizaAnterior('kdc22610')).toBe('kdc22609');
    expect(() => tablaPolizaAnterior('kdc126')).toThrow(/inválida/);
  });

  it('⛔ lo que no es una tabla de pólizas no arma un nombre: ese texto termina dentro de un SQL', () => {
    for (const mala of ['', 'kdc126', 'kdc22613', 'kdc22600', 'kdc2261', 'kdc22612; DROP TABLE md.kdm1', undefined as unknown as string]) {
      expect(() => tablaCuentasDe(mala)).toThrow(/inválida/);
      expect(() => tablaCentrosDe(mala)).toThrow(/inválida/);
    }
  });

  /** Un Kepler que contesta lo que se le diga de cada tabla; `pedido` guarda qué se le preguntó. */
  const kepler = (falta: { tabla?: string[]; permiso?: string[] }, cortar = false) => {
    const pedido: string[] = [];
    const query = async (_sql: string, [tablas, actos]: [string[], string[]]) => {
      const rows = tablas.map((tabla, i) => {
        pedido.push(`${actos[i]} ${tabla}`);
        const existe = !falta.tabla?.includes(tabla);
        return { tabla, acto: actos[i], existe, puede: existe && !falta.permiso?.includes(`${actos[i]} ${tabla}`) };
      });
      return { rows: cortar ? rows.slice(1) : rows };
    };
    return { c: { query } as unknown as PoolClient, pedido };
  };

  it('todo abierto → null, y pregunta por cada permiso; los centros de costo sólo si los va a tocar', async () => {
    const sin = kepler({});
    expect(await periodoSinAbrir(sin.c, '05', 'kdc22701')).toBeNull();
    expect(sin.pedido).toEqual(['SELECT kdc22701', 'INSERT kdc22701', 'SELECT kdc127', 'UPDATE kdc127']);
    const con = kepler({});
    expect(await periodoSinAbrir(con.c, '05', 'kdc22701', { centros: true })).toBeNull();
    expect(con.pedido.slice(4)).toEqual(['SELECT kdcn27', 'INSERT kdcn27', 'UPDATE kdcn27']);
  });

  it('falta la tabla → lo dice una vez y no lo confunde con un permiso', async () => {
    expect(await periodoSinAbrir(kepler({ tabla: ['kdc127'] }).c, '05', 'kdc22701'))
      .toBe('Kepler (05) todavía no abre el periodo de esta póliza: no existe kdc127');
  });

  it('existe sin permiso → dice cuál', async () => {
    expect(await periodoSinAbrir(kepler({ permiso: ['UPDATE kdc127'] }).c, '05', 'kdc22701'))
      .toBe('La Suite no tiene permiso en el periodo nuevo de Kepler (05): falta UPDATE kdc127');
  });

  it('⛔ una respuesta incompleta no cuenta como abierto', async () => {
    expect(await periodoSinAbrir(kepler({}, true).c, '05', 'kdc22701')).toMatch(/No se pudo comprobar/);
    expect(await periodoSinAbrir({ query: async () => ({ rows: [] }) } as unknown as PoolClient, '05', 'kdc22701')).toMatch(/No se pudo comprobar/);
  });
});
