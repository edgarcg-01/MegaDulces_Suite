import type { Knex } from 'knex';
import { cantidadEnPalabras, MAX_CAJAS_POR_ENVIO, type CantidadPorContar, type ConteoDeCajas, type ProductoEnElVale, type ProductoParaCaja } from '@megadulces/contracts';
import { renglonesConCantidad, type RenglonDelVale } from './kepler-orden-entrada';
import { valeParaEscribir, type ValeDeLaOc } from './orden-entrada-kepler.pasada';

/**
 * `[PQ.112.13]` **El vale de la OC, leído del ODS** (DR39, Edgar 2026-12-29): con él se llena lo que se recibe y contra él se
 * cierra. Lo comparten la recepción y el cierre, para que la cantidad que se propone sea la misma contra la que se cuadra.
 *
 * ⛔ La cantidad del vale (`kdm2.c9`) se lee en la unidad base de la ficha; su etiqueta (`c11`) no dice en qué va. Medido
 * en la 01 el 2026-12-29: 433 renglones dicen `CJA` y 258 dicen `KG` sobre productos que se cuentan por paquete, todos con
 * cantidades en paquetes; de los 58 productos que ya se habían contado en la Suite, los 58 coinciden en unidad base.
 * ⛔ Vale para la 01. En la 08, 18 vales de 25 días se capturaron en cajas (50 en el vale, 500 en su orden de entrada; medido el
 * 2026-12-30): antes de recibir en otra sucursal se mide en qué unidad captura sus vales.
 */
export interface ValeLeido {
  /** Los de la OC, sin los cancelados. */
  vales: ValeDeLaOc[];
  /** Contra el que se recibe; `null` si no hay o si la Suite no elige entre varios. */
  vale: ValeDeLaOc | null;
  /** Por qué no elige entre varios; `null` si hay uno, o ninguno. */
  motivo: string | null;
  /** Los que traen cantidad. */
  renglones: RenglonDelVale[];
}

export async function leerValeDeLaOc(trx: Knex, sucursal: string, folio: string): Promise<ValeLeido> {
  const { rows } = await trx.raw(
    `SELECT c5::int AS serie, btrim(c6) AS folio, btrim(c43) AS estado FROM kepler_ods.kdm1
      WHERE sucursal = ? AND c1 = ? AND c2 = 'X' AND c3 = 'A' AND c4 = 37 AND c39 = ? AND c37 = 35 AND c38 = 1 AND btrim(c43) <> 'C'
      ORDER BY c6`, [sucursal, sucursal, folio]);
  const vales = (rows as ValeDeLaOc[]).map((x) => ({ serie: Number(x.serie), folio: x.folio, estado: x.estado }));
  const elegido = valeParaEscribir(vales);
  if (elegido.estado !== 'vale') return { vales, vale: null, motivo: elegido.estado === 'a_mano' ? elegido.motivo : null, renglones: [] };
  const { rows: lineas } = await trx.raw(
    `SELECT c7::int AS renglon, btrim(c8) AS sku, c9::float8 AS cantidad, btrim(c11) AS unidad, btrim(c29::text) AS almacen
       FROM kepler_ods.kdm2 WHERE sucursal = ? AND c1 = ? AND c2 = 'X' AND c3 = 'A' AND c4 = 37 AND c5 = ? AND c6 = ? ORDER BY c7`,
    [sucursal, sucursal, elegido.vale.serie, elegido.vale.folio]);
  // Un renglón en cero no trae nada que recibir: ni se compara ni se le enseña a nadie.
  const renglones = renglonesConCantidad((lineas as RenglonDelVale[]).map((r) => ({ ...r, renglon: Number(r.renglon), cantidad: Number(r.cantidad) })));
  return { vales, vale: elegido.vale, motivo: null, renglones };
}

export const mismoSku = (v: string | null | undefined): string => String(v ?? '').trim().toUpperCase();
const enMilesimas = (n: number): number => Math.round(n * 1000) / 1000;

/** Se pesa si su unidad BASE es el kilo; la etiqueta del documento no lo dice (ver arriba). */
export const esKilo = (u: string | null | undefined): boolean => /^(KG|KGS|KILO|KILOS)$/i.test(String(u ?? '').trim());

/**
 * Una cantidad en unidad base, como la cuenta quien recibe. `null` si no se puede contar así: piezas con decimales en un
 * producto que no se pesa.
 */
