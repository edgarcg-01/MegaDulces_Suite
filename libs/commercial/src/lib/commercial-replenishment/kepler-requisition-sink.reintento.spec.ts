import type { KeplerRequisitionEntrada, UnidadLevantada } from '@megadulces/contracts';

import { KeplerRequisitionSinkAdapter } from './kepler-requisition-sink.adapter';
import { MOTIVO_PEDIDO_REPETIDO } from './traspaso-repetido';

/**
 * `[PQ.198]` — lo que el escritor de Kepler hace distinto cuando un traspaso se reintenta:
 *   · DT38: desde el segundo intento, no escribe si quien surte ya tiene un pedido vivo a este destino, capturado
 *     desde la aprobación, con alguno de estos productos;
 *   · el tope se vuelve a contar con el contador tomado (dos envíos a la vez leían los dos «1 de 2»);
 *   · si falla al confirmar, no se sabe si quedó: se dice así (`dudosa`), no «rechazada»;
 *   · `buscarTraspasos`: antes de cerrar, se le pregunta a Kepler por el folio, y nunca lanza.
 *
 * ⚠️ **LÍMITE DECLARADO:** el cliente es un doble, no un Postgres. El SQL contra un Kepler vivo lo corre
 * `kepler-requisition-sink.ensayo.spec.ts` desde `md`.
 */
interface Opciones {
  /** Lo que contesta la consulta del pedido repetido. */
  repetido?: Array<{ folio: string; dia: string; hora: string; skus: string[] }>;
  /** Lo que contesta cada conteo del tope, en orden. */
  conteos?: number[];
  /** `confirmar` lanza este error. */
  confirmarFalla?: string;
  /** Lo que contesta la búsqueda por folio; un `Error` la hace fallar. */
  buscados?: Array<{ rq: string; folio: string; c43: string }> | Error;
}

function doble(o: Opciones = {}) {
  const pasos: string[] = [];
  const params: Record<string, unknown[]> = {};
  let conteo = 0;
  const client = {
    async query(sql: string, p: unknown[] = []) {
      const s = sql.trim();
      if (/^(BEGIN|ROLLBACK|COMMIT)/.test(s)) pasos.push(s);
      if (s.includes('ANY($6::text[])')) { pasos.push('repetido'); params['repetido'] = p; return { rowCount: (o.repetido ?? []).length, rows: o.repetido ?? [] }; }
      if (s.includes('count(*)::int AS n')) { pasos.push('tope'); const n = (o.conteos ?? [])[conteo++] ?? 0; return { rowCount: 1, rows: [{ n }] }; }
      if (s.includes("split_part(btrim(c24), ' ', 1) AS rq")) {
        params['buscar'] = p;
        if (o.buscados instanceof Error) throw o.buscados;
        return { rowCount: (o.buscados ?? []).length, rows: o.buscados ?? [] };
      }
      if (s.includes("btrim(c24) LIKE ($2::text || ' %')")) { pasos.push('folio'); return { rowCount: 0, rows: [] }; }
      if (s.includes('[PQ.134]')) return { rowCount: 1, rows: [{ c43: 'N', renglones: 15 }] };
      if (s.includes('FROM md.pv_suc_ip')) return { rowCount: 1, rows: [{ ti: 'TI009', nombre: 'MORELIA MADERO' }] };
      if (s.includes('SELECT btrim(c1) AS sku, c11, c77')) {
        return { rowCount: 1, rows: [{ sku: '32008', c11: 'PAQ', c77: '51.5', c78: '51.50', c79: '720.99', c80: 'PAQ', c81: '1.00', c83: 'CJA', c84: '14.00' }] };
      }
      if (s.includes('FROM md.sqliov')) { pasos.push('contador'); return { rowCount: 1, rows: [{ c4: '0002401' }] }; }
      if (s.includes('coalesce(max(c6::int)')) return { rowCount: 1, rows: [{ m: 2400 }] };
      if (s.includes('UPDATE md.sqliov')) return { rowCount: 1, rows: [] };
      if (s.includes('CREATE TEMP TABLE _h')) return { rowCount: 1, rows: [] };
      if (s.includes('CREATE TEMP TABLE _l')) return { rowCount: Number(p[6]), rows: [] };
      return { rowCount: 0, rows: [] };
    },
    release() { pasos.push('release'); },
  };
  return { client, pasos, params };
}

