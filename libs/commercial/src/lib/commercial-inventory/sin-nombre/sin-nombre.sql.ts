import type { Knex } from 'knex';

/** `[ICR.Z1.17]` La tabla de los escaneos con código desconocido (dato propio: la anotación de una persona). */
export const TABLA_SIN_NOMBRE = 'commercial.inventory_count_unidentified_scans';

/**
 * Pendiente = su `scan_uuid` todavía no entró a la bitácora (lo resuelva quien lo resuelva) y `[ICR.8E.1]` el supervisor
 * no la descartó. Se lee por `to_jsonb` para que la consulta sirva también sin la migración de 8E.1. Alias `u`.
 */
export const SQL_PENDIENTE_SIN_NOMBRE = `(to_jsonb(u)->>'discarded_at') IS NULL AND NOT EXISTS (
  SELECT 1 FROM commercial.inventory_count_scan_log l
   WHERE l.count_id = u.count_id AND l.scan_uuid = u.scan_uuid)`;

/** `[ICR.8E.1]` El motivo con que el supervisor descartó esa captura, o `null` si no la descartó. Una consulta por índice. */
export async function motivoDelDescarte(trx: Knex | Knex.Transaction, countId: string, scanUuid: string): Promise<string | null> {
  const r = (await trx.raw(
    `SELECT to_jsonb(u)->>'discard_reason' AS motivo FROM ${TABLA_SIN_NOMBRE} u
      WHERE u.count_id = ?::uuid AND u.scan_uuid = ?::uuid AND (to_jsonb(u)->>'discarded_at') IS NOT NULL`,
    [countId, scanUuid],
  )) as { rows?: { motivo: string | null }[] } | null | undefined;
  return r?.rows?.[0] ? (r.rows[0].motivo ?? 'sin motivo') : null;
}

/**
 * ⭐ `[ICR.Z1.17]` Cuántos escaneos sin nombre quedan en TODO el folio. Lo lee la compuerta.
 * Sin la tabla (migración sin aplicar) NO es cero: es «no medido», y la compuerta no firma.
 */
export async function contarSinNombre(
  trx: Knex | Knex.Transaction,
  countId: string,
): Promise<{ medido: true; datos: number } | { medido: false; motivo: string }> {
  const { rows: ex } = (await trx.raw(`SELECT to_regclass(?) IS NOT NULL AS ok`, [TABLA_SIN_NOMBRE])) as { rows: { ok: boolean }[] };
  if (!ex[0]?.ok) return { medido: false, motivo: 'falta la migración de productos sin nombre (ICR.Z1.17)' };
  const { rows } = (await trx.raw(
    `SELECT count(*)::int AS n FROM ${TABLA_SIN_NOMBRE} u WHERE u.count_id = ?::uuid AND ${SQL_PENDIENTE_SIN_NOMBRE}`,
    [countId],
  )) as { rows: { n: number }[] };
  return { medido: true, datos: Number(rows[0]?.n ?? 0) };
}

/** Se recuerda sólo el SÍ: una vez aplicada la migración no se vuelve a preguntar. */
let bitacoraConCodigo = false;

/**
 * ⭐ `[ICR.Z1.17]` El código escaneado que va a `scan_log.scanned_barcode`: el de `scanned_barcode` o,
 * si no vino, el `barcode` de la captura —**también cuando trae `product_id`** (la captura cruzada
 * manda los dos y antes el código se tiraba)—. `null` si no vino ninguno o si la columna todavía no
 * existe (sin la migración la captura sigue igual que antes: nunca un 500 por esto).
 */
export async function codigoEscaneadoParaLaBitacora(
  trx: Knex | Knex.Transaction,
  dto: { scanned_barcode?: unknown; barcode?: unknown },
): Promise<{ scanned_barcode: string } | null> {
  const crudo = typeof dto.scanned_barcode === 'string' && dto.scanned_barcode.trim() ? dto.scanned_barcode : dto.barcode;
  const codigo = typeof crudo === 'string' ? crudo.trim().slice(0, 64) : '';
  if (!codigo) return null;
  if (!bitacoraConCodigo) {
    // Lectura tolerante: un trx de prueba (o un driver) puede no traer `rows`. Sin certeza de que la
    // columna exista, no se escribe el código: nunca un 500 en la captura por guardar un dato extra.
    let r: { rows?: { ok: boolean }[] } | null | undefined = null;
    try {
      r = (await trx.raw(
        `SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('commercial.inventory_count_scan_log') AND attname = 'scanned_barcode' AND NOT attisdropped) AS ok`,
      )) as { rows?: { ok: boolean }[] } | null | undefined;
    } catch {
      r = null;
    }
    bitacoraConCodigo = !!r?.rows?.[0]?.ok;
    if (!bitacoraConCodigo) return null;
  }
  return { scanned_barcode: codigo };
}

