import type { KeplerRequisitionEntrada } from '@megadulces/contracts';

import { KeplerRequisitionSinkAdapter } from './kepler-requisition-sink.adapter';

/**
 * `[PQ.112.8]` **El freno de unidad, cableado dentro de `entregar()`.** La regla pura vive en
 * `ficha-kepler.spec.ts`; aquí se prueba que el adaptador la aplique a los renglones que de verdad
 * irían en `CJA` y que, al frenar, NO abra la transacción (nada llega a Kepler).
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

describe('[PQ.112.8] entregar(): la compra no sale en una unidad que su ficha no tiene', () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env['KEPLER_PUSH_URL_08'] = 'postgres://doble/md_08';
    process.env['KEPLER_REQ_TEMPLATE_FOLIO_08'] = '0000001';
  });
  afterEach(() => { process.env = { ...env }; });

  it('⛔ la OC 08-0000563: 10 bultos de 17104 → rechazada con el SKU, y sin abrir transacción', async () => {
    const d = dobleKepler();
    const r = await adaptador(d).entregar(entrada([ln('17104', 10, 20, 931)]));
    expect(r.estado).toBe('rechazada');
    expect(r.motivo).toContain('17104 (KG, caja BTO ×20)');
    expect(r.lineas).toEqual([{ sku: '17104', motivo: 'en Kepler (sucursal 08) se maneja en KG, caja BTO ×20: no tiene CJA' }]);
    expect(d.abrioTransaccion()).toBe(false);
  });

  it('⛔ mezclada con una caja CJA de verdad: frena el documento entero y sólo nombra 17104', async () => {
    const d = dobleKepler();
    const r = await adaptador(d).entregar(entrada([ln('32008', 3, 14, 720.99), ln('17104', 10, 20, 931)]));
    expect(r.estado).toBe('rechazada');
    expect(r.lineas?.map((l) => l.sku)).toEqual(['17104']);
    expect(d.abrioTransaccion()).toBe(false);
  });

  it('CONTROL: 32008 en cajas enteras (su ficha tiene CJA) pasa el freno y llega a BEGIN', async () => {
    const d = dobleKepler();
    const r = await adaptador(d).entregar(entrada([ln('32008', 3, 14, 720.99)]));
    expect(r.motivo).toMatch(/No existe el documento plantilla/);
    expect(d.abrioTransaccion()).toBe(true);
  });

  it('CONTROL: media caja de 17104 = 10 KG enteros va en la unidad base (KG), no en CJA → pasa', async () => {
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
