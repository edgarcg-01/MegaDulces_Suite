import type { Knex } from 'knex';

import { sqlDiaDelCfdi } from '../../shared/dia-del-cfdi.sql';
import { leerFrenosDelRegistro } from '../../shared/norma-fiscal-del-registro.sql';
import { marcaDeLaCompra, repartirImporte, type FacturaRecibida, type ParteReparto } from './compras-tarjeta.armador';
import {
  CLAVE_SAT_PEAJE, crucesDelXml, nombraLaFactura, QUIEN_SOLO_PAGO, type DocumentoDeKepler, type UsoDeFactura,
} from './compras-tarjeta.facturas';

/**
 * `[CB.114]` — **Lo que ya usa cada factura, y las facturas de peaje.** Sólo lectura, dentro del tenant de quien llama.
 * La regla es de `compras-tarjeta.facturas.ts`; aquí sólo se juntan las fuentes.
 */

type Db = Knex | Knex.Transaction;

/** La bitácora de `[CB.112]`: lo que la Suite confirmó y escribió de cada compra. */
export const TABLA_ESCRITURAS = 'finance.bank_card_purchase_kepler_writes';

const t = (v: unknown): string => String(v ?? '').trim();
const uuidDe = (v: unknown): string => t(v).toLowerCase();
const llave = (suc: unknown, solicitud: unknown): string => `${t(suc)}|${t(solicitud)}`;

type FacturaMinima = Pick<FacturaRecibida, 'uuid' | 'serie' | 'folio' | 'total' | 'fecha'>;

export interface UsosDeFacturas {
  /** Por UUID en minúsculas. */
  usos: Map<string, UsoDeFactura[]>;
  /** Los gastos X-A-10 vivos, sin pago y que no son de una compra con tarjeta de la Suite. Sólo con `acreedores`. */
  sinPagar: DocumentoDeKepler[];
}

/**
 * Los gastos vivos que ya usan estas facturas, de sus tres fuentes:
 *  1. la bitácora de compras con tarjeta (en vivo): otra compra que ya se escribió con esa factura;
 *  2. los vales de la Suite (en vivo) con ese UUID, o `[CB.115]` que la nombran con el folio del ticket: `finance.expense_proofs`,
 *     que no estén rechazados ni borrados, salvo que su solicitud esté cancelada en Kepler;
 *  3. los gastos y solicitudes de Kepler que la nombran en su referencia: lo que se capturó directo allá.
 * Un mismo gasto que aparece en dos fuentes cuenta UNA vez (la llave es sucursal + solicitud).
 *
 * `acreedores`: de quién se leen los documentos de Kepler. `null` = de cualquiera, buscando el folio o la cola del UUID
 * en la referencia (una factura a la vez, al confirmar o al escribir: el acreedor lo decide `gastoPrevioDe`).
 *
 * ⚠️ Lo que queda abierto y se declara: un gasto tecleado directo en Kepler en los minutos que tarda el ODS. Los vales y
 * la bitácora se leen en vivo.
 */
