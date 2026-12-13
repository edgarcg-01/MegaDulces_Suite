import type { KeplerRequisitionEntrada } from '@megadulces/contracts';

import { KeplerRequisitionSinkAdapter } from './kepler-requisition-sink.adapter';
import { moldeVivo, porQueMuerto, sqlMoldeSustituto, SQL_MOLDE_CONFIGURADO } from './kepler-molde-vivo';

/**
 * `[PQ.134]` **El molde del traspaso tiene que estar vivo, y si no lo está se copia otro sano.**
 *
 * Los valores esperados salen de un TESTIGO, no de correr el código: el 2026-12-12, en prod y sólo
 * lectura (`kepler_ods`, servidor 08), el molde configurado `U-D-40 1/0001597` tenía `c43='C'` y 0
 * renglones; `1/0001575` tenía `c43='N'` y 15 renglones; y el pedido sano más reciente con el criterio
 * de D1 era `1/0002093` (medido con una consulta escrita aparte, antes de este código). La función real,
 * empaquetada y corrida contra esa copia, dio exactamente eso.
 *
 * ⚠️ **LÍMITE DECLARADO:** el doble no es Postgres. Que las dos consultas corran en el Kepler REAL
 * (tipos de `c43`, `c27`, `c100`…) sólo lo dice el ensayo `kepler-requisition-sink.ensayo.spec.ts`
 * (`KEPLER_ENSAYO=1`, desde `md`), que aquí queda NO MEDIDO. Contra la copia del ODS sí corrieron.
 */

/** Doble de Kepler que contesta el molde configurado y el sustituto por la etiqueta de su consulta. */
function dobleMolde(o: { configurado?: { c43: string; renglones: number }; sustituto?: string }) {
  const llamadas: { etiqueta: string; params: unknown[] }[] = [];
  const client = {
    async query(sql: string, params: unknown[] = []) {
      const etiqueta = sql.split('\n')[0];
      llamadas.push({ etiqueta, params });
      if (etiqueta.includes('molde configurado')) return { rowCount: o.configurado ? 1 : 0, rows: o.configurado ? [o.configurado] : [] };
      if (etiqueta.includes('molde sustituto')) return { rowCount: o.sustituto ? 1 : 0, rows: o.sustituto ? [{ folio: o.sustituto }] : [] };
      return { rowCount: 0, rows: [] };
    },
  };
  return { client, llamadas, sustitutoPedido: () => llamadas.some((l) => l.etiqueta.includes('molde sustituto')) };
}

const CONFIGURADO = { serie: '1', folio: '0001597' };

describe('[PQ.134] porQueMuerto: cuándo un molde no sirve para clonar', () => {
  it('⛔ el molde de la 08 del 12-dic: cancelado y sin renglones → «está cancelada»', () => {
    expect(porQueMuerto({ c43: 'C', renglones: 0 })).toBe('está cancelada');
  });

  it('⛔ cancelado aunque todavía traiga renglones → muerto igual', () => {
    expect(porQueMuerto({ c43: ' c ', renglones: 4 })).toBe('está cancelada');
  });

  it('⛔ abierto pero sin renglones → no hay de dónde copiar el renglón molde', () => {
    expect(porQueMuerto({ c43: 'N', renglones: 0 })).toBe('no tiene renglones');
    expect(porQueMuerto({ c43: 'N', renglones: '0' })).toBe('no tiene renglones');
  });

  it('⛔ no existe en ese servidor', () => {
    expect(porQueMuerto(undefined)).toBe('no existe en Kepler');
  });

  it('CONTROL: 1/0001575, abierto con 15 renglones → vivo', () => {
    expect(porQueMuerto({ c43: 'N', renglones: 15 })).toBeNull();
    expect(porQueMuerto({ c43: 'F', renglones: '8' })).toBeNull();
  });
});

