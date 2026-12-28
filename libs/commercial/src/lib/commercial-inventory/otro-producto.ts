import { BadRequestException } from '@nestjs/common';
import type { Knex } from 'knex';
import { rotuloDeKepler } from '@megadulces/contracts';

/**
 * ⭐⭐ `[ICR.8E.19]` **«Es otro producto»: al recontar se corrige lo que se anotó con el producto equivocado.**
 *
 * Inventario del 27-dic: nueve pares de productos parecidos salieron cruzados (uno de más, el otro de menos). Quien
 * recontaba veía el error y sólo podía contestar «No hay»: el correcto se quedaba sin nadie que lo anotara.
 *
 * Con «Es otro producto» entran juntas, en una sola transacción, dos cosas:
 *  · el EQUIVOCADO queda en cero en ese nivel (su recuento es 0; la captura original no se borra);
 *  · el CORRECTO entra en ese mismo nivel. Si nadie lo había anotado ahí, como una captura de quien corrige: si no
 *    cuadra con Kepler, lo recuenta otra persona. Si otra persona ya lo anotó y espera recuento, éste es su recuento.
 *
 * ⛔ Nadie se recuenta a sí mismo: si quien corrige ya anotó el correcto en ese nivel, se rechaza (regla 5).
 *
 * La decisión es pura para que la use también el recuento de la sucursal (`seguimiento/`). El rastro va en la nota de
 * la tarea (como la excepción a la regla 5), sin migración. ⚠️ Deuda con nombre: sus propias columnas.
 */

/** Lo que manda la pantalla: cuál es y cuántos hay. */
export interface OtroProductoDto {
  product_id: string;
  cantidad: number;
  unidad?: string;
}

export type DestinoDelCorrecto = 'captura' | 'recuento';
export type RechazoDeOtroProducto = 'ES_EL_MISMO_PRODUCTO' | 'YA_LO_ANOTASTE_AQUI' | 'OTRO_LO_RECUENTA_AQUI' | 'YA_ESTA_ANOTADO_AQUI';

export const MENSAJES_OTRO_PRODUCTO: Record<RechazoDeOtroProducto, string> = {
  ES_EL_MISMO_PRODUCTO: 'Ése es el mismo producto. Escribe cuántos hay.',
  YA_LO_ANOTASTE_AQUI: 'Ya lo anotaste aquí. Para éste, contesta «No hay».',
  OTRO_LO_RECUENTA_AQUI: 'Otra persona lo está recontando aquí. Para éste, contesta «No hay».',
  YA_ESTA_ANOTADO_AQUI: 'Ya está anotado en este nivel. Para éste, contesta «No hay».',
};

/**
 * Qué se hace con el correcto en ese nivel.
 *  · `anotaron`: quiénes lo tienen anotado ahí (capturas vivas del primer conteo).
 *  · `recuento`: su recuento vivo en ese nivel, si lo hay.
 */
