import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import { capturasDeLaVuelta, contadoPorAnaquel, nombresDeAnaqueles, paresIguales } from '../avisos-al-cerrar';

/**
 * ⭐⭐ `[ICR.8E.15]` **Lo que el supervisor mira antes de que la gente se vaya.**
 *
 * Inventario del 27-dic: una familia completa faltaba y nadie lo supo hasta ver el papel, con la tienda vacía. Aquí se
 * dice por marca qué no apareció en ningún lugar, cuando todavía hay a quién mandar a buscar. Y los pares de anaqueles
 * que salieron iguales (`[ICR.8E.13]`), por si quien los cerró no lo vio.
 *
 * ⛔ Sin cantidades ni dinero: la pantalla del supervisor es ciega mientras se cuenta. Sólo cuántos PRODUCTOS.
 */

/** Marca de la que no apareció nada: con menos de 3 productos esperados es ruido, no una familia. */
export const MARCA_MINIMO = 3;
/** «Casi nada»: faltan al menos 5 y son el 75 % o más de los esperados. */
export const MARCA_CASI_FALTAN = 5;
export const MARCA_CASI_PARTE = 0.75;

export interface MarcaSinAparecer {
  marca: string;
  esperados: number;
  faltan: number;
  /** `true` = no apareció ninguno. */
  completa: boolean;
}

export interface PorRevisar13 {
  /**
   * `false` = todavía hay anaqueles sin tomar: lo que no ha aparecido puede estar ahí, y la lista de marcas no se
   * publica (diría que falta media tienda).
   */
  listo: boolean;
  anaqueles_sin_tomar: number;
  marcas: MarcaSinAparecer[];
  iguales: { a: string; b: string; productos: number }[];
  apartados: { product_id: string; producto: string | null; sku: string | null; motivo: string; por: string | null; en: string }[];
}

/** Qué marcas se dicen, las que más faltan primero. Puro. */
export function marcasSinAparecer(filas: readonly { marca: string; esperados: number; faltan: number }[]): MarcaSinAparecer[] {
  return filas
    .filter((f) => f.faltan > 0)
    .map((f) => ({ ...f, completa: f.faltan === f.esperados }))
    .filter((f) => (f.completa ? f.esperados >= MARCA_MINIMO : f.faltan >= MARCA_CASI_FALTAN && f.faltan >= f.esperados * MARCA_CASI_PARTE))
    .sort((a, b) => b.faltan - a.faltan || a.marca.localeCompare(b.marca, 'es'));
}

export async function leerPorRevisar(trx: Knex | Knex.Transaction, countId: string): Promise<Omit<PorRevisar13, 'apartados'>> {
  const pares = paresIguales(contadoPorAnaquel(await capturasDeLaVuelta(trx, countId, 1)));
  const nombres = await nombresDeAnaqueles(trx, [...new Set(pares.flatMap((p) => [p.a, p.b]))]);
  const { rows: libres } = (await trx.raw(
    `SELECT count(*)::int AS n FROM commercial.inventory_count_rack_state WHERE count_id = ? AND pass = 1 AND status = 'free'`,
    [countId],
  )) as { rows: { n: number }[] };
  const sinTomar = Number(libres[0]?.n ?? 0);
  const iguales = pares
    .map((p) => [nombres.get(p.a) ?? 'sin código', nombres.get(p.b) ?? 'sin código'].sort((x, y) => x.localeCompare(y, 'es')).concat(String(p.iguales)))
    .map(([a, b, n]) => ({ a, b, productos: Number(n) }));
  if (sinTomar) return { listo: false, anaqueles_sin_tomar: sinTomar, marcas: [], iguales };
  const { rows } = (await trx.raw(
    `SELECT COALESCE(NULLIF(btrim(b.display_name), ''), b.nombre) AS marca,
            count(*)::int AS esperados,
            count(*) FILTER (WHERE COALESCE(i.count_1, 0) = 0
                               AND NOT EXISTS (SELECT 1 FROM commercial.inventory_count_recounts r
                                                WHERE r.count_id = i.count_id AND r.item_id = i.id AND r.status = 'hecha' AND r.quantity > 0))::int AS faltan
       FROM commercial.inventory_count_items i
       JOIN catalog.products p ON p.id = i.product_id
       JOIN catalog.brands b ON b.id = p.brand_id
      WHERE i.count_id = ? AND i.expected_qty > 0
      GROUP BY 1`,
    [countId],
  )) as { rows: { marca: string; esperados: number; faltan: number }[] };
  return { listo: true, anaqueles_sin_tomar: 0, marcas: marcasSinAparecer(rows), iguales };
}