describe('[PQ.134] moldeVivo: qué molde se clona', () => {
  it('⭐ molde cancelado → se copia el sano más reciente (0002093) y se dice cuál reemplazó y por qué', async () => {
    const d = dobleMolde({ configurado: { c43: 'C', renglones: 0 }, sustituto: '0002093' });
    const r = await moldeVivo(d.client, 'traspaso', '08', CONFIGURADO);
    expect(r).toEqual({ ok: true, valor: { serie: '1', folio: '0002093', sustituye: { folio: '0001597', porque: 'está cancelada' } } });
    // El sustituto se busca en el MISMO servidor y la MISMA serie, con el carril, el estado del tipo,
    // sin la marca de la Suite y a una sucursal (TI###).
    expect(d.llamadas[1].params).toEqual(['08', 'U', 'D', '40', '1', 'SUCURSAL', 'AUTORIZADO', 'RQ-%', 'TI%']);
  });

  it('⭐ molde que no existe en ese servidor → también se reemplaza', async () => {
    const d = dobleMolde({ sustituto: '0002093' });
    const r = await moldeVivo(d.client, 'traspaso', '08', { serie: '1', folio: '9999999' });
    expect(r.ok && r.valor.folio).toBe('0002093');
    expect(r.ok && r.valor.sustituye).toEqual({ folio: '9999999', porque: 'no existe en Kepler' });
  });

  it('⛔ muerto y sin ningún sustituto → rechazo que dice qué pasó y qué variable cambiar', async () => {
    const d = dobleMolde({ configurado: { c43: 'C', renglones: 0 } });
    const r = await moldeVivo(d.client, 'traspaso', '08', CONFIGURADO);
    expect(r.ok).toBe(false);
    const motivo = r.ok ? '' : r.motivo;
    expect(motivo).toContain('U-D-40 08/1/0001597 está cancelada');
    expect(motivo).toContain('KEPLER_PED_TEMPLATE_FOLIO_08');
    // El motivo viejo escondía la causa: ya no se dice «no tiene renglones» de un molde cancelado.
    expect(motivo).not.toContain('no tiene renglones');
  });

  it('CONTROL: molde configurado vivo → se usa tal cual y NI SIQUIERA se busca sustituto', async () => {
    const d = dobleMolde({ configurado: { c43: 'N', renglones: 15 }, sustituto: '0002093' });
    const r = await moldeVivo(d.client, 'traspaso', '08', { serie: '1', folio: '0001575' });
    expect(r).toEqual({ ok: true, valor: { serie: '1', folio: '0001575' } });
    expect(d.sustitutoPedido()).toBe(false);
    expect(d.llamadas[0].params).toEqual(['08', 'U', 'D', '40', '1', '0001575']);
  });

  it('CONTROL: la COMPRA no cambia — su molde se usa tal cual y no se consulta nada', async () => {
    const d = dobleMolde({ configurado: { c43: 'C', renglones: 0 }, sustituto: '0002093' });
    const r = await moldeVivo(d.client, 'compra', '08', { serie: '1', folio: '0000005' });
    expect(r).toEqual({ ok: true, valor: { serie: '1', folio: '0000005' } });
    expect(d.llamadas).toHaveLength(0);
  });
});

describe('[PQ.134] el criterio del sustituto, en la consulta', () => {
  const sql = sqlMoldeSustituto('traspaso');

  it('sólo documentos abiertos: ni cancelados ni ya convertidos', () => {
    expect(sql).toContain("btrim(coalesce(k.c43::text, '')) = 'N'");
  });

  it('sin responsables: surtió, checó y embarcó vacíos (las columnas `limpiar` del tipo)', () => {
    for (const col of ['c100', 'c102', 'c103']) expect(sql).toContain(`AND btrim(coalesce(k.${col}::text, '')) = ''`);
  });

  it('cada parámetro va a SU columna: $6 al carril (c27), $7 al estado (c11)', () => {
    expect(sql).toContain("upper(btrim(coalesce(k.c27::text, ''))) = $6");
    expect(sql).toContain("upper(btrim(coalesce(k.c11::text, ''))) = $7");
  });

  it('sin la marca de la Suite, en la columna donde la escribe el traspaso (c24)', () => {
    expect(sql).toContain("btrim(coalesce(k.c24::text, '')) NOT LIKE $8");
  });

  it('⛔ sólo pedidos a una SUCURSAL: el destino (c10) empieza con TI — no una ruta ni un repartidor', () => {
    expect(sql).toContain("btrim(coalesce(k.c10::text, '')) LIKE $9");
  });

  it('con renglones, la misma serie y el más reciente', () => {
    expect(sql).toContain('AND EXISTS (SELECT 1 FROM md.kdm2 x');
    expect(sql).toContain('btrim(k.c5::text) = $5');
    expect(sql).toMatch(/ORDER BY k\.c9 DESC, k\.c6 DESC\s+LIMIT 1/);
  });

  it('el configurado se revisa con la misma llave con que el sink lo clona (c1..c6)', () => {
    expect(SQL_MOLDE_CONFIGURADO).toContain('k.c1 = $1 AND k.c2 = $2 AND k.c3 = $3 AND btrim(k.c4::text) = $4 AND btrim(k.c5::text) = $5 AND k.c6 = $6');
  });
});

/**
 * El cableado: que `entregar()` CLONE el molde que eligió `moldeVivo`, no el del secreto, en las DOS
 * copias —el encabezado (`_h`) y el renglón molde (`_l`)—. El doble deja pasar el contador de folios
 * (un valor real de `sqliov.c4`, el mismo doble de `kepler-requisition-sink.unidad.spec.ts`) y
 * `confirmar` se sustituye: nada se escribe ni se hace COMMIT. Lo que se captura son los parámetros
 * con que se habría copiado cada parte.
 */