export function destinoDelCorrecto(p: {
  equivocado: string | null;
  correcto: string;
  uid: string;
  anotaron: readonly (string | null)[];
  recuento: { id: string; tomado_por: string | null } | null;
}): { como: 'captura' } | { como: 'recuento'; tarea_id: string } | { rechazo: RechazoDeOtroProducto } {
  if (p.correcto === p.equivocado) return { rechazo: 'ES_EL_MISMO_PRODUCTO' };
  if (p.anotaron.includes(p.uid)) return { rechazo: 'YA_LO_ANOTASTE_AQUI' };
  if (p.recuento) return p.recuento.tomado_por ? { rechazo: 'OTRO_LO_RECUENTA_AQUI' } : { como: 'recuento', tarea_id: p.recuento.id };
  return p.anotaron.length ? { rechazo: 'YA_ESTA_ANOTADO_AQUI' } : { como: 'captura' };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** La forma de lo que llega, antes de tocar nada. `null` = no es una corrección de producto. */
export function formaDeOtroProducto(dto: { otro_producto?: unknown; cantidad?: unknown; encontrado?: unknown; none_found?: unknown; vistos?: unknown }): OtroProductoDto | null {
  if (dto.otro_producto == null) return null;
  const o = dto.otro_producto as Partial<OtroProductoDto>;
  if (typeof o !== 'object' || !UUID.test(String(o.product_id ?? ''))) throw new BadRequestException('otro_producto: falta cuál es');
  if (typeof o.cantidad !== 'number' || !Number.isFinite(o.cantidad) || o.cantidad <= 0)
    throw new BadRequestException({ statusCode: 400, error: 'Bad Request', code: 'OTRO_PRODUCTO_SIN_CANTIDAD', message: 'Escribe cuántos hay. Si no hay nada, contesta «No hay».' });
  if (dto.none_found != null || dto.cantidad != null || dto.encontrado != null || dto.vistos != null)
    throw new BadRequestException('otro_producto va solo: el equivocado queda en cero');
  return { product_id: String(o.product_id), cantidad: o.cantidad, ...(o.unidad ? { unidad: String(o.unidad) } : {}) };
}

// ── El rastro, en la nota de la tarea ────────────────────────────────────────────────────────

const LLAVE = 'otro_producto';

export interface OtroProductoDeLaNota {
  product_id: string;
  cantidad: number;
  /** El rótulo de Kepler; `null` = la del producto. */
  unidad: string | null;
  como: DestinoDelCorrecto;
}

/** La nota con la corrección, sin perder lo que ya traía (las excepciones viven en la misma nota). */
export function notaConOtroProducto(note: string | null | undefined, x: OtroProductoDto & { como: DestinoDelCorrecto }): string {
  let base: Record<string, unknown> = {};
  if (typeof note === 'string' && note.trim()) {
    try {
      const o = JSON.parse(note);
      base = o && typeof o === 'object' && !Array.isArray(o) ? o : { nota: note };
    } catch {
      base = { nota: note };
    }
  }
  return JSON.stringify({ ...base, [LLAVE]: { product_id: x.product_id, cantidad: x.cantidad, unidad: rotuloDeKepler(x.unidad) ?? null, como: x.como } });
}

export function otroProductoDeLaNota(note: unknown): OtroProductoDeLaNota | null {
  if (typeof note !== 'string' || !note.trim().startsWith('{')) return null;
  try {
    const v = (JSON.parse(note) as Record<string, unknown>)[LLAVE] as Record<string, unknown> | undefined;
    if (!v || typeof v.product_id !== 'string' || typeof v.cantidad !== 'number') return null;
    return { product_id: v.product_id, cantidad: v.cantidad, unidad: typeof v.unidad === 'string' ? v.unidad : null, como: v.como === 'recuento' ? 'recuento' : 'captura' };
  } catch {
    return null;
  }
}

/** ¿El reenvío trae la MISMA corrección? (la red se cayó después de guardar). */
export function mismaCorreccion(antes: OtroProductoDeLaNota | null, ahora: OtroProductoDto | null): boolean {
  return !!antes && !!ahora && antes.product_id === ahora.product_id && antes.cantidad === ahora.cantidad && antes.unidad === (rotuloDeKepler(ahora.unidad) ?? null);
}

// ── Lo corregido, para el supervisor y Prevención ─────────────────────────────────────────────

export interface ProductoCorregido {
  tarea_id: string;
  lugar: string | null;
  antes: { sku: string | null; producto: string | null };
  despues: { sku: string | null; producto: string | null };
  por: string | null;
  en: string;
}

/** ⛔ Sin cantidades: la pantalla del supervisor es ciega mientras se cuenta. El número está en el rastro del producto. */
export async function leerCorregidos(trx: Knex | Knex.Transaction, countId: string): Promise<ProductoCorregido[]> {
  const { rows } = (await trx.raw(
    `SELECT r.id::text AS id, r.note, r.recounted_at AS en, b.code AS lugar, a.sku AS sku_antes, a.nombre AS antes,
            COALESCE(u.nombre, u.username) AS por
       FROM commercial.inventory_count_recounts r
       LEFT JOIN commercial.warehouse_bins b ON b.id = r.bin_id
       LEFT JOIN public.products a ON a.id = r.product_id
       LEFT JOIN identity.users u ON u.id = r.recounted_by
      WHERE r.count_id = ? AND r.status = 'hecha' AND r.note LIKE '{%"otro_producto"%'
      ORDER BY r.recounted_at, r.id`,
    [countId],
  )) as { rows: { id: string; note: string; en: Date; lugar: string | null; sku_antes: string | null; antes: string | null; por: string | null }[] };
  const con = rows.map((r) => ({ r, o: otroProductoDeLaNota(r.note) })).filter((x): x is { r: (typeof rows)[number]; o: OtroProductoDeLaNota } => !!x.o);
  if (!con.length) return [];
  const nombres = new Map(
    ((await trx('public.products').whereIn('id', [...new Set(con.map((x) => x.o.product_id))]).select('id', 'sku', 'nombre')) as { id: string; sku: string | null; nombre: string | null }[]).map((p) => [p.id, p]),
  );
  return con.map(({ r, o }) => ({
    tarea_id: r.id,
    lugar: r.lugar,
    antes: { sku: r.sku_antes, producto: r.antes },
    despues: { sku: nombres.get(o.product_id)?.sku ?? null, producto: nombres.get(o.product_id)?.nombre ?? null },
    por: r.por,
    en: new Date(r.en).toISOString(),
  }));
}
