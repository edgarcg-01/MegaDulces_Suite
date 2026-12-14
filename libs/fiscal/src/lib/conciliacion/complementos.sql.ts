import type { Knex } from 'knex';
import { SQL_CFDIS_CANDIDATOS, sqlDiaDelCfdi, sqlIvaDelCfdi } from '@megadulces/contracts/finance/cfdi-lectura';
import { VENTANA_CFDI_DIAS, type CfdiRecibido } from '@megadulces/contracts/finance/cfdi-factura';
import { cfdiCancelado } from '@megadulces/contracts/finance/norma-fiscal-cfdi';
import {
  TIPOS_PAGO_CON_COMPLEMENTO, complementoDeLaFactura, complementosDeLaLectura, ligasDeLasFacturasPpd,
  type ComplementosDePago, type DocumentoKepler, type FacturaConComplemento, type LecturaDeComplementos,
} from '@megadulces/contracts/finance/complemento-de-pago';

/**
 * `[CPAG.2]` **La lectura del complemento de pago de cada factura PPD recibida.** La regla vive en el contrato
 * (`complemento-de-pago.contract.ts`); aquí sólo se juntan sus fuentes, sin tablas nuevas ni importers (ley 1):
 *
 * 1. Las PPD recibidas tipo I vigentes del rango (`fiscal.cfdis`), con sus REP de la descarga del SAT
 *    (`fiscal.cfdi_payment_links` → el REP vigente en `fiscal.cfdis`).
 * 2. Sus REP de la copia de ContPAQi (`analytics.v_rep_de_factura`, `[PGP.110]`), si la copia está en esta base.
 * 3. El RFC → acreedor de Kepler (`analytics.v_supplier_rfc`), los documentos por pagar de esos acreedores
 *    (`kepler_ods.kdxe`) y los CFDI candidatos de esos RFC (la MISMA consulta de `[PGP.108]`): la liga uno a uno.
 * 4. Lo pagado a cada documento ligado (`kepler_ods.kdxf` con 25/26/60), sin los pagos cancelados (`[PGP.67]`).
 *
 * ⚠️ Deuda con nombre (ley 9): el predicado del pago cancelado de (4) es el de `SQL_CIERRE_KEPLER`
 * (`libs/finance`, `cierre-kepler.sql.ts`) y el de `analytics.v_supplier_payables`. Si cambia allá, cambia aquí.
 */

/**
 * PPD recibidas del rango con sus REP del SAT, CANDIDATAS: trae también las canceladas y los REP cancelados, con su
 * estatus, porque si un CFDI cancelado cuenta lo decide la norma (`cfdiCancelado`, anexo NF §3.3), no este SQL.
 * Parámetros: `[tenant, desde, hasta, rfc|null, rfc|null]`.
 */
export const SQL_PPD_RECIBIDAS = `
SELECT c.uuid::text AS uuid, upper(btrim(c.emisor_rfc)) AS emisor_rfc, c.emisor_nombre,
       nullif(coalesce(c.serie, '') || coalesce(c.folio, ''), '') AS serie_folio,
       ${sqlDiaDelCfdi('c')} AS fecha, c.total::float8 AS total,
       ${sqlIvaDelCfdi('c')} AS iva,
       coalesce(nullif(btrim(c.moneda), ''), 'MXN') AS moneda, c.estatus_sat,
       (SELECT coalesce(json_agg(json_build_object('uuid', l.rep_uuid, 'estatus_sat', r.estatus_sat)), '[]'::json)
          FROM fiscal.cfdi_payment_links l
          JOIN fiscal.cfdis r ON r.tenant_id = l.tenant_id AND r.uuid = l.rep_uuid
                             AND r.rol = 'recibidas' AND r.tipo_comprobante = 'P'
         WHERE l.tenant_id = c.tenant_id AND l.docto_uuid = c.uuid) AS reps_sat
  FROM fiscal.cfdis c
 WHERE c.tenant_id = ? AND c.rol = 'recibidas' AND c.tipo_comprobante = 'I' AND c.metodo_pago = 'PPD'
   AND c.fecha >= ?::date AND c.fecha < (?::date + 1)
   AND (?::text IS NULL OR c.emisor_rfc = ?::text)`;

