import { Logger } from '@nestjs/common';
import { VERIFICADOR_SNAPSHOT_FORMATO } from '@megadulces/contracts';
import { KpService, tasasDeFila } from './kp.service';

/**
 * `[PDV.AUT.1]` La copia de precios del equipo (formato 6) lleva las tasas de IVA e IEPS, y son las MISMAS que contesta
 * el camino en vivo para la misma fila. La caja de la Suite cobra desde esa copia (decisión DI de Edgar, 2026-12-15):
 * si las dos discreparan, la caja cobraría distinto con red que sin ella. Antes la copia no las traía y la caja anotaba
 * 0 % en su libro.
 *
 * Mismo doble de Knex que `kp.service.spec.ts` (contesta según el SQL); el SQL real lo prueba el smoke contra la base.
 */

type Fila = Record<string, unknown>;

const kdii = (o: Fila = {}): Fila => ({
  codigo: '00610', clave: '00610', bc1: '7501000000001', bc2: '', bc3: '', bc4: '', bc5: '', bc6: '', bc7: '',
  nombre: 'GEL EGO GRANDE',
  u1: 'PZA', pv1: 85.49, u2: '', pv2: null, f2: null, u3: '', pv3: null, f3: null,
  costo: 60, margen: 40, iva_raw: 16, ieps_raw: 0, sucursal: '03',
  ...o,
});

function servicio(filas: Fila[]) {
  const raw = async (sql: string) => {
    if (sql.includes('SET LOCAL')) return { rows: [] };
    if (sql.includes('bool_and')) return { rows: [] };
    if (sql.includes('WHERE btrim(c102::text) =')) return { rows: [] };
    if (sql.includes('FROM kepler_ods.kdii')) return { rows: filas };
    return { rows: [] };
  };
  const db = { raw, transaction: async (fn: (trx: { raw: typeof raw }) => unknown) => fn({ raw }) };
  return new KpService(db as never);
}

describe('[PDV.AUT.1] las tasas en la copia de precios del equipo', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('la regla: valor absoluto y entero (Kepler guarda las tasas en negativo y con decimales)', () => {
    expect(tasasDeFila({ iva_raw: '-16.0000', ieps_raw: '-8.0000' })).toEqual([16, 8]);
    expect(tasasDeFila({ iva_raw: '0.0000', ieps_raw: '0' })).toEqual([0, 0]);
    expect(tasasDeFila({ iva_raw: -18, ieps_raw: 0 })).toEqual([18, 0]);
  });

  // `[VAC.MAY.1]` El formato subió a 7 (el mayoreo cambió de regla): las tasas viajan desde el 6 y se quedan.
  it('las tasas viajan desde el formato 6: una copia anterior se declara vieja y se vuelve a bajar', () => {
    expect(VERIFICADOR_SNAPSHOT_FORMATO).toBeGreaterThanOrEqual(6);
  });

  it('cada producto de la copia trae las mismas tasas que el camino en vivo para la misma fila', async () => {
    const filas = [
      kdii({ codigo: '00610', bc1: '7501000000001', iva_raw: '-16.0000', ieps_raw: '-8.0000' }),
      kdii({ codigo: '00700', bc1: '7501000000002', iva_raw: '0.0000', ieps_raw: '0.0000' }),
      kdii({ codigo: '00800', bc1: '7501000000003', iva_raw: '-18.0000', ieps_raw: '0.0000' }),
    ];
    const snap = await servicio(filas).getPreciosTodos('03');
    expect(snap.v).toBe(VERIFICADOR_SNAPSHOT_FORMATO);
    const porCodigo = new Map(snap.productos.map((p) => [p.c, p.t]));
    expect(porCodigo.get('00610')).toEqual([16, 8]);
    expect(porCodigo.get('00700')).toEqual([0, 0]);
    expect(porCodigo.get('00800')).toEqual([18, 0]);
    // La paridad: el en vivo, sobre la MISMA fila, contesta las mismas tasas.
    for (const f of filas) {
      const vivo = await servicio([f]).getPrecio(String(f['codigo']), '03') as { iva_pct?: number; ieps_pct?: number };
      expect([vivo.iva_pct, vivo.ieps_pct]).toEqual(porCodigo.get(String(f['codigo'])));
    }
  });
});
