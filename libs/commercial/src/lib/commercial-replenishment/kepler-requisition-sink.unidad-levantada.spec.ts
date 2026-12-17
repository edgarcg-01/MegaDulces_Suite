import type { KeplerRequisitionEntrada, UnidadLevantada } from '@megadulces/contracts';

import { KeplerRequisitionSinkAdapter } from './kepler-requisition-sink.adapter';

/**
 * `[PQ.197]` — **el traspaso se escribe en la unidad en que se levantó, cableado dentro de `entregar()`.**
 *
 * El caso (2026-12-16): Morelia Madero pidió CAJAS y a Morelia Abastos le llegó un pedido de PAQUETES. DT31
 * «en la unidad levantada es en la que se escribe» · DT32 «no puede escribir fracciones, sólo en la medida kg»
 * · DT33 lo surtido nace vacío · DT35 no se escribe dos veces el mismo folio.
 *
 * Los esperados salen de esas decisiones y de cómo captura Kepler a mano el `U-D-40` (medido en prod el
 * 2026-12-16: `c56 × c58 = c9` y `c24 = c9` en 527 de 527, `c51 = c56`, `c52`–`c54` vacías en 554 de 554), no del
 * código que se prueba. Las fichas son reales (`kepler_ods.kdii`, sucursal 08), salvo las marcadas.
 *
 * ⚠️ **LÍMITE DECLARADO:** el cliente es un doble, no un Postgres. El SQL completo contra un Kepler vivo lo corre
 * `kepler-requisition-sink.ensayo.spec.ts` desde `md`.
 */
const FICHAS: Record<string, Record<string, string>> = {
  '32008': { c11: 'PAQ', c77: '51.5', c78: '51.50', c79: '720.99', c80: 'PAQ', c81: '1.00', c83: 'CJA', c84: '14.00' },
  '17104': { c11: 'KG', c77: '46.55', c78: '46.55', c79: '931.00', c80: 'KG', c81: '1.00', c83: 'BTO', c84: '20.00' },
  '97204': { c11: 'PZA', c77: '18', c78: '18.00', c79: '18.00', c80: 'PZA', c81: '1.00', c83: 'PZA', c84: '1.00' },
  // El bulto con decimales (95579, `[COT.45]`): 19.75 por bulto.
  '95579': { c11: 'KG', c77: '40', c78: '', c79: '790.00', c80: 'KG', c81: '1.00', c83: 'BTO', c84: '19.75' },
  // De laboratorio: tres peldaños, para la unidad que no es ni la base ni la caja.
  DSP144: { c11: 'PZA', c77: '2', c78: '24.00', c79: '288.00', c80: 'DSP', c81: '12.00', c83: 'CJA', c84: '144.00' },
};

type Escrito = { sku: string; c9: number; c12: number; c13: number; c24: number; c11: string; c55: string; c56: string; c57: string; c58: string; surtido: string; c51?: string; c28?: string };