export async function leerUsosDeFacturas(
  db: Db, tenantId: string, facturas: readonly FacturaMinima[], acreedores: readonly string[] | null,
): Promise<UsosDeFacturas> {
  const vacio: UsosDeFacturas = { usos: new Map(), sinPagar: [] };
  if (!facturas.length) return vacio;
  const uuids = [...new Set(facturas.map((f) => uuidDe(f.uuid)))];
  const hay = (await db.raw(`SELECT to_regclass('kepler_ods.kdm1') AS kdm1, to_regclass('analytics.kepler_kdm5_vigente') AS kdm5, to_regclass(?) AS bit`, [TABLA_ESCRITURAS])).rows[0];
  if (!hay?.kdm1 || !hay?.kdm5) throw new Error('Sin el ODS de Kepler en esta base: no se puede saber si la factura ya tiene su gasto');

  // 1. La bitácora. ⛔ Sólo lo que ya tocó Kepler o puede haberlo tocado: una «confirmada» que nadie ha escrito no ocupa la
  //    factura (dos confirmadas se frenarían una a la otra), y al llegarle su turno verá la que se escribió primero.
  //    Tampoco la que sólo registra el pago de un gasto que ya existía ([CB.116]): ese gasto ya cuenta por su vale.
  const escritas = !hay.bit ? [] : (await db.raw(`
    SELECT statement_line_id::text AS compra, lower(invoice_uuid::text) AS uuid, kepler_branch AS sucursal, creditor AS acreedor, amount::float8 AS importe,
           btrim(kepler_solicitud) AS solicitud, btrim(kepler_gasto) AS gasto
      FROM finance.bank_card_purchase_kepler_writes
     WHERE tenant_id = ? AND lower(invoice_uuid::text) = ANY(?::text[]) AND status <> 'cedido' AND confirmed_by_name <> ?
       AND (kepler_solicitud IS NOT NULL OR status IN ('escribiendo', 'en_duda'))`, [tenantId, uuids, QUIEN_SOLO_PAGO])).rows as
    { compra: string; uuid: string; sucursal: string; acreedor: string; importe: number; solicitud: string | null; gasto: string | null }[];
  // 2. Los vales con ese UUID (usa el índice parcial `(tenant_id, lower(cfdi_uuid)) WHERE status <> 'rechazada'`).
  const vales = (await db.raw(`
    SELECT id::text AS id, lower(cfdi_uuid) AS uuid, btrim(sucursal) AS sucursal, btrim(folio_solicitud) AS solicitud,
           btrim(kepler_expense_folio) AS gasto, btrim(creditor_code) AS acreedor, coalesce(importe, 0)::float8 AS importe
      FROM finance.expense_proofs
     WHERE tenant_id = ? AND cfdi_uuid IS NOT NULL AND status <> 'rechazada' AND deleted_at IS NULL AND lower(cfdi_uuid) = ANY(?::text[])`,
  [tenantId, uuids])).rows as { id: string; uuid: string; sucursal: string | null; solicitud: string | null; gasto: string | null; acreedor: string | null; importe: number }[];

  const fechas = facturas.map((f) => t(f.fecha).slice(0, 10)).sort();
  // 2b. [CB.115] Los vales SIN UUID: dicen el folio del ticket. ⛔ *Cifra: 11 de los 221 dobles eran un vale vivo así, que
  //     todavía no tenía su solicitud en Kepler: nadie lo veía.* Si nombran la factura lo decide `nombraLaFactura`, abajo.
  const valesPorFolio = (await db.raw(`
    SELECT id::text AS id, btrim(sucursal) AS sucursal, btrim(folio_solicitud) AS solicitud, btrim(kepler_expense_folio) AS gasto, btrim(creditor_code) AS acreedor,
           coalesce(importe, 0)::float8 AS importe, btrim(document_folio) AS folio, to_char(coalesce(document_date, requested_on), 'YYYY-MM-DD') AS fecha
      FROM finance.expense_proofs
     WHERE tenant_id = ? AND cfdi_uuid IS NULL AND status <> 'rechazada' AND deleted_at IS NULL AND btrim(coalesce(document_folio, '')) <> ''
       AND btrim(coalesce(creditor_code, '')) <> '' AND coalesce(document_date, requested_on) BETWEEN ?::date - 30 AND ?::date + 120
       ${acreedores ? 'AND btrim(creditor_code) = ANY(?::text[])' : ''}`,
  [tenantId, fechas[0], fechas[fechas.length - 1], ...(acreedores ? [[...acreedores]] : [])] as Knex.RawBinding[])).rows as
    { id: string; sucursal: string | null; solicitud: string | null; gasto: string | null; acreedor: string; importe: number; folio: string; fecha: string }[];

  // 3. Los documentos de Kepler del periodo.
  const pistas = acreedores ? null : [...new Set(facturas.flatMap((f) => {
    const cola = uuidDe(f.uuid).replace(/[^0-9a-f]/g, '').slice(-4);
    const folio = t(f.folio).toUpperCase().replace(/[^A-Z0-9]/g, '');
    return [cola, ...(folio.length >= 3 ? [folio] : [])];
  }))];
  const documentos = ((await db.raw(`
    SELECT k.sucursal, k.c4::int AS tipo, btrim(k.c6) AS folio,
           CASE WHEN k.c4 = 15 THEN btrim(k.c6)
                WHEN btrim(coalesce(k.c36, '')) = 'A' AND k.c37 = 15 AND btrim(coalesce(k.c39, '')) <> '' THEN btrim(k.c39)
                ELSE 'X-A-10 ' || btrim(k.c6) END AS solicitud,
           btrim(k.c10) AS acreedor, k.c16::float8 AS total, to_char(k.c9, 'YYYY-MM-DD') AS fecha,
           btrim(coalesce(k.c11, '')) AS referencia, btrim(coalesce(k.c24, '')) AS comentario, btrim(coalesce(k.c26, '')) AS marca
      FROM kepler_ods.kdm1 k
     WHERE k.c2 = 'X' AND k.c3 = 'A' AND k.c4 IN (10, 15) AND k.c5 = 1 AND btrim(k.c1) = k.sucursal
       AND coalesce(btrim(k.c43), '') <> 'C' AND k.c16 > 0 AND (k.c9)::date BETWEEN ?::date - 30 AND ?::date + 120
       AND ${acreedores ? 'btrim(k.c10) = ANY(?::text[])' : `regexp_replace(upper(concat_ws(' ', k.c11, k.c24)), '[^A-Z0-9 ]', '', 'g') ~ ?`}`,
  [fechas[0], fechas[fechas.length - 1], acreedores ? [...acreedores] : (pistas as string[]).map((p) => p.toUpperCase()).join('|')] as Knex.RawBinding[])).rows as DocumentoDeKepler[])
    .map((d) => ({ ...d, sucursal: t(d.sucursal), tipo: Number(d.tipo) === 10 ? 10 as const : 15 as const, total: Number(d.total) }));
  const docsDe = new Map<string, DocumentoDeKepler[]>();
  for (const d of documentos) docsDe.set(llave(d.sucursal, d.solicitud), [...(docsDe.get(llave(d.sucursal, d.solicitud)) ?? []), d]);

  // Los vales cuya solicitud se canceló en Kepler ya no usan la factura.
  const conSolicitud = [...vales, ...valesPorFolio].filter((v) => v.sucursal && v.solicitud);
  const canceladas = new Set(!conSolicitud.length ? [] : ((await db.raw(`
    SELECT k.sucursal, btrim(k.c6) AS folio
      FROM kepler_ods.kdm1 k JOIN unnest(?::text[], ?::text[]) AS v(suc, folio) ON v.suc = k.sucursal AND v.folio = btrim(k.c6)
     WHERE k.c2 = 'X' AND k.c3 = 'A' AND btrim(k.c4::text) = '15' AND btrim(k.c43) = 'C'`,
  [conSolicitud.map((v) => v.sucursal as string), conSolicitud.map((v) => v.solicitud as string)])).rows as { sucursal: string; folio: string }[]).map((x) => llave(x.sucursal, x.folio)));

  // Lo que ya está pagado (`kdm5`: el pago X-D-26 aplicado al gasto), sólo de los gastos que importan. ⚠️ Con una llave en
  // `= ANY` y no con un JOIN a `unnest`: `kdm5` no tiene índice por gasto y el planeador hacía un ciclo anidado de 41 millones
  // de comparaciones. *Medido: de 7.4 s a 0.1 s.*
  const deLaBitacora = !hay.bit ? [] : (await db.raw(
    `SELECT kepler_branch AS suc, btrim(kepler_gasto) AS gasto, kepler_pagos AS pagos FROM finance.bank_card_purchase_kepler_writes WHERE tenant_id = ? AND kepler_gasto IS NOT NULL`, [tenantId])).rows as
    { suc: string; gasto: string; pagos: string[] | null }[];
  const gastosDeTarjeta = new Set(deLaBitacora.map((x) => llave(x.suc, x.gasto)));
  const pagosDeLaSuite = new Set(deLaBitacora.flatMap((x) => (Array.isArray(x.pagos) ? x.pagos : []).map((p) => llave(x.suc, p))));
  const gastos = new Map<string, { suc: string; gasto: string }>();
  const pedir = (suc: string | null, gasto: string | null): void => { if (suc && gasto) gastos.set(llave(suc, gasto), { suc, gasto }); };
  for (const d of documentos) if (d.tipo === 10) pedir(d.sucursal, d.folio);
  for (const v of [...vales, ...valesPorFolio]) pedir(v.sucursal, v.gasto);
  for (const e of escritas) pedir(e.sucursal, e.gasto);
  const xs = [...gastos.values()];
  const pagoDe = new Map(!xs.length ? [] : ((await db.raw(`
    SELECT k.sucursal AS suc, btrim(k.c11) AS gasto, min(btrim(k.c6)) AS pago, json_agg(json_build_object('pago', btrim(k.c6), 'importe', k.c12::float8)) AS abonos
      FROM analytics.kepler_kdm5_vigente k
     WHERE k.c2 = 'X' AND k.c3 = 'D' AND btrim(k.c4::text) = '26' AND btrim(k.c8) = 'A' AND btrim(k.c9::text) = '10'
       AND (k.sucursal || '|' || btrim(k.c11)) = ANY(?::text[])
     GROUP BY 1, 2`, [xs.map((x) => llave(x.suc, x.gasto))])).rows as { suc: string; gasto: string; pago: string; abonos: { pago: string; importe: number }[] }[]).map((p) => [llave(p.suc, p.gasto), p] as const));
  // [CB.116] Un abono que no cubre el gasto no lo paga: se dice cuánto lleva y el gasto sigue debiéndose.
  const pagoDelGasto = (suc: string | null, gasto: string | null, importe: number): Pick<UsoDeFactura, 'pago' | 'abonos'> => {
    const p = pagoDe.get(llave(suc, gasto));
    if (!p) return { pago: null };
    const abonos = p.abonos.map((x) => ({ importe: Number(x.importe), suite: pagosDeLaSuite.has(llave(suc, x.pago)) }));
    return { pago: abonos.reduce((s, x) => s + x.importe, 0) >= importe - 0.011 ? p.pago : null, abonos };
  };

  const usos = new Map<string, UsoDeFactura[]>();
  for (const f of facturas) {
    const u = uuidDe(f.uuid);
    const suyos = new Map<string, UsoDeFactura>();
    const poner = (k: string, x: UsoDeFactura): void => {
      const e = suyos.get(k);
      // El mismo gasto visto dos veces: se queda el dato más completo, y el UUID exacto manda sobre la referencia.
      suyos.set(k, e ? { ...x, ...e, gasto: e.gasto ?? x.gasto, pago: e.pago ?? x.pago, abonos: e.abonos ?? x.abonos, acreedor: e.acreedor ?? x.acreedor, marca: e.marca ?? x.marca } : x);
    };
    for (const e of escritas) {
      if (e.uuid !== u) continue;
      poner(e.solicitud ? llave(e.sucursal, e.solicitud) : `compra ${e.compra}`, {
        via: 'suite', sucursal: e.sucursal, gasto: e.gasto || null, solicitud: e.solicitud || null, importe: Number(e.importe), acreedor: e.acreedor,
        marca: marcaDeLaCompra(e.compra), ...pagoDelGasto(e.sucursal, e.gasto, Number(e.importe)), de_tarjeta: true,
      });
    }
    const porFolio = valesPorFolio.filter((v) => nombraLaFactura({
      sucursal: t(v.sucursal), tipo: 15, folio: '', solicitud: '', acreedor: v.acreedor, total: v.importe, fecha: v.fecha, referencia: v.folio, comentario: '', marca: '',
    }, f, f.total));
    for (const v of [...vales.filter((x) => x.uuid === u).map((x) => ({ ...x, via: 'suite' as const })), ...porFolio.map((x) => ({ ...x, via: 'referencia' as const }))]) {
      if (canceladas.has(llave(v.sucursal, v.solicitud))) continue;
      const gasto = v.gasto || docsDe.get(llave(v.sucursal, v.solicitud))?.find((d) => d.tipo === 10)?.folio || null;
      poner(v.solicitud ? llave(v.sucursal, v.solicitud) : `vale ${v.id}`, {
        via: v.via, sucursal: v.sucursal || null, gasto, solicitud: v.solicitud || null, importe: Number(v.importe), acreedor: v.acreedor || null,
        marca: null, ...pagoDelGasto(v.sucursal, gasto, Number(v.importe)),
      });
    }
    for (const d of documentos) {
      if (!nombraLaFactura(d, f, f.total)) continue;
      const g = (docsDe.get(llave(d.sucursal, d.solicitud)) ?? [d]).find((x) => x.tipo === 10) ?? null;
      poner(llave(d.sucursal, d.solicitud), {
        via: 'referencia', sucursal: d.sucursal, gasto: g?.folio ?? null, solicitud: d.solicitud.startsWith('X-A-10') ? null : d.solicitud,
        importe: (g ?? d).total, acreedor: d.acreedor, marca: d.marca || null, ...(g ? pagoDelGasto(g.sucursal, g.folio, g.total) : { pago: null }),
      });
    }
    if (suyos.size) usos.set(u, [...suyos.values()]);
  }
  const sinPagar = !acreedores ? [] : documentos.filter((d) => d.tipo === 10 && !pagoDe.has(llave(d.sucursal, d.folio))
    && !gastosDeTarjeta.has(llave(d.sucursal, d.folio)));
  return { usos, sinPagar };
}

