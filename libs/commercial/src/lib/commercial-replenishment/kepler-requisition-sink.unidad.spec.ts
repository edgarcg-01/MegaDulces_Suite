import type { KeplerRequisitionEntrada } from '@megadulces/contracts';

import { KeplerRequisitionSinkAdapter } from './kepler-requisition-sink.adapter';

/**
 * `[PQ.112.7]` DR6 — **qué caja aplica el adaptador, cableado dentro de `entregar()`.** La FORMA del
 * renglón se prueba en `renglon-kepler.spec.ts`; aquí se prueba la DECISIÓN: que una compra en cajas
 * enteras pase a unidad base, y que los dos rechazos fail-closed —ficha sin factor, y factor de la
 * Suite distinto del de la ficha— NO abran la transacción (nada llega a Kepler).
 *
 * Reemplaza al freno de `[PQ.112.8]`, que comparaba el RÓTULO (`CJA` en la ficha o no) y rechazaba la
 * compra entera. Ya nada sale en `CJA`, así que lo que hay que contrastar es el FACTOR.
 *
 * El cliente es un doble que contesta por el texto de la consulta con fichas REALES de
 * `kepler_ods.kdii` (prod, sólo lectura, 2026-12-02). Para lo que no frena, el doble dice que la
 * plantilla no existe: el rechazo «No existe el documento plantilla» prueba que pasó el freno y
 * llegó a `BEGIN`, sin escribir nada.
 *
 * ⚠️ **LÍMITE DECLARADO:** el doble no es Postgres. El freno no agrega SQL (reusa la lectura de
 * `md.kdii` que ya hacía `[PQ.87]`), pero el recorrido completo contra los Kepler reales es el
 * ensayo `kepler-requisition-sink.ensayo.spec.ts` (`KEPLER_ENSAYO=1`), que aquí queda NO MEDIDO.
 */
const FICHAS: Record<string, Record<string, string>> = {
  '17104': { c11: 'KG', c77: '46.55', c78: '46.55', c79: '931.00', c80: 'KG', c81: '1.00', c83: 'BTO', c84: '20.00' },
  '32008': { c11: 'PAQ', c77: '51.5', c78: '51.50', c79: '720.99', c80: 'PAQ', c81: '1.00', c83: 'CJA', c84: '14.00' },
  '97204': { c11: 'PZA', c77: '18', c78: '18.00', c79: '18.00', c80: 'PZA', c81: '1.00', c83: 'PZA', c84: '1.00' },
  // Rotula una caja y no dice cuántas piezas trae (ni factor capturado ni costo del peldaño): la
  // ficha declara IGNORANCIA, y convertir con un factor inventado es el error de 50× de `[KR.6]`.
  '55555': { c11: 'PZA', c77: '10', c78: '', c79: '', c80: 'PZA', c81: '1.00', c83: 'CJA', c84: '0' },
};

function dobleKepler() {
  const sqls: string[] = [];
  const client = {
    async query(sql: string, params: unknown[] = []) {
      sqls.push(sql.trim().split(/\s+/).slice(0, 6).join(' '));
      if (sql.includes('FROM md.kdxd')) return { rowCount: 1, rows: [{ code: 'PRV01', nombre: 'PROVEEDOR DE PRUEBA', dias: '30' }] };
      if (sql.includes('SELECT btrim(c1) AS sku, c11, c77')) {
        const rows = (params[0] as string[]).filter((s) => FICHAS[s]).map((s) => ({ sku: s, ...FICHAS[s] }));
        return { rowCount: rows.length, rows };
      }
      if (sql.includes('SELECT btrim(c1) AS sku, c18, c19')) {
        const rows = (params[0] as string[]).filter((s) => FICHAS[s]).map((s) => ({ sku: s, c18: '-16', c19: '0' }));
        return { rowCount: rows.length, rows };
      }
      if (sql.includes('CREATE TEMP TABLE _h')) return { rowCount: 0, rows: [] };
      return { rowCount: 0, rows: [] };
    },
    release() { /* el doble no tiene conexión */ },
  };
  return { client, sqls, abrioTransaccion: () => sqls.some((s) => s.startsWith('BEGIN')) };
}