export function porContar(base: number, ficha: Pick<ProductoParaCaja, 'unidad_base' | 'caja'>): CantidadPorContar | null {
  const n = enMilesimas(base);
  if (!Number.isFinite(n) || n < 0) return null;
  if (esKilo(ficha.unidad_base)) return { cajas: 0, sueltas: 0, kilos: n > 0 ? n : null, base: n };
  if (!Number.isInteger(n)) return null;
  const uxc = ficha.caja?.uxc ?? 0;
  if (!(uxc > 0)) return { cajas: 0, sueltas: n, kilos: null, base: n };
  const cajas = Math.floor(n / uxc + 1e-9);
  const sueltas = enMilesimas(n - cajas * uxc);
  return Number.isInteger(sueltas) ? { cajas, sueltas, kilos: null, base: n } : null;
}

/**
 * Por producto, lo que trae el vale y lo que falta. `recibido` va en unidad base. Un producto sin ficha no se propone: no se
 * sabe cómo se cuenta. Lo recibido de más no hace negativo lo que falta.
 */
export function productosDelVale(
  renglones: readonly RenglonDelVale[], recibido: ReadonlyMap<string, number>, fichas: readonly ProductoParaCaja[],
): Map<string, ProductoEnElVale> {
  const trae = new Map<string, number>();
  for (const r of renglones) if (mismoSku(r.sku)) trae.set(mismoSku(r.sku), (trae.get(mismoSku(r.sku)) ?? 0) + r.cantidad);
  const fichaDe = new Map(fichas.map((f) => [mismoSku(f.sku), f]));
  const out = new Map<string, ProductoEnElVale>();
  for (const [sku, base] of trae) {
    const ficha = fichaDe.get(sku);
    if (!ficha) continue;
    const t = porContar(base, ficha);
    const f = porContar(Math.max(0, base - (recibido.get(sku) ?? 0)), ficha);
    if (t && f) out.set(sku, { trae: t, falta: f });
  }
  return out;
}

const mismaCantidad = (a: number, b: number): boolean => Math.abs(a - b) < 0.0005;

const cuantoFalta = (hoy: ProductoEnElVale, ficha: Pick<ProductoParaCaja, 'unidad_base'>): string =>
  `${hoy.falta.cajas + hoy.falta.sueltas === 1 ? 'falta' : 'faltan'} ${cantidadEnPalabras(hoy.falta, ficha.unidad_base)}`;

/**
 * ¿Se registró algo de este producto, o cambió el vale, después de que la pantalla llenó la cantidad? Sólo frena si con esto
 * entraría más de lo que el vale trae: así se cuentan dos veces las mismas cajas. Quien ve que de verdad llegó de más lo
 * guarda igual, porque su pantalla ya dice lo que falta hoy.
 *
 * `visto` nulo: la pantalla no tenía vale. Si ya hay uno y lo contado no cabe, también se frena. Y si el vale con que se llenó la
 * cantidad ya no trae el producto (lo cancelaron, o hay otro abierto: `vales`, cuántos), esa cantidad no la respalda nada: se cuenta.
 */
export function enConflictoConElVale(
  visto: { folio: string; falta: number } | null, hoy: (ProductoEnElVale & { folio: string }) | null, enviado: number,
  ficha: Pick<ProductoParaCaja, 'unidad_base'>, vales = 1,
): string | null {
  if (!hoy) {
    if (!visto || visto.falta <= 0) return null;
    return `${vales > 1 ? `Esta compra tiene ${vales} vales en Kepler.` : `El vale ${visto.folio} ya no trae este producto en Kepler.`} Cuenta lo que llegó y guarda otra vez.`;
  }
  if (visto?.folio === hoy.folio && mismaCantidad(visto.falta, hoy.falta.base)) return null;
  if (enviado <= hoy.falta.base + 0.0005) return null;
  if (!visto && hoy.falta.base > 0) return `Recepción ya capturó el vale ${hoy.folio}: ${cuantoFalta(hoy, ficha)}. Revisa la cantidad.`;
  if (visto && visto.folio !== hoy.folio) return `Recepción cambió el vale: ahora es el ${hoy.folio} y ${cuantoFalta(hoy, ficha)}. Revisa la cantidad.`;
  return hoy.falta.base > 0
    ? `Ya se registró una parte de este producto: ${cuantoFalta(hoy, ficha)}. Revisa la cantidad.`
    : 'Este producto ya se registró completo: está en «Lo recibido». Si de verdad llegaron más, escribe cuántas.';
}

/** «vale» sólo si lo que se guarda es lo que faltaba (o las cajas que caben en un envío); si no, la cantidad la puso la persona. */
export function conteoDelEnvio(pedido: ConteoDeCajas, cajas: number, enviado: number, hoy: ProductoEnElVale | null): ConteoDeCajas {
  if (pedido !== 'vale') return pedido;
  if (!hoy) return 'tecleado';
  return mismaCantidad(enviado, hoy.falta.base) || (cajas === MAX_CAJAS_POR_ENVIO && enviado < hoy.falta.base) ? 'vale' : 'tecleado';
}
