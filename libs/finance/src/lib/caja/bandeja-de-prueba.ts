import knexFactory from 'knex';

/**
 * `[CGP-D.1.6]` La bandeja de Kepler (`finance.v_caja_movimientos_pendientes`) para las suites contra base
 * real. **Sólo la usan pruebas.**
 *
 * En prod es una vista sobre el ODS, que la base de caja no trae. Se monta como TABLA vacía, con las mismas
 * columnas, y la retira quien la montó: `[CGP-L.13]` prueba, en el mismo job, que el sensor DECLARE que la
 * bandeja no está, así que no puede quedarse.
 *
 * La monta el dueño de la base. `app_runtime` no tiene CREATE en `finance`, ni aquí ni en prod, y dárselo
 * haría que las suites pasaran con un permiso que el servicio real no tiene.
 *
 * ⛔ Ejerce el cableado del servicio con la bandeja; no dice nada de cómo la vista real arma sus filas.
 */
export const BANDEJA_DE_PRUEBA = 'finance.v_caja_movimientos_pendientes';

/**
 * Corre `sql` como dueño de la base, todo o nada: para montar lo que en prod pone la ingesta y `app_runtime`
 * no puede escribir. `url` es la de la suite (`CAJA_TEST_DB_URL`, como `app_runtime`).
 */
export async function comoDuenoDeLaBase(url: string, sql: string[]): Promise<void> {
  const admin = process.env['CAJA_TEST_DB_ADMIN_URL'] ?? url.replace('app_runtime:app_runtime@', 'postgres:postgres@');
  const dueno = knexFactory({ client: 'pg', connection: admin, pool: { min: 0, max: 1 } });
  try {
    await dueno.transaction(async (trx) => { for (const s of sql) await trx.raw(s); });
  } finally { await dueno.destroy(); }
}

/** Monta la bandeja y devuelve cómo retirarla. */
export async function montarBandejaDePrueba(url: string): Promise<() => Promise<void>> {
  // Sin IF NOT EXISTS, a propósito: si el nombre ya está ocupado (la vista real, u otra corrida que no
  // terminó) la suite se cae diciéndolo, en vez de sembrar o borrar un objeto que no es suyo.
  await comoDuenoDeLaBase(url, [
    `CREATE TABLE ${BANDEJA_DE_PRUEBA} (
       tenant_id uuid NOT NULL, clave_banco text, caja_nombre text, sucursal text, doc_tipo text, folio text,
       origen_ref text NOT NULL, tipo text, origen_tipo text, fecha_valor date, fecha_captura date,
       entidad_code text, beneficiario text, concepto text, metodo text, monto numeric, ruta text)`,
    `GRANT SELECT, INSERT ON ${BANDEJA_DE_PRUEBA} TO app_runtime`,
  ]);
  return () => comoDuenoDeLaBase(url, [`DROP TABLE ${BANDEJA_DE_PRUEBA}`]);
}