/**
 * El REP más nuevo de la descarga del SAT: hasta dónde sabe esa fuente. Parámetros: `[tenant]`. Sin ninguno, no hay fila.
 * Es el día de la `fecha` más nueva y no `max()` del día: con `source = 'descarga_masiva'` el día es siempre el de
 * México, que crece con la fecha, y así el índice `(tenant_id, fecha)` lo encuentra al revés. Medido en prod el
 * 2026-12-13 con el mismo resultado: 190–222 ms → menos de 1 ms (`visual/variantes.js`).
 */
export const SQL_SAT_HASTA = `
SELECT ${sqlDiaDelCfdi('c')} AS hasta
  FROM fiscal.cfdis c
 WHERE c.tenant_id = ? AND c.rol = 'recibidas' AND c.tipo_comprobante = 'P' AND c.source = 'descarga_masiva'
   AND c.fecha IS NOT NULL
 ORDER BY c.fecha DESC
 LIMIT 1`;

/** REP vigentes de la copia de ContPAQi por factura. Parámetros: `[uuids en MAYÚSCULAS (text[])]`. */
export const SQL_REPS_CONTPAQI = `
SELECT v.factura_uuid AS uuid, count(DISTINCT v.rep_uuid)::int AS reps
  FROM analytics.v_rep_de_factura v
 WHERE v.cancelado_en IS NULL AND v.factura_uuid = ANY(?::text[])
 GROUP BY v.factura_uuid`;

/** Los acreedores de Kepler de esos RFC. Parámetros: `[rfcs (text[])]`. */
export const SQL_ACREEDORES_DE_RFC = `
SELECT DISTINCT sucursal, btrim(proveedor_code) AS acreedor, upper(btrim(rfc)) AS rfc
  FROM analytics.v_supplier_rfc
 WHERE upper(btrim(rfc)) = ANY(?::text[])`;

/**
 * Los documentos por pagar (`kdxe`, naturaleza A, importe > 0) de esos acreedores en la ventana: la misma forma que
 * `[PGP.178]`. Trae `c1` y `c2` tal cual (sin `btrim`): son el prefijo del índice de `kdxf` en el paso 4.
 * Parámetros: `[sucursales, acreedores (alineados), desde, hasta]`.
 */
export const SQL_DOCUMENTOS_DE_ACREEDORES = `
SELECT e.sucursal, e.c1, e.c2, btrim(e.c2) AS acreedor, e.c4::int AS t, e.c5::int AS s, btrim(e.c6) AS folio,
       to_char(e.c7, 'YYYY-MM-DD') AS fecha, e.c11::float8 AS importe
  FROM kepler_ods.kdxe e
  JOIN (SELECT DISTINCT * FROM unnest(?::text[], ?::text[]) AS p(sucursal, acreedor)) p
    ON p.sucursal = e.sucursal AND p.acreedor = btrim(e.c2)
 WHERE btrim(e.c1) = e.sucursal AND e.c3 = 'A' AND e.c11 > 0
   AND e.c7 >= ?::date AND e.c7 < (?::date + 1)`;

const TIPOS = TIPOS_PAGO_CON_COMPLEMENTO.join(', ');

/**
 * Lo pagado a cada documento ligado: aplicaciones de `kdxf` con 25/26/60, sin las de un pago CANCELADO (`[PGP.67]`).
 * La fecha del pago es la de la aplicación (`kdxf.c3`), la misma de la medición del 2026-12-13.
 * Sin `btrim(x.c1) = x.sucursal`: sobra, porque `x.c1 = d.c1` y los `d` salen de `SQL_DOCUMENTOS_DE_ACREEDORES`, que ya
 * lo exige. Con él, el planificador esperaba 189 aplicaciones en vez de ~38 mil y ordenaba todas; sin él recorre la llave
 * de `kdxf` ya ordenada. Medido en prod el 2026-12-13 con el mismo resultado: 264–267 ms → 64–66 ms.
 * Parámetros: `[llaves, sucursales, c1, c2, tipos (int[]), subtipos (int[]), folios]`, alineados.
 */