/** `yaEsta`: en qué consulta de folio contesta que el documento ya existe (1 = al entrar, 2 = con el contador tomado). */
function doble(o: { yaEsta?: 1 | 2; cancelado?: boolean } = {}) {
  const renglones: Escrito[] = [];
  const pasos: string[] = [];
  let consultasDeFolio = 0;
  const client = {
    async query(sql: string, params: unknown[] = []) {
      const s = sql.trim();
      if (/^(BEGIN|ROLLBACK|COMMIT)/.test(s)) pasos.push(s);
      if (s.includes("btrim(c24) LIKE ($2::text || ' %')")) {
        consultasDeFolio++;
        pasos.push(`folio:${params[1]}`);
        return consultasDeFolio === o.yaEsta ? { rowCount: 1, rows: [{ c6: '0002400', c43: o.cancelado ? 'C' : 'N', n: 7 }] } : { rowCount: 0, rows: [] };
      }
      if (s.includes('[PQ.134]')) return { rowCount: 1, rows: [{ c43: 'N', renglones: 15 }] };
      if (s.includes('FROM md.pv_suc_ip')) return { rowCount: 1, rows: [{ ti: 'TI009', nombre: 'MORELIA MADERO' }] };
      if (s.includes('SELECT btrim(c1) AS sku, c11, c77')) {
        const rows = [...new Set(params[0] as string[])].filter((x) => FICHAS[x]).map((x) => ({ sku: x, ...FICHAS[x] }));
        return { rowCount: rows.length, rows };
      }
      if (s.includes('FROM md.sqliov')) { pasos.push('contador'); return { rowCount: 1, rows: [{ c4: '0002401' }] }; }
      if (s.includes('UPDATE md.sqliov')) return { rowCount: 1, rows: [] };
      if (s.includes('coalesce(max(c6::int)')) return { rowCount: 1, rows: [{ m: 2400 }] };
      if (s.includes('CREATE TEMP TABLE _h')) return { rowCount: 1, rows: [] };
      if (s.includes('CREATE TEMP TABLE _l')) return { rowCount: Number(params[6]), rows: [] };
      if (s.startsWith('UPDATE _l SET c6=')) {
        const [, sku, c9, , c12, c13, , c57, c56, , , c11, c55, c58] = params as [unknown, string, number, unknown, number, number, unknown, string, string, unknown, unknown, string, string, string];
        renglones.push({ sku, c9, c12, c13, c24: c9, c11, c55, c56, c57, c58, surtido: 'DEL MOLDE' });
      }
      if (s.startsWith('UPDATE _l SET c51=')) {
        const r = renglones[Number(params[2]) - 1];
        r.c51 = String(params[0]); r.c28 = String(params[1]);
        if (/c52=''/.test(s) && /c53=''/.test(s) && /c54=''/.test(s)) r.surtido = '';
      }
      return { rowCount: 0, rows: [] };
    },
    release() { /* el doble no tiene conexión */ },
  };
  return { client, renglones, pasos };
}

function adaptador(d: ReturnType<typeof doble>): KeplerRequisitionSinkAdapter {
  const a = new KeplerRequisitionSinkAdapter();
  (a as unknown as { poolDe: () => unknown }).poolDe = () => ({ connect: async () => d.client });
  // `confirmar` hace el INSERT y el COMMIT: se sustituye para que nada se escriba.
  (a as unknown as { confirmar: () => Promise<void> }).confirmar = async () => { d.pasos.push('CONFIRMAR'); };
  return a;
}

const u = (cantidad: number, unidad: string, factor: number): UnidadLevantada => ({ cantidad, unidad, factor });
const ln = (sku: string, cajas: number, piezas_por_caja: number | null, costo_caja: number, pedido: UnidadLevantada | null) =>
  ({ sku, nombre: sku, cajas, piezas_por_caja, costo_caja, importe: Math.round(cajas * costo_caja * 100) / 100, pedido });
const entrada = (lineas: KeplerRequisitionEntrada['lineas'], extra: Partial<KeplerRequisitionEntrada> = {}): KeplerRequisitionEntrada => ({
  requisition_id: 'r1', folio_suite: 'RQ-2026-04900', tipo: 'traspaso', sucursal: '08', destino_sucursal: '07',
  fecha: '2026-12-17', total: 1, tope_dia: null, lineas, ...extra,
});

const env = { ...process.env };
beforeEach(() => {
  process.env['KEPLER_PUSH_URL_08'] = 'postgres://doble/md_08';
  process.env['KEPLER_PED_TEMPLATE_FOLIO_08'] = '0001575';
});
afterEach(() => { process.env = { ...env }; });