/**
 * ⭐ `[ICR.Z1.31]` Las capturas de ESTE folio que escanearon alguno de `barcodes` y eligieron producto
 * (`scan_log.scanned_barcode` + el producto del renglón). Es la evidencia de «ya se sabe qué es». Sólo
 * este folio, sin deshacer. Sin la columna (migración pendiente) no hay evidencia: lista vacía.
 */
export async function leerCapturasDeCodigos(
  trx: Knex | Knex.Transaction,
  countId: string,
  barcodes: readonly string[],
): Promise<{ barcode: string; product_id: string; sku: string | null; product_name: string | null; quien: string }[]> {
  if (!barcodes.length) return [];
  const { rows: c } = (await trx.raw(
    `SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('commercial.inventory_count_scan_log') AND attname = 'scanned_barcode' AND NOT attisdropped) AS ok,
            EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('commercial.inventory_count_scan_log') AND attname = 'capture_kind' AND NOT attisdropped) AS tipo`,
  )) as { rows: { ok: boolean; tipo: boolean }[] };
  if (!c[0]?.ok) return [];
  const { rows } = (await trx.raw(
    `SELECT l.scanned_barcode AS barcode, i.product_id, p.sku, p.nombre AS product_name,
            COALESCE(us.nombre, us.username, l.applied_by::text) AS quien
       FROM commercial.inventory_count_scan_log l
       JOIN commercial.inventory_count_items i ON i.id = l.item_id
       JOIN public.products p ON p.id = i.product_id
       LEFT JOIN identity.users us ON us.id = l.applied_by
      WHERE l.count_id = ?::uuid AND l.scanned_barcode = ANY(?::text[]) AND i.product_id IS NOT NULL
        ${c[0]?.tipo ? `AND COALESCE(l.capture_kind, '') <> 'undo'` : ''}`,
    [countId, [...barcodes]],
  )) as { rows: { barcode: string; product_id: string; sku: string | null; product_name: string | null; quien: string }[] };
  return rows;
}

/**
 * ⭐ `[ICR.Z1.31]` Candidatos para «Ponerle nombre» (sólo lectura): productos del FOLIO que el mapa asigna
 * a ese nivel y todavía no tienen captura (`nivel`), y productos del folio cuyo código comparte el prefijo
 * de fabricante GS1 con el escaneado (`marca`). Sugerencias: la persona confirma con un toque.
 */
export async function leerSugerencias(
  trx: Knex | Knex.Transaction,
  p: { countId: string; warehouseId: string; binId: string | null; prefijo: string | null },
): Promise<{ product_id: string; sku: string | null; product_name: string | null; por_nivel: boolean; por_marca: boolean }[]> {
  const { rows } = (await trx.raw(
    `WITH folio AS (SELECT DISTINCT i.product_id FROM commercial.inventory_count_items i WHERE i.count_id = ?::uuid AND i.product_id IS NOT NULL),
     nivel AS (
       SELECT DISTINCT v.product_id FROM commercial.v_product_bin_location v
        WHERE ?::uuid IS NOT NULL AND v.warehouse_id = ?::uuid AND v.bin_id = ?::uuid
          AND v.product_id IN (SELECT product_id FROM folio)
          AND NOT EXISTS (SELECT 1 FROM commercial.inventory_count_scan_log l JOIN commercial.inventory_count_items i2 ON i2.id = l.item_id
                           WHERE l.count_id = ?::uuid AND i2.product_id = v.product_id)
     ),
     marca AS (
       SELECT DISTINCT x.product_id FROM (
         SELECT p.id AS product_id, p.barcode FROM public.products p JOIN folio f ON f.product_id = p.id
         UNION ALL
         SELECT b.product_id, b.barcode FROM catalog.product_barcodes b JOIN folio f ON f.product_id = b.product_id WHERE b.deleted_at IS NULL
       ) x WHERE ?::text IS NOT NULL AND left(x.barcode, 7) = ?::text
     )
     SELECT p.id AS product_id, p.sku, p.nombre AS product_name,
            (p.id IN (SELECT product_id FROM nivel)) AS por_nivel, (p.id IN (SELECT product_id FROM marca)) AS por_marca
       FROM public.products p
      WHERE p.id IN (SELECT product_id FROM nivel UNION SELECT product_id FROM marca)
      LIMIT 40`,
    [p.countId, p.binId, p.warehouseId, p.binId, p.countId, p.prefijo, p.prefijo],
  )) as { rows: { product_id: string; sku: string | null; product_name: string | null; por_nivel: boolean; por_marca: boolean }[] };
  return rows;
}