export const SQL_PAGOS_DE_DOCUMENTOS = `
SELECT d.llave, sum(x.c10)::float8 AS pagado,
       to_char(min(x.c3), 'YYYY-MM-DD') AS primer_pago, to_char(max(x.c3), 'YYYY-MM-DD') AS ultimo_pago
  FROM unnest(?::text[], ?::text[], ?::text[], ?::text[], ?::int[], ?::int[], ?::text[]) AS d(llave, sucursal, c1, c2, t, s, folio)
  JOIN kepler_ods.kdxf x
    ON x.sucursal = d.sucursal AND x.c1 = d.c1 AND x.c2 = d.c2
   AND x.c7 = d.t AND x.c8 = d.s AND btrim(x.c9) = d.folio AND x.c4 IN (${TIPOS})
 WHERE NOT EXISTS (
         SELECT 1 FROM kepler_ods.kdm1 m
          WHERE m.c3 = 'D' AND m.c4 IN (${TIPOS}) AND m.c43 = 'C' AND btrim(m.c1) = m.sucursal
            AND m.sucursal = x.sucursal AND m.c1 = x.c1 AND m.c10 = x.c2
            AND m.c4 = x.c4 AND m.c5 = x.c5 AND m.c6 = x.c6)
 GROUP BY d.llave`;

/** Un REP del SAT ligado a la factura, con su estatus (la norma decide si cuenta). */
interface RepLeido { uuid: string; estatus_sat: string | null }
interface PpdFila extends Omit<PpdLeida, 'reps_sat'> { estatus_sat: string | null; reps_sat: RepLeido[] | null }
interface PpdLeida {
  uuid: string; emisor_rfc: string; emisor_nombre: string | null; serie_folio: string | null;
  fecha: string; total: number; iva: number | null; moneda: string; reps_sat: number;
}
interface DocLeido { sucursal: string; c1: string; c2: string; acreedor: string; t: number; s: number; folio: string; fecha: string; importe: number }