describe('[PQ.197] DT31: en la unidad levantada es en la que se escribe', () => {
  it('⭐ el caso: 40 cajas de 14 salen como 40 CJA, no como 560 PAQ', async () => {
    const d = doble();
    const r = await adaptador(d).entregar(entrada([ln('32008', 40, 14, 720.99, u(40, 'CJA', 14))]));
    expect(r.motivo).toBeUndefined();
    const k = d.renglones[0];
    expect(k).toMatchObject({ c55: 'CJA', c56: '40', c58: '14', c51: '40', c57: '720.99' });
    // La LÍNEA sigue en unidad base, como la escribe Kepler: lo que suma el inventario no cambió.
    expect(k).toMatchObject({ c11: 'PAQ', c9: 560, c24: 560, c12: 51.4993, c13: 28839.6 });
    expect(Number(k.c56) * Number(k.c58)).toBe(k.c9);
  });

  it('⭐ 14 paquetes salen como 14 PAQ aunque completen una caja', async () => {
    const d = doble();
    await adaptador(d).entregar(entrada([ln('32008', 1, 14, 720.99, u(14, 'PAQ', 1))]));
    expect(d.renglones[0]).toMatchObject({ c11: 'PAQ', c9: 14, c55: 'PAQ', c56: '14', c58: '1', c51: '14', c12: 51.4993, c57: '51.5' });
  });

  it('el mismo producto en cajas y en paquetes son dos renglones, cada uno en lo suyo', async () => {
    const d = doble();
    const r = await adaptador(d).entregar(entrada([
      ln('32008', 2, 14, 720.99, u(2, 'CJA', 14)), ln('32008', 0.429, 14, 720.99, u(6, 'PAQ', 1)),
    ]));
    expect(r.kepler?.renglones).toBe(2);
    expect(d.renglones.map((k) => [k.c55, k.c56, k.c9])).toEqual([['CJA', '2', 28], ['PAQ', '6', 6]]);
  });

  it('la Suite dice CJA y la ficha de quien surte BTO, con el mismo factor: sale en BTO', async () => {
    const d = doble();
    await adaptador(d).entregar(entrada([ln('17104', 10, 20, 931, u(10, 'CJA', 20))]));
    expect(d.renglones[0]).toMatchObject({ c11: 'KG', c9: 200, c55: 'BTO', c56: '10', c58: '20', c57: '931' });
  });

  it('un bulto de 19.75 kilos es UNO, entero: 1 BTO, 19.75 KG', async () => {
    const d = doble();
    const r = await adaptador(d).entregar(entrada([ln('95579', 3, 19.75, 790, u(3, 'BTO', 19.75))]));
    expect(r.motivo).toBeUndefined();
    expect(d.renglones[0]).toMatchObject({ c9: 59.25, c24: 59.25, c55: 'BTO', c56: '3', c58: '19.75', c57: '790' });
  });

  it('la unidad de en medio (exhibidor de 12 en caja de 144) lleva SU costo: 24, no los 288 de la caja', async () => {
    const d = doble();
    await adaptador(d).entregar(entrada([ln('DSP144', 0.25, 144, 288, u(3, 'DSP', 12))]));
    expect(d.renglones[0]).toMatchObject({ c11: 'PZA', c9: 36, c12: 2, c55: 'DSP', c56: '3', c58: '12', c57: '24' });
  });

  it('un producto sin caja va en su unidad', async () => {
    const d = doble();
    await adaptador(d).entregar(entrada([ln('97204', 25, 1, 18, u(25, 'PZA', 1))]));
    expect(d.renglones[0]).toMatchObject({ c11: 'PZA', c9: 25, c55: 'PZA', c56: '25', c58: '1', c57: '18' });
  });

  it('una requisición anterior, que no guardó la unidad, sale como antes: en unidad base', async () => {
    const d = doble();
    const r = await adaptador(d).entregar(entrada([ln('32008', 40, 14, 720.99, null)]));
    expect(r.estado).toBe('entregada');
    expect(d.renglones[0]).toMatchObject({ c11: 'PAQ', c9: 560, c55: 'PAQ', c56: '560', c58: '1' });
  });
});