function adaptador(d: ReturnType<typeof dobleKepler>): KeplerRequisitionSinkAdapter {
  const a = new KeplerRequisitionSinkAdapter();
  // `poolDe` es privado: se sustituye para no abrir una conexión de verdad.
  (a as unknown as { poolDe: () => unknown }).poolDe = () => ({ connect: async () => d.client });
  return a;
}

const entrada = (lineas: KeplerRequisitionEntrada['lineas']): KeplerRequisitionEntrada => ({
  requisition_id: 'r1', folio_suite: 'RQ-2026-04011', tipo: 'compra', sucursal: '08',
  proveedor_code: 'PRV01', proveedor_nombre: 'PROVEEDOR DE PRUEBA', fecha: '2026-12-02', total: 9310,
  tope_dia: null, lineas,
});

const ln = (sku: string, cajas: number, piezas_por_caja: number | null, costo_caja: number) =>
  ({ sku, nombre: sku, cajas, piezas_por_caja, costo_caja, importe: cajas * costo_caja });

describe('[PQ.112.7] entregar(): la compra nace en unidad base, con la caja de la ficha', () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env['KEPLER_PUSH_URL_08'] = 'postgres://doble/md_08';
    process.env['KEPLER_REQ_TEMPLATE_FOLIO_08'] = '0000001';
  });
  afterEach(() => { process.env = { ...env }; });

  it('⭐ la OC 08-0000563: 10 bultos de 17104 YA NO se frena — pasa a KG y llega a BEGIN', async () => {
    const d = dobleKepler();
    const r = await adaptador(d).entregar(entrada([ln('17104', 10, 20, 931)]));
    // El rechazo por plantilla inexistente es la señal de que pasó la decisión y abrió transacción.
    expect(r.motivo).toMatch(/No existe el documento plantilla/);
    expect(d.abrioTransaccion()).toBe(true);
  });

  it('⭐ mezclada con una caja CJA de verdad: ahora salen las dos, ninguna frena', async () => {
    const d = dobleKepler();
    const r = await adaptador(d).entregar(entrada([ln('32008', 3, 14, 720.99), ln('17104', 10, 20, 931)]));
    expect(r.motivo).toMatch(/No existe el documento plantilla/);
    expect(d.abrioTransaccion()).toBe(true);
  });

  it('⛔ la ficha rotula caja y no dice cuántas piezas trae → rechazada, sin abrir transacción', async () => {
    const d = dobleKepler();
    const r = await adaptador(d).entregar(entrada([ln('55555', 4, 12, 120)]));
    expect(r.estado).toBe('rechazada');
    expect(r.motivo).toContain('no dice cuántas piezas trae la caja de 55555');
    expect(r.lineas).toEqual([{ sku: '55555', motivo: 'la ficha de Kepler no declara el factor de su caja' }]);
    expect(d.abrioTransaccion()).toBe(false);
  });

  it('⛔ el factor de la Suite no es el de la ficha (17104: Suite 24, ficha 20) → rechazada', async () => {
    const d = dobleKepler();
    const r = await adaptador(d).entregar(entrada([ln('17104', 10, 24, 931)]));
    expect(r.estado).toBe('rechazada');
    expect(r.motivo).toContain('17104 Suite 24 / ficha BTO ×20');
    expect(r.motivo).toContain('la cantidad en unidad base saldría distinta');
    expect(d.abrioTransaccion()).toBe(false);
  });

  it('⛔ una mezclada con un renglón de factor distinto frena el documento ENTERO', async () => {
    const d = dobleKepler();
    const r = await adaptador(d).entregar(entrada([ln('32008', 3, 14, 720.99), ln('17104', 10, 24, 931)]));
    expect(r.estado).toBe('rechazada');
    expect(r.lineas?.map((l) => l.sku)).toEqual(['17104']);
    expect(d.abrioTransaccion()).toBe(false);
  });

  it('⛔ la SUITE no declara factor (NaN) → rechazada: no se puede contrastar con la ficha', async () => {
    // ⛔ Antes esto PASABA: Number(undefined) es NaN, toda comparación con NaN es falsa, y
    // factorCoincideConFicha devolvía true por no poder desmentirlo. Lo encontró el ensayo contra
    // Kepler, que arma su línea sin piezas_por_caja.
    const d = dobleKepler();
    const r = await adaptador(d).entregar(entrada([{ sku: '17104', nombre: '17104', cajas: 10, piezas_por_caja: null, costo_caja: 931, importe: 9310 }]));
    expect(r.estado).toBe('rechazada');
    expect(r.motivo).toContain('la Suite no sabe cuántas piezas trae la caja de 17104');
    expect(d.abrioTransaccion()).toBe(false);
  });

  it('CONTROL: 32008 en cajas enteras, factor 14 que SÍ coincide con su ficha → llega a BEGIN', async () => {
    const d = dobleKepler();
    const r = await adaptador(d).entregar(entrada([ln('32008', 3, 14, 720.99)]));
    expect(r.motivo).toMatch(/No existe el documento plantilla/);
    expect(d.abrioTransaccion()).toBe(true);
  });

  it('CONTROL: media caja de 17104 = 10 KG enteros va en KG con factor 1 (`[PQ.17]`) → pasa', async () => {
    const d = dobleKepler();
    const r = await adaptador(d).entregar(entrada([ln('17104', 0.5, 20, 931)]));
    expect(r.motivo).toMatch(/No existe el documento plantilla/);
    expect(d.abrioTransaccion()).toBe(true);
  });

  it('CONTROL: 97204, ficha sin caja y la Suite en cajas de 1 → va en PZA (`[PQ.87]`), no se frena', async () => {
    const d = dobleKepler();
    const r = await adaptador(d).entregar(entrada([ln('97204', 25, 1, 18)]));
    expect(r.motivo).toMatch(/No existe el documento plantilla/);
    expect(d.abrioTransaccion()).toBe(true);
  });
});