function sumarDias(fecha: string, n: number): string {
  const d = new Date(`${fecha.slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const llaveDe = (d: DocLeido) => [d.sucursal, d.c1, d.c2, d.t, d.s, d.folio].join('|');

/** Paso 2: los REP de ContPAQi y hasta cuándo sabe la copia; sin la vista en esta base, null (NO MEDIDO). */
async function leerRepsContpaqi(trx: Knex | Knex.Transaction, uuids: readonly string[]): Promise<{ reps: Map<string, number>; hasta: string | null }> {
  const { rows: [hay] } = await trx.raw(`SELECT to_regclass('analytics.v_rep_de_factura') IS NOT NULL AS vista, to_regclass('contpaqi_ods.add_pagos_doc_rel') IS NOT NULL AS replica`);
  if (!hay.vista || !hay.replica) return { reps: new Map(), hasta: null };
  const { rows: [s] } = await trx.raw(`SELECT to_char(max(_synced_at) AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS hasta FROM contpaqi_ods.add_pagos_doc_rel`);
  const lista = [...new Set(uuids.map((u) => u.toUpperCase()))];
  const filas = lista.length ? (await trx.raw(SQL_REPS_CONTPAQI, [lista])).rows as { uuid: string; reps: number }[] : [];
  return { reps: new Map(filas.map((f) => [f.uuid.toUpperCase(), Number(f.reps)])), hasta: s?.hasta ?? null };
}

export interface FiltroComplementos {
  /** Rango del día del CFDI (`YYYY-MM-DD`). */
  desde: string;
  hasta: string;
  emisor_rfc?: string | null;
}

/**
 * `[CPAG.2]` **Las PPD recibidas del rango, cada una con el estado de su complemento hoy**, por proveedor. `hoy` es el
 * día de México. Sólo lectura; todo en la transacción del tenant que se le pasa. Lo usa el escaneo de Maat; la vista
 * pasa por lo guardado (`[CPAG.3]`, `ConciliacionService.complementos`) y arma lo mismo con `complementosDeLaLectura`.
 */
export async function leerComplementos(trx: Knex | Knex.Transaction, tenantId: string, f: FiltroComplementos, hoy: string): Promise<ComplementosDePago> {
  return complementosDeLaLectura(await leerLecturaDeComplementos(trx, tenantId, f, hoy), hoy, f.emisor_rfc ?? null);
}

/**
 * `[CPAG.3]` **Lo caro de la vista, para guardarlo**: las fuentes, la liga con Kepler y lo pagado de las PPD recibidas
 * del rango, con su estado de `hoy` (`complementoAlDia` lo pone al día otro día). Sólo lectura.
 */
export async function leerLecturaDeComplementos(trx: Knex | Knex.Transaction, tenantId: string, f: FiltroComplementos, hoy: string): Promise<LecturaDeComplementos> {
  const calculado_en = new Date().toISOString();
  const rfc = f.emisor_rfc ? f.emisor_rfc.trim().toUpperCase() : null;
  // La factura cancelada no espera complemento y el REP cancelado no cuenta: lo decide la norma (N0), no el SQL.
  const todas: PpdLeida[] = ((await trx.raw(SQL_PPD_RECIBIDAS, [tenantId, f.desde, f.hasta, rfc, rfc])).rows as PpdFila[])
    .filter((p) => !cfdiCancelado(p.estatus_sat))
    .map((p) => ({
      uuid: p.uuid, emisor_rfc: p.emisor_rfc, emisor_nombre: p.emisor_nombre, serie_folio: p.serie_folio, fecha: p.fecha,
      total: Number(p.total), iva: p.iva === null ? null : Number(p.iva), moneda: p.moneda,
      reps_sat: new Set((p.reps_sat ?? []).filter((r) => !cfdiCancelado(r.estatus_sat)).map((r) => String(r.uuid).toUpperCase())).size,
    }));
  // Ley 2: el dinero viaja con su moneda. Las de otra moneda se dicen y no se suman con pesos.
  const ppd = todas.filter((p) => p.moneda === 'MXN');
  const { rows: [sat] } = await trx.raw(SQL_SAT_HASTA, [tenantId]);
  const add = await leerRepsContpaqi(trx, ppd.map((p) => p.uuid));

  // Paso 3: la liga, sólo para las que no tienen complemento (el complemento manda: no hace falta saber si se pagó).
  // ⛔ Se liga con TODOS los CFDI tipo I del RFC (PUE incluidas) y todos sus documentos: así es uno a uno.
  const sinRep = ppd.filter((p) => p.reps_sat === 0 && !add.reps.get(p.uuid.toUpperCase()));
  const rfcs = [...new Set(sinRep.map((p) => p.emisor_rfc))];
  const acreedores = rfcs.length ? (await trx.raw(SQL_ACREEDORES_DE_RFC, [rfcs])).rows as { sucursal: string; acreedor: string; rfc: string }[] : [];
  const rfcsEnKepler = new Set(acreedores.map((a) => a.rfc));
  const rfcsDeAcreedor = new Map<string, string[]>();
  for (const a of acreedores) rfcsDeAcreedor.set(`${a.sucursal}|${a.acreedor}`, [...(rfcsDeAcreedor.get(`${a.sucursal}|${a.acreedor}`) ?? []), a.rfc]);

  const fechas = sinRep.map((p) => p.fecha).sort();
  let documentos: DocumentoKepler[] = [];
  const crudo = new Map<string, DocLeido>();
  let candidatos: CfdiRecibido[] = [];
  if (acreedores.length && fechas.length) {
    const desdeDocs = sumarDias(fechas[0], -VENTANA_CFDI_DIAS);
    const hastaDocs = sumarDias(fechas[fechas.length - 1], VENTANA_CFDI_DIAS);
    const leidos = (await trx.raw(SQL_DOCUMENTOS_DE_ACREEDORES, [acreedores.map((a) => a.sucursal), acreedores.map((a) => a.acreedor), desdeDocs, hastaDocs])).rows as DocLeido[];
    for (const d of leidos) crudo.set(llaveDe(d), { ...d, t: Number(d.t), s: Number(d.s), importe: Number(d.importe) });
    documentos = [...crudo.entries()].flatMap(([llave, d]) => (rfcsDeAcreedor.get(`${d.sucursal}|${d.acreedor}`) ?? []).map((r) => ({
      llave, sucursal: d.sucursal, acreedor: d.acreedor, documento: `X-A-${d.t}-${d.s} ${d.folio}`, rfc: r, importe: d.importe, fecha: d.fecha,
    })));
    // Los candidatos de cada documento están a ±45 días de él: ±90 de las facturas.
    candidatos = ((await trx.raw(SQL_CFDIS_CANDIDATOS, [tenantId, [...rfcsEnKepler], sumarDias(desdeDocs, -VENTANA_CFDI_DIAS), sumarDias(hastaDocs, VENTANA_CFDI_DIAS)])).rows as CfdiRecibido[])
      .map((c) => ({ ...c, total: Number(c.total) }));
  }
  const ligas = ligasDeLasFacturasPpd(sinRep, rfcsEnKepler, documentos, candidatos);

  // Paso 4: lo pagado a cada documento ligado.
  const ligados = [...new Set([...ligas.values()].flatMap((l) => (l.documento ? [l.documento.llave] : [])))].map((k) => [k, crudo.get(k) as DocLeido] as const);
  const pagos = ligados.length
    ? (await trx.raw(SQL_PAGOS_DE_DOCUMENTOS, [
      ligados.map(([k]) => k), ligados.map(([, d]) => d.sucursal), ligados.map(([, d]) => d.c1), ligados.map(([, d]) => d.c2),
      ligados.map(([, d]) => d.t), ligados.map(([, d]) => d.s), ligados.map(([, d]) => d.folio),
    ])).rows as { llave: string; pagado: number; primer_pago: string | null; ultimo_pago: string | null }[]
    : [];
  const pagoDe = new Map(pagos.map((p) => [p.llave, { ...p, pagado: Number(p.pagado) }]));

  const facturas: FacturaConComplemento[] = ppd.map((p) => {
    const reps_contpaqi = add.reps.get(p.uuid.toUpperCase()) ?? 0;
    // Con complemento no se buscó la liga: null (no se leyó), nunca un valor inventado.
    const l = ligas.get(p.uuid) ?? { liga: null, documento: null };
    const doc = l.documento;
    const pago = doc ? pagoDe.get(doc.llave) : undefined;
    const pagado = doc ? (pago?.pagado ?? 0) : null;
    const estado = complementoDeLaFactura({
      uuid: p.uuid, fecha: p.fecha, total: p.total, reps_sat: p.reps_sat, reps_contpaqi, liga: l.liga,
      pagado, primer_pago: pago?.primer_pago ?? null, ultimo_pago: pago?.ultimo_pago ?? null,
    }, hoy);
    return {
      ...estado, uuid: p.uuid, emisor_rfc: p.emisor_rfc, emisor_nombre: p.emisor_nombre, serie_folio: p.serie_folio, fecha: p.fecha,
      total: p.total, iva: p.iva, liga: l.liga, sucursal: doc?.sucursal ?? null, acreedor: doc?.acreedor ?? null, documento: doc?.documento ?? null,
      pagado, primer_pago: pago?.primer_pago ?? null, ultimo_pago: pago?.ultimo_pago ?? null,
    };
  });

  const otra_moneda_por_rfc: Record<string, number> = {};
  for (const p of todas) if (p.moneda !== 'MXN') otra_moneda_por_rfc[p.emisor_rfc] = (otra_moneda_por_rfc[p.emisor_rfc] ?? 0) + 1;
  return {
    desde: f.desde, hasta: f.hasta, calculado_en, facturas,
    fuentes: { sat_hasta: sat?.hasta ?? null, contpaqi_hasta: add.hasta },
    otra_moneda_por_rfc,
  };
}