function dobleTraspaso(o: { configurado?: { c43: string; renglones: number }; sustituto?: string }) {
  const sqls: string[] = [];
  let paramsH: unknown[] = [];
  let paramsL: unknown[] = [];
  const molde = dobleMolde(o);
  const client = {
    async query(sql: string, params: unknown[] = []) {
      const s = sql.trim();
      sqls.push(s.split(/\s+/).slice(0, 6).join(' '));
      if (s.includes('[PQ.134]')) return molde.client.query(sql, params);
      if (s.includes('FROM md.pv_suc_ip')) return { rowCount: 1, rows: [{ ti: 'TI009', nombre: 'MORELIA MADERO' }] };
      if (s.includes('SELECT btrim(c1) AS sku, c11, c77')) {
        return { rowCount: 1, rows: [{ sku: '32008', c11: 'PAQ', c77: '51.5', c78: '51.50', c79: '720.99', c80: 'PAQ', c81: '1.00', c83: 'CJA', c84: '14.00' }] };
      }
      if (s.includes('FROM md.sqliov')) return { rowCount: 1, rows: [{ c4: '0000100' }] };
      if (s.includes('UPDATE md.sqliov')) return { rowCount: 1, rows: [] };
      if (s.includes('coalesce(max(c6::int)')) return { rowCount: 1, rows: [{ m: 99 }] };
      if (s.includes('CREATE TEMP TABLE _h')) { paramsH = params; return { rowCount: 1, rows: [] }; }
      if (s.includes('CREATE TEMP TABLE _l')) { paramsL = params; return { rowCount: Number(params[6]), rows: [] }; }
      return { rowCount: 0, rows: [] };
    },
    release() { /* el doble no tiene conexión */ },
  };
  return {
    client,
    abrioTransaccion: () => sqls.some((x) => x.startsWith('BEGIN')),
    /** El folio del molde con que se copió el encabezado y el renglón (`c6`, sexto parámetro). */
    clonado: () => ({ encabezado: paramsH[5], renglon: paramsL[5] }),
  };
}

function adaptador(d: ReturnType<typeof dobleTraspaso>): KeplerRequisitionSinkAdapter {
  const a = new KeplerRequisitionSinkAdapter();
  (a as unknown as { poolDe: () => unknown }).poolDe = () => ({ connect: async () => d.client });
  // `confirmar` hace el INSERT y el COMMIT: se sustituye para que nada se escriba.
  (a as unknown as { confirmar: () => Promise<void> }).confirmar = async () => undefined;
  return a;
}

const traspaso: KeplerRequisitionEntrada = {
  requisition_id: 'r1', folio_suite: 'RQ-2026-04649', tipo: 'traspaso', sucursal: '08', destino_sucursal: '07',
  fecha: '2026-12-12', total: 720.99, tope_dia: null,
  lineas: [{ sku: '32008', nombre: '32008', cajas: 1, piezas_por_caja: 14, costo_caja: 720.99, importe: 720.99 }],
};

describe('[PQ.134] entregar(): el traspaso clona el molde vivo', () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env['KEPLER_PUSH_URL_08'] = 'postgres://doble/md_08';
    process.env['KEPLER_PED_TEMPLATE_FOLIO_08'] = '0001597';
  });
  afterEach(() => { process.env = { ...env }; });

  it('⭐ RQ-2026-04649 con el molde cancelado: ya no rebota — encabezado y renglón salen de 0002093', async () => {
    const d = dobleTraspaso({ configurado: { c43: 'C', renglones: 0 }, sustituto: '0002093' });
    const r = await adaptador(d).entregar(traspaso);
    expect(r.motivo).toBeUndefined();
    expect(r.estado).toBe('entregada');
    expect(d.clonado()).toEqual({ encabezado: '0002093', renglon: '0002093' });
    // El folio NUEVO sale del contador de la serie, no del molde.
    expect(r.kepler).toEqual({ sucursal: '08', folio: '0000100', renglones: 1 });
  });

  it('⛔ molde muerto sin sustituto → rechazada SIN abrir transacción', async () => {
    const d = dobleTraspaso({ configurado: { c43: 'C', renglones: 0 } });
    const r = await adaptador(d).entregar(traspaso);
    expect(r.estado).toBe('rechazada');
    expect(r.motivo).toContain('está cancelada');
    expect(d.abrioTransaccion()).toBe(false);
  });

  it('CONTROL: con el molde del secreto vivo, clona ése', async () => {
    process.env['KEPLER_PED_TEMPLATE_FOLIO_08'] = '0001575';
    const d = dobleTraspaso({ configurado: { c43: 'N', renglones: 15 }, sustituto: '0002093' });
    const r = await adaptador(d).entregar(traspaso);
    expect(r.estado).toBe('entregada');
    expect(d.clonado()).toEqual({ encabezado: '0001575', renglon: '0001575' });
  });
});