function adaptador(d: ReturnType<typeof doble>, o: Opciones = {}): KeplerRequisitionSinkAdapter {
  const a = new KeplerRequisitionSinkAdapter();
  (a as unknown as { poolDe: () => unknown }).poolDe = () => ({ connect: async () => d.client });
  (a as unknown as { confirmar: () => Promise<void> }).confirmar = async () => {
    if (o.confirmarFalla) throw new Error(o.confirmarFalla);
    d.pasos.push('CONFIRMAR');
  };
  return a;
}

const u = (cantidad: number, unidad: string, factor: number): UnidadLevantada => ({ cantidad, unidad, factor });
const entrada = (extra: Partial<KeplerRequisitionEntrada> = {}): KeplerRequisitionEntrada => ({
  requisition_id: 'r1', folio_suite: 'RQ-2026-04900', tipo: 'traspaso', sucursal: '08', destino_sucursal: '07',
  fecha: '2026-12-17', total: 1, tope_dia: null,
  lineas: [{ sku: '32008', nombre: '32008', cajas: 2, piezas_por_caja: 14, costo_caja: 720.99, importe: 1441.98, pedido: u(2, 'CJA', 14) }],
  ...extra,
});

const env = { ...process.env };
beforeEach(() => {
  process.env['KEPLER_PUSH_URL_08'] = 'postgres://doble/md_08';
  process.env['KEPLER_PED_TEMPLATE_FOLIO_08'] = '0001575';
});
afterEach(() => { process.env = { ...env }; });

describe('[PQ.198] DT38: el reintento no pide dos veces', () => {
  const repetido = [{ folio: '0002390', dia: '17-12', hora: '10:15', skus: ['32008'] }];

  it('⭐ con el freno puesto y un pedido vivo con sus productos: no escribe, y dice cuál', async () => {
    const d = doble({ repetido });
    const r = await adaptador(d).entregar(entrada({ sin_repetir_desde: '2026-12-16T17:10:00.000Z' }));
    expect(r.estado).toBe('rechazada');
    expect(r.motivo?.startsWith(`${MOTIVO_PEDIDO_REPETIDO}: `)).toBe(true);
    expect(r.motivo).toContain('el pedido 0002390 (17-12 10:15)');
    expect(r.repetido).toEqual({ folio: '0002390', skus: ['32008'] });
    expect(d.pasos).not.toContain('contador');
    expect(d.pasos).not.toContain('CONFIRMAR');
  });

  it('pregunta con el destino (TI), el momento de México, su propio folio y sus productos', async () => {
    const d = doble();
    await adaptador(d).entregar(entrada({ sin_repetir_desde: '2026-12-16T17:10:00.000Z' }));
    expect(d.params['repetido']).toEqual(['08', 'TI009', '2026-12-16', '11:10', 'RQ-2026-04900', ['32008']]);
  });

  it('CONTROL: sin pedido repetido, escribe', async () => {
    const d = doble();
    const r = await adaptador(d).entregar(entrada({ sin_repetir_desde: '2026-12-16T17:10:00.000Z' }));
    expect(r.estado).toBe('entregada');
    expect(d.pasos).toContain('CONFIRMAR');
  });

  it('NEGATIVA: sin el freno (primer intento o «Mandar de todos modos») ni siquiera pregunta', async () => {
    const d = doble({ repetido });
    const r = await adaptador(d).entregar(entrada());
    expect(r.estado).toBe('entregada');
    expect(d.pasos).not.toContain('repetido');
  });

  it('⛔ una fecha de aprobación que no se entiende no deja pasar sin revisar', async () => {
    const d = doble();
    const r = await adaptador(d).entregar(entrada({ sin_repetir_desde: 'ayer' }));
    expect(r.estado).toBe('rechazada');
    expect(d.pasos).not.toContain('CONFIRMAR');
  });
});

