import type { Knex } from 'knex';

/** `[ICR.Z1.17]` La tabla de los escaneos con código desconocido (dato propio: la anotación de una persona). */
export const TABLA_SIN_NOMBRE = 'commercial.inventory_count_unidentified_scans';

/** Pendiente = su `scan_uuid` todavía no entró a la bitácora (lo resuelva quien lo resuelva). Alias `u`. */
export const SQL_PENDIENTE_SIN_NOMBRE = `NOT EXISTS (
  SELECT 1 FROM commercial.inventory_count_scan_log l
   WHERE l.count_id = u.count_id AND l.scan_uuid = u.scan_uuid)`;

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