// ── `[ICR.8E.23]` Apartar un producto dudoso ──────────────────────────────

/** ¿Ya está la migración `20261228010000`? Sin ella nadie está apartado y el cierre sigue como siempre. */
export async function hayApartados(trx: Knex | Knex.Transaction): Promise<boolean> {
  const { rows } = (await trx.raw(
    `SELECT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_schema = 'commercial' AND table_name = 'inventory_count_items' AND column_name = 'set_aside_at') AS ok`,
  )) as { rows: { ok: boolean }[] };
  return rows[0]?.ok === true;
}

export async function leerApartados(trx: Knex | Knex.Transaction, countId: string): Promise<PorRevisar13['apartados']> {
  if (!(await hayApartados(trx))) return [];
  const { rows } = (await trx.raw(
    `SELECT DISTINCT ON (i.product_id) i.product_id::text AS product_id, p.nombre AS producto, COALESCE(p.sku, i.product_sku) AS sku,
            i.set_aside_reason AS motivo, COALESCE(u.nombre, u.username) AS por, i.set_aside_at AS en
       FROM commercial.inventory_count_items i
       LEFT JOIN catalog.products p ON p.id = i.product_id
       LEFT JOIN identity.users u ON u.id = i.set_aside_by
      WHERE i.count_id = ? AND i.set_aside_at IS NOT NULL AND i.product_id IS NOT NULL
      ORDER BY i.product_id, i.set_aside_at`,
    [countId],
  )) as { rows: { product_id: string; producto: string | null; sku: string | null; motivo: string; por: string | null; en: Date }[] };
  return rows.map((r) => ({ ...r, en: new Date(r.en).toISOString() })).sort((a, b) => a.en.localeCompare(b.en));
}

const MOTIVO_MINIMO = 5;
const MOTIVO_MAXIMO = 300;

/** Aparta un producto con motivo, o lo regresa (`quitar`). Sólo antes de cerrar el folio. */
export async function apartarProducto(
  trx: Knex.Transaction,
  p: { countId: string; status: string; uid: string; productId: string; motivo?: unknown; quitar?: boolean },
): Promise<{ apartado: boolean; renglones: number }> {
  if (p.status === 'reconciled' || p.status === 'cancelled')
    throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'YA_CERRADO', message: 'El folio ya está cerrado: lo dudoso se revisa en Seguimiento.' });
  const motivo = typeof p.motivo === 'string' ? p.motivo.trim() : '';
  if (!p.quitar && (motivo.length < MOTIVO_MINIMO || motivo.length > MOTIVO_MAXIMO))
    throw new BadRequestException(`Escribe por qué lo apartas (de ${MOTIVO_MINIMO} a ${MOTIVO_MAXIMO} letras).`);
  const n = await trx('commercial.inventory_count_items')
    .where({ count_id: p.countId, product_id: p.productId })
    .update({
      set_aside_at: p.quitar ? null : trx.raw('clock_timestamp()'),
      set_aside_by: p.quitar ? null : p.uid,
      set_aside_reason: p.quitar ? null : motivo,
      updated_at: trx.raw('clock_timestamp()'),
      updated_by: p.uid,
    });
  if (!n) throw new NotFoundException('Ese producto no está en este folio.');
  return { apartado: !p.quitar, renglones: n };
}