describe('[PQ.198] el tope se vuelve a contar con el contador tomado', () => {
  it('⭐ si otro envío llenó el cupo mientras éste esperaba el candado: ROLLBACK y no escribe', async () => {
    const d = doble({ conteos: [1, 2] });
    const r = await adaptador(d).entregar(entrada({ tope_dia: 2 }));
    expect(r.estado).toBe('rechazada');
    expect(r.motivo).toBe('Tope diario del servidor 08 alcanzado: 2 de 2 pedidos de sucursal hoy');
    expect(d.pasos.filter((x) => x === 'tope')).toHaveLength(2);
    expect(d.pasos.indexOf('tope', d.pasos.indexOf('contador'))).toBeGreaterThan(d.pasos.indexOf('contador'));
    expect(d.pasos).toContain('ROLLBACK');
    expect(d.pasos).not.toContain('CONFIRMAR');
  });

  it('CONTROL: con cupo en los dos conteos, escribe', async () => {
    const d = doble({ conteos: [0, 1] });
    expect((await adaptador(d).entregar(entrada({ tope_dia: 2 }))).estado).toBe('entregada');
  });

  it('sin tope no cuenta', async () => {
    const d = doble();
    await adaptador(d).entregar(entrada({ tope_dia: null }));
    expect(d.pasos).not.toContain('tope');
  });
});

describe('[PQ.198] si falla al confirmar, no se sabe si quedó', () => {
  it('⭐ lo dice así y lo marca dudoso, en vez de darlo por no escrito', async () => {
    const d = doble();
    const r = await adaptador(d, { confirmarFalla: 'Connection terminated unexpectedly' }).entregar(entrada());
    expect(r).toMatchObject({ estado: 'rechazada', dudosa: true });
    expect(r.motivo).toBe('No se sabe si quedó en Kepler (falló al confirmar: Connection terminated unexpectedly)');
  });

  it('NEGATIVA: una falla antes de confirmar es un rechazo normal, no dudoso', async () => {
    const d = doble();
    const a = adaptador(d);
    (d.client as { query: (s: string, p?: unknown[]) => Promise<unknown> }).query = (() => {
      const q = d.client.query.bind(d.client);
      return async (s: string, p?: unknown[]) => { if (s.includes('FROM md.sqliov')) throw new Error('el contador no contestó'); return q(s, p); };
    })();
    const r = await a.entregar(entrada());
    expect(r.estado).toBe('rechazada');
    expect(r.dudosa).toBeUndefined();
  });
});

describe('[PQ.198] buscarTraspasos: antes de cerrar se pregunta a Kepler por el folio', () => {
  it('⭐ encuentra por el folio de la Suite en c24, y prefiere el vivo', async () => {
    const d = doble({ buscados: [
      { rq: 'RQ-1', folio: '0002001', c43: 'N' },
      { rq: 'RQ-1', folio: '0001999', c43: 'C' },
      { rq: 'RQ-2', folio: '0002002', c43: 'C' },
    ] });
    const r = await adaptador(d).buscarTraspasos('08', ['RQ-1', 'RQ-2', 'RQ-3', ' RQ-1 ']);
    expect(r.estado).toBe('contesto');
    if (r.estado !== 'contesto') return;
    expect([...r.encontrados.entries()]).toEqual([
      ['RQ-1', { folio: '0002001', cancelado: false }],
      ['RQ-2', { folio: '0002002', cancelado: true }],
    ]);
    expect(d.params['buscar']).toEqual(['08', ['RQ-1', 'RQ-2', 'RQ-3']]);
    expect(d.pasos).toContain('release');
  });

  it('⛔ si Kepler no contesta, no lanza: dice «sin respuesta» (y entonces nada se cierra)', async () => {
    const d = doble({ buscados: new Error('timeout') });
    const r = await adaptador(d).buscarTraspasos('08', ['RQ-1']);
    expect(r).toEqual({ estado: 'sin_respuesta', motivo: 'Kepler de Morelia Abastos no contestó: timeout' });
    expect(d.pasos).toContain('release');
  });

  it('un servidor sin conexión configurada es «sin servidor»: la Suite no pudo haber escrito ahí', async () => {
    const r = await adaptador(doble()).buscarTraspasos('05', ['RQ-1']);
    expect(r.estado).toBe('sin_servidor');
  });
});