describe('[PQ.197] lo que no se puede escribir en su unidad se rechaza entero, y dice cuál', () => {
  const rechaza = async (l: ReturnType<typeof ln>, ...textos: string[]) => {
    const d = doble();
    const r = await adaptador(d).entregar(entrada([ln('32008', 1, 14, 720.99, u(1, 'CJA', 14)), l]));
    expect(r.estado).toBe('rechazada');
    expect(r.lineas?.map((x) => x.sku)).toEqual([l.sku]);
    for (const t of textos) expect(r.motivo).toContain(t);
    expect(d.pasos).not.toContain('BEGIN');
  };

  it('⛔ quien surte no maneja esa unidad: nunca cae a la base en silencio', () =>
    rechaza(ln('17104', 5, 20, 931, u(50, 'PAQ', 2)), '17104 50 PAQ ×2', 'sucursal 08', 'KG, caja BTO ×20'));
  it('⛔ mismo rótulo, otro factor', () =>
    rechaza(ln('32008', 5, 12, 600, u(5, 'CJA', 12)), '32008 5 CJA ×12', 'PAQ, caja CJA ×14'));
  it('⛔ DT32: una fracción de bulto', () =>
    rechaza(ln('17104', 1.5, 20, 931, u(1.5, 'BTO', 20)), '17104 1.5 BTO ×20', 'sólo los kilos'));
  it('⛔ lo pedido y lo guardado en cajas no son lo mismo', () =>
    rechaza(ln('17104', 10, 20, 931, u(9, 'BTO', 20)), 'no son la misma cantidad'));
  it('⛔ sin ficha allá', () =>
    rechaza(ln('NOEXISTE', 1, 10, 10, u(1, 'CJA', 10)), 'no tiene ficha con unidad base'));
  it('⛔ la Suite no sabe su caja', () =>
    rechaza(ln('17104', 10, null, 931, u(10, 'BTO', 20)), 'no sabe cuántas piezas'));
});

describe('[PQ.197] DT33: lo surtido, checado y embarcado nace vacío', () => {
  it.each([['con unidad', u(1, 'CJA', 14)], ['sin unidad (anterior)', null]])('%s', async (_t, p) => {
    const d = doble();
    await adaptador(d).entregar(entrada([ln('32008', 1, 14, 720.99, p)]));
    expect(d.renglones[0].surtido).toBe('');
    expect(d.renglones[0].c28).toBe('AUTORIZADO');
  });
});

describe('[PQ.197] DT35: el mismo pedido no se escribe dos veces', () => {
  const linea = [ln('32008', 1, 14, 720.99, u(1, 'CJA', 14))];

  it('⭐ ya estaba (la respuesta se perdió): devuelve ESE folio y no abre transacción, ni con el tope lleno', async () => {
    const d = doble({ yaEsta: 1 });
    const r = await adaptador(d).entregar(entrada(linea, { tope_dia: 0 }));
    expect(r).toEqual({ estado: 'entregada', ya_estaba: true, kepler: { sucursal: '08', folio: '0002400', renglones: 7 } });
    expect(d.pasos).toEqual(['folio:RQ-2026-04900']);
  });

  it('⭐ dos envíos a la vez: el segundo lo ve ya con el contador tomado, deshace y devuelve el del primero', async () => {
    const d = doble({ yaEsta: 2 });
    const r = await adaptador(d).entregar(entrada(linea));
    expect(r).toMatchObject({ estado: 'entregada', ya_estaba: true, kepler: { folio: '0002400' } });
    expect(d.pasos).toEqual(['folio:RQ-2026-04900', 'BEGIN', 'contador', 'folio:RQ-2026-04900', 'ROLLBACK']);
  });

  it('⛔ cancelado en Kepler a propósito: no se revive', async () => {
    const r = await adaptador(doble({ yaEsta: 1, cancelado: true })).entregar(entrada(linea));
    expect(r.ya_estaba).toBe(true);
  });

  it('CONTROL: si no está, se escribe', async () => {
    const d = doble();
    const r = await adaptador(d).entregar(entrada(linea));
    expect(r.ya_estaba).toBeUndefined();
    expect(r.kepler).toEqual({ sucursal: '08', folio: '0002401', renglones: 1 });
    expect(d.pasos.at(-1)).toBe('CONFIRMAR');
  });
});