/**
 * `[CB.116]` El reparto que YA tiene un gasto X-A-10 de Kepler, llevado al importe de la compra: lo que la bitácora guarda
 * cuando la Suite sólo registra su pago. ⚠️ `kdm6.c11` viene SIN impuestos y la compra los lleva: se guarda la proporción.
 */
export async function leerRepartoDelGasto(db: Db, sucursal: string, gasto: string, importe: number): Promise<ParteReparto[]> {
  const partes = ((await db.raw(`
    SELECT btrim(d.c12) AS concepto, btrim(d.c8) AS cuenta, btrim(coalesce(d.c9, '')) AS texto, btrim(coalesce(d.c13, '')) AS proyecto,
           btrim(coalesce(d.c16, '')) AS departamento, d.c11::float8 AS importe
      FROM kepler_ods.kdm6 d
     WHERE d.sucursal = ? AND d.c2 = 'X' AND d.c3 = 'A' AND d.c4 = 10 AND btrim(d.c6) = ?
     ORDER BY d.c7`, [sucursal, gasto])).rows as ParteReparto[]).map((p) => ({ ...p, importe: Number(p.importe) }));
  const importes = repartirImporte(partes.map((p) => p.importe), importe);
  return importes ? partes.map((p, i) => ({ ...p, importe: importes[i] })) : [];
}

