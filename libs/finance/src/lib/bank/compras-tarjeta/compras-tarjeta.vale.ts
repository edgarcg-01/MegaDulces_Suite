import type { Knex } from 'knex';
import { warehouseName } from '@megadulces/contracts';

import type { FacturaRecibida } from './compras-tarjeta.armador';
import { nombraLaFactura, QUIEN_SOLO_PAGO, TOLERANCIA_FACTURA } from './compras-tarjeta.facturas';
import { TABLA_ESCRITURAS } from './compras-tarjeta.usos';

/**
 * `[CB.115]` — **El candado del lado del vale: ¿la compra que pide este vale ya la registró la tarjeta?**
 *
 * Plan: `FASE_CB_ANEXO_COMPRAS_CON_TARJETA.md` §6b, autorizado por Edgar el 2026-12-31. Es la otra mitad de `gastoPrevioDe`:
 * allá la tarjeta no escribe si el vale llegó primero; aquí el vale no se escribe si la tarjeta llegó primero.
 *
 * ⛔ *Cifra (prod, sólo lectura, 2026-12-31): de las 221 compras con dos gastos, en 91 el vale se capturó DESPUÉS de que la
 * tarjeta ya había escrito el suyo. La regla reconoce las 91, y 70 de ellas no traían el UUID: sólo el folio del ticket (el
 * de la factura o la cola de su UUID). Por eso no basta comparar UUID.*
 */

type Db = Knex | Knex.Transaction;

const t = (v: unknown): string => String(v ?? '').trim();
const uuidDe = (v: unknown): string => t(v).toLowerCase();
const cent = (n: unknown): number => Math.round(Number(n) * 100);

/** Lo que el vale dice del documento que ampara. */
export interface ValeAComparar {
  acreedor: string;
  total: number;
  /** El UUID de la factura, si la eligieron del SAT. */
  uuid: string | null;
  /** El folio que se tecleó del ticket. */
  folio: string | null;
  /** `YYYY-MM-DD` del comprobante. */
  fecha: string;
}

/** Una compra con tarjeta que la Suite ya escribió (o está escribiendo) en Kepler, con su factura. */
export interface CompraYaEscrita {
  sucursal: string;
  acreedor: string;
  importe: number;
  /** `YYYY-MM-DD`. */
  fecha: string;
  solicitud: string | null;
  gasto: string | null;
  factura: Pick<FacturaRecibida, 'uuid' | 'serie' | 'folio' | 'total' | 'fecha'>;
}

/**
 * Las compras con tarjeta que ya registraron lo que este vale pide. Vacío = el vale es de otra cosa. Puro.
 *
 * - **Con UUID, sólo el UUID decide.** Es la salida de quien de verdad pide otra compra: elige su factura del SAT y pasa.
 * - Sin UUID, el mismo acreedor y un folio que nombra la factura (`nombraLaFactura`, la misma regla de la tarjeta).
 * - Una factura con varios cruces de caseta deja pasar el vale mientras quepa en su total.
 */
export function comprasDelVale(v: ValeAComparar, escritas: readonly CompraYaEscrita[]): CompraYaEscrita[] {
  const u = uuidDe(v.uuid);
  const acreedor = t(v.acreedor).toUpperCase();
  const doc = {
    sucursal: '', tipo: 15 as const, folio: '', solicitud: '', acreedor, total: Number(v.total), fecha: t(v.fecha).slice(0, 10),
    referencia: t(v.folio), comentario: '', marca: '',
  };
  const porFactura = new Map<string, CompraYaEscrita[]>();
  for (const e of escritas) {
    const llave = uuidDe(e.factura.uuid);
    const suya = u ? llave === u : !!doc.referencia && t(e.acreedor).toUpperCase() === acreedor && nombraLaFactura(doc, e.factura, e.importe);
    if (suya) porFactura.set(llave, [...(porFactura.get(llave) ?? []), e]);
  }
  for (const xs of porFactura.values()) {
    const tomado = xs.reduce((s, x) => s + cent(x.importe), 0);
    if (tomado + cent(v.total) > cent(xs[0].factura.total) + TOLERANCIA_FACTURA.centavos) return xs;
  }
  return [];
}