/**
 * ⭐⭐ `[PQ.112.7]` **El camino feliz, hasta el UPDATE del renglón.** Es la única prueba que cruza la
 * FRONTERA entre las dos mitades del cambio: el adaptador decide qué caja aplica, `renglonKepler`
 * decide cómo se escribe, y hasta aquí nada verificaba que la decisión llegara a la escritura.
 *
 * ⛔ Nació de una prueba negativa que SOBREVIVIÓ: el mutante «las cajas enteras vuelven a escribirse
 * en CJA» —el defecto exacto de `[PQ.112.8]`— pasaba en verde, porque las pruebas de decisión sólo
 * miraban rechazos y las de forma sólo miraban la función pura. Un hueco en la frontera no lo ve
 * ninguna de las dos mitades.
 *
 * El doble deja llegar la plantilla y el contador, y `confirmar` se sustituye: nada se escribe ni se
 * hace COMMIT. Lo que se captura son los PARÁMETROS con que se habría escrito `md.kdm2`.
 */
function dobleCompleto() {
  const renglones: unknown[][] = [];
  const client = {
    async query(sql: string, params: unknown[] = []) {
      const s = sql.trim();
      if (s.includes('FROM md.kdxd')) return { rowCount: 1, rows: [{ code: 'PRV01', nombre: 'PROVEEDOR DE PRUEBA', dias: '30' }] };
      if (s.includes('SELECT btrim(c1) AS sku, c11, c77')) {
        const rows = (params[0] as string[]).filter((x) => FICHAS[x]).map((x) => ({ sku: x, ...FICHAS[x] }));
        return { rowCount: rows.length, rows };
      }
      if (s.includes('SELECT btrim(c1) AS sku, c18, c19')) {
        const rows = (params[0] as string[]).filter((x) => FICHAS[x]).map((x) => ({ sku: x, c18: '-16', c19: '0' }));
        return { rowCount: rows.length, rows };
      }
      // El contador de folios: un valor REAL de `sqliov.c4` (siete dígitos).
      if (s.includes('FROM md.sqliov')) return { rowCount: 1, rows: [{ c4: '0000100' }] };
      if (s.includes('UPDATE md.sqliov')) return { rowCount: 1, rows: [] };
      if (s.includes('coalesce(max(c6::int)')) return { rowCount: 1, rows: [{ m: 99 }] };
      if (s.includes('CREATE TEMP TABLE _h')) return { rowCount: 1, rows: [] };
      if (s.includes('CREATE TEMP TABLE _l')) return { rowCount: Number(params[6]), rows: [] };
      // ⭐ lo que se iba a escribir en el renglón de Kepler.
      if (s.startsWith('UPDATE _l SET c6=')) renglones.push(params);
      return { rowCount: 0, rows: [] };
    },
    release() { /* el doble no tiene conexión */ },
  };
  return { client, renglones };
}