/** La factura con la que la Suite ya escribió cada compra (`compra → uuid`): ese par no se vuelve a discutir. */
export async function facturasYaEscritas(db: Db, tenantId: string, compras: readonly string[]): Promise<Map<string, string>> {
  if (!compras.length || !(await db.raw('SELECT to_regclass(?) AS r', [TABLA_ESCRITURAS])).rows[0]?.r) return new Map();
  return new Map(((await db.raw(`
    SELECT statement_line_id::text AS compra, lower(invoice_uuid::text) AS uuid FROM finance.bank_card_purchase_kepler_writes
     WHERE tenant_id = ? AND statement_line_id = ANY(?::uuid[]) AND invoice_uuid IS NOT NULL AND kepler_solicitud IS NOT NULL AND status <> 'cedido'`,
  [tenantId, [...compras]])).rows as { compra: string; uuid: string }[]).map((x) => [x.compra, x.uuid]));
}

/**
 * Las facturas de peaje recibidas en el rango, con sus cruces. ⛔ Quién es la concesionaria no se escribe (ley 5): se
 * descubre mirando las 3 facturas más recientes de cada emisor del periodo y quedándose con los que cobran la clave SAT de
 * peaje. *Medido el 2026-12-31: de 298 emisores queda 1, en 84 ms; leer sus 57 facturas, 33 ms.*
 *
 * Son CANDIDATAS (`[PGP.230]`): si una sirve para el gasto lo decide la norma al escribir. La única que sale desde aquí es la
 * que la norma da por CANCELADA: con ella, la factura que la sustituye trae el mismo cruce y la compra quedaría «varias».
 */