const dinero = (n: number): string => `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ddmmaaaa = (f: string): string => f.slice(0, 10).split('-').reverse().join('/');

/** Para quien pide o firma: qué documento es, dónde está, y qué hacer si de verdad es otra compra. */
export function textoDeLaCompraConTarjeta(x: CompraYaEscrita): string {
  const folio = `${t(x.factura.serie)}${t(x.factura.folio)}`.replace(/\s+/g, '') || `…${uuidDe(x.factura.uuid).slice(-8)}`;
  const de = warehouseName(x.sucursal);
  const doc = x.gasto ? `el gasto ${x.gasto} de ${de}` : x.solicitud ? `la solicitud ${x.solicitud} de ${de}` : `un gasto de ${de} que se está escribiendo`;
  return `Esta compra ya se registró en Kepler al pagarse con la tarjeta: ${doc}, ${dinero(x.importe)} del ${ddmmaaaa(x.fecha)}, factura ${folio}. No se pide otra vez; si es otra compra, elige su factura del SAT`;
}

/**
 * Las compras con tarjeta que ya registraron lo de este vale, leídas **en vivo** de la bitácora. ⛔ No cuentan las que sólo
 * registraron el pago de un gasto que ya existía (`[CB.116]`: ese gasto ES el de un vale), ni las que se cancelaron en
 * Kepler: si Finanzas cancela el gasto de la tarjeta, el vale vuelve a poder pedirse.
 */
export async function leerComprasDelVale(db: Db, tenantId: string, v: ValeAComparar): Promise<CompraYaEscrita[]> {
  const hay = (await db.raw(`SELECT to_regclass(?) AS bit, to_regclass('fiscal.cfdis') AS cfdis, to_regclass('kepler_ods.kdm1') AS kdm1`, [TABLA_ESCRITURAS])).rows[0];
  // Sin bitácora no hay compras escritas por la tarjeta: no hay con qué chocar.
  if (!hay?.bit || !hay?.cfdis) return [];
  const u = uuidDe(v.uuid);
  const escritas = (await db.raw(`
    SELECT btrim(w.kepler_branch) AS sucursal, btrim(w.creditor) AS acreedor, w.amount::float8 AS importe, to_char(w.purchase_date, 'YYYY-MM-DD') AS fecha,
           nullif(btrim(w.kepler_solicitud), '') AS solicitud, nullif(btrim(w.kepler_gasto), '') AS gasto, lower(w.invoice_uuid::text) AS uuid
      FROM finance.bank_card_purchase_kepler_writes w
     WHERE w.tenant_id = ? AND w.invoice_uuid IS NOT NULL AND w.status <> 'cedido' AND w.confirmed_by_name <> ?
       AND (w.kepler_solicitud IS NOT NULL OR w.status IN ('escribiendo', 'en_duda'))
       AND ${u ? 'lower(w.invoice_uuid::text) = ?' : 'upper(btrim(w.creditor)) = ?'}`,
  [tenantId, QUIEN_SOLO_PAGO, u || t(v.acreedor).toUpperCase()])).rows as
    { sucursal: string; acreedor: string; importe: number; fecha: string; solicitud: string | null; gasto: string | null; uuid: string }[];
  if (!escritas.length) return [];
  // ⚠️ Las facturas aparte y por lista. Con un JOIN de `c.uuid IN (upper(w.…), lower(w.…))` el planeador no usaba el índice.
  // *Medido en prod el 2026-12-31: 51 segundos por vale, y esto corre al capturarlo.*
  const uuids = [...new Set(escritas.flatMap((e) => [e.uuid, e.uuid.toUpperCase()]))];
  const facturas = new Map(((await db.raw(`
    SELECT c.uuid::text AS uuid, c.total::float8 AS total, to_char(c.fecha, 'YYYY-MM-DD') AS fecha, btrim(coalesce(c.serie, '')) AS serie, btrim(coalesce(c.folio, '')) AS folio
      FROM fiscal.cfdis c
     WHERE c.tenant_id = ? AND c.uuid = ANY(?::text[]) AND c.rol = 'recibidas'`, [tenantId, uuids])).rows as CompraYaEscrita['factura'][])
    .map((f) => [uuidDe(f.uuid), { ...f, total: Number(f.total) }] as const));
  const suyas = comprasDelVale(v, escritas.flatMap(({ uuid, ...e }): CompraYaEscrita[] => {
    const factura = facturas.get(uuid);
    return factura ? [{ ...e, importe: Number(e.importe), factura }] : [];
  }));
  if (!suyas.length || !hay.kdm1) return suyas;
  // ¿Siguen vivas en Kepler? El gasto manda; si no ha nacido, su solicitud. Sin las canceladas se vuelve a decidir.
  const llave = (x: CompraYaEscrita): string => (x.gasto ? `${x.sucursal}|10|${x.gasto}` : `${x.sucursal}|15|${x.solicitud ?? ''}`);
  const canceladas = new Set(((await db.raw(`
    SELECT k.sucursal || '|' || k.c4::int || '|' || btrim(k.c6) AS llave
      FROM kepler_ods.kdm1 k
     WHERE k.c2 = 'X' AND k.c3 = 'A' AND k.c4 IN (10, 15) AND btrim(k.c43) = 'C'
       AND k.sucursal = ANY(?::text[]) AND btrim(k.c6) = ANY(?::text[])`,
  [suyas.map((x) => x.sucursal), suyas.map((x) => x.gasto ?? x.solicitud ?? '')])).rows as { llave: string }[]).map((r) => r.llave));
  return canceladas.size ? comprasDelVale(v, suyas.filter((x) => !canceladas.has(llave(x)))) : suyas;
}

/** Lo que se le contesta al vale, o `null` si puede seguir. Una sola puerta para quien lo captura y para quien lo escribe. */
export async function frenoDelValePorTarjeta(db: Db, tenantId: string, v: ValeAComparar): Promise<string | null> {
  const [x] = await leerComprasDelVale(db, tenantId, v);
  return x ? textoDeLaCompraConTarjeta(x) : null;
}