function adaptadorCompleto(d: ReturnType<typeof dobleCompleto>): KeplerRequisitionSinkAdapter {
  const a = new KeplerRequisitionSinkAdapter();
  (a as unknown as { poolDe: () => unknown }).poolDe = () => ({ connect: async () => d.client });
  // `confirmar` hace el INSERT y el COMMIT: se sustituye para que nada se escriba.
  (a as unknown as { confirmar: () => Promise<void> }).confirmar = async () => undefined;
  return a;
}

describe('[PQ.112.7] lo que de verdad se escribe en kdm2', () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env['KEPLER_PUSH_URL_08'] = 'postgres://doble/md_08';
    process.env['KEPLER_REQ_TEMPLATE_FOLIO_08'] = '0000001';
  });
  afterEach(() => { process.env = { ...env }; });

  it('⭐ 10 bultos del 17104 se escriben como 200 KG con BTO ×20 aparte, NO como 10 CJA', async () => {
    const d = dobleCompleto();
    const r = await adaptadorCompleto(d).entregar(entrada([ln('17104', 10, 20, 931)]));

    expect(r.estado).toBe('entregada');
    expect(d.renglones).toHaveLength(1);
    // El orden de los parámetros del UPDATE: [folio, sku, c9, nombre, c12, c13, c7, c57, c56, c10, fecha, c11, c55, c58]
    const [, sku, c9, , c12, c13, , c57, c56, , , c11, c55, c58] = d.renglones[0];
    expect(sku).toBe('17104');
    expect(c11).toBe('KG');      // ⛔ el defecto de PQ.112.8 ponía 'CJA'
    expect(c9).toBe(200);        // ⛔ el defecto ponía 10
    expect(c12).toBe(46.55);     // ⛔ el defecto ponía 931
    expect(c55).toBe('BTO');
    expect(c56).toBe('10');
    expect(c57).toBe('931');
    expect(c58).toBe('20');      // ⛔ el defecto ponía '1'
    expect(c13).toBe(9310);
  });

  it('la unidad resuelta que se devuelve declara la caja de la ficha, no CJA', async () => {
    const d = dobleCompleto();
    const r = await adaptadorCompleto(d).entregar(entrada([ln('17104', 10, 20, 931)]));
    expect(r.lineas).toEqual([{ sku: '17104', unidad: 'KG', unidad_caja: 'BTO', por_caja: 20, cantidad: 200, presentacion: 10, divisor: 20 }]);
  });

  it('`[PQ.87]` una ficha sin caja (97204) se escribe en PZA con factor 1', async () => {
    const d = dobleCompleto();
    const r = await adaptadorCompleto(d).entregar(entrada([ln('97204', 25, 1, 18)]));

    expect(r.estado).toBe('entregada');
    const [, , c9, , c12, , , , , , , c11, c55, c58] = d.renglones[0];
    expect(c11).toBe('PZA');
    expect(c55).toBe('PZA');
    expect(c58).toBe('1');
    expect(c9).toBe(25);
    expect(c12).toBe(18);
  });

  it('una compra mixta escribe CADA renglón con la caja de SU ficha', async () => {
    const d = dobleCompleto();
    const r = await adaptadorCompleto(d).entregar(entrada([ln('32008', 3, 14, 720.99), ln('17104', 10, 20, 931)]));

    expect(r.estado).toBe('entregada');
    expect(d.renglones).toHaveLength(2);
    expect(d.renglones.map((p) => [p[1], p[11], p[12], p[13], p[2]])).toEqual([
      ['32008', 'PAQ', 'CJA', '14', 42],
      ['17104', 'KG', 'BTO', '20', 200],
    ]);
  });
});