export async function leerFacturasDePeaje(db: Db, tenantId: string, desde: string, hasta: string): Promise<FacturaRecibida[]> {
  const filas = (await db.raw(`
    WITH emisores AS (
      SELECT DISTINCT emisor_rfc FROM fiscal.cfdis
       WHERE tenant_id = ? AND rol = 'recibidas' AND tipo_comprobante = 'I' AND fecha >= ?::date AND fecha < ?::date + 1
    ), peaje AS (
      SELECT e.emisor_rfc FROM emisores e
       CROSS JOIN LATERAL (
         SELECT x.xml FROM fiscal.cfdis x
          WHERE x.tenant_id = ? AND x.emisor_rfc = e.emisor_rfc AND x.rol = 'recibidas' AND x.tipo_comprobante = 'I' AND x.fecha >= ?::date AND x.fecha < ?::date + 1
          ORDER BY x.fecha DESC LIMIT 3) u
       WHERE u.xml LIKE ? GROUP BY 1
    )
    SELECT c.uuid::text AS uuid, upper(btrim(c.emisor_rfc)) AS rfc, c.total::float AS total, ${sqlDiaDelCfdi('c')} AS fecha,
           btrim(coalesce(c.serie, '')) AS serie, btrim(coalesce(c.folio, '')) AS folio, c.forma_pago, c.xml
      FROM fiscal.cfdis c JOIN peaje p ON p.emisor_rfc = c.emisor_rfc
     WHERE c.tenant_id = ? AND c.rol = 'recibidas' AND c.tipo_comprobante = 'I' AND c.fecha >= ?::date AND c.fecha < ?::date + 1`,
  [tenantId, desde, hasta, tenantId, desde, hasta, `%ClaveProdServ="${CLAVE_SAT_PEAJE}"%`, tenantId, desde, hasta])).rows as (FacturaRecibida & { xml: string | null })[];
  const frenos = await leerFrenosDelRegistro(db, tenantId, filas.map((f) => f.uuid), 'gasto', hasta);
  return filas.filter((f) => frenos.get(uuidDe(f.uuid))?.regla !== 'cancelada')
    .map(({ xml, ...f }) => ({ ...f, total: Number(f.total), cruces: crucesDelXml(xml) })).filter((f) => f.cruces.length);
}

