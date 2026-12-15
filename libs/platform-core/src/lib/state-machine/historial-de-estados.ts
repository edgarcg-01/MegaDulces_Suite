/**
 * [ICR.R3d] **Lo que le pasó a un documento**: sus cambios de estado, con quién, cuándo y por qué (ley 3).
 *
 * Lee el rastro que escribe la base (`analytics.state_transitions`, R3a) para UN documento, viejo → nuevo.
 * Es la otra mitad de `cambiarEstado()`: aquél escribe, éste lee. Cualquier máquina que la base vigile
 * (hoy el folio de inventario y sus recuentos) se lee con esta misma pieza (ley 9).
 *
 * ── Quién ────────────────────────────────────────────────────────────────────────────────────────
 * El rastro guarda lo que el servidor declaró (`app.actor`): casi siempre el id del usuario, a veces su
 * nombre de usuario. Se devuelve el nombre de la persona; si el actor es un id que ya no está en
 * `identity.users`, `null` (la pantalla dice «sin nombre»): un identificador no se pinta (regla 18).
 *
 * ── Completo ─────────────────────────────────────────────────────────────────────────────────────
 * `completo` = el nacimiento del documento está en el rastro (un cambio sin estado de origen). Un
 * documento anterior al rastro (11-dic-2026) no lo tiene: su historia empieza a medias y lo de antes
 * se declara, no se rellena (D28).
 *
 * Lee con el rol y el tenant de quien llama: la tabla tiene RLS forzado.
 */
import type { Knex } from 'knex';

export interface CambioDelHistorial {
  /** Cuándo (ISO). */
  en: string;
  /** De qué estado; `null` = el documento nació. */
  de: string | null;
  a: string;
  /** El nombre de la persona; `null` = nadie lo declaró o ya no se encuentra. */
  quien: string | null;
  motivo: string | null;
}

export interface HistorialDeEstados {
  cambios: CambioDelHistorial[];
  completo: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function historialDeEstados(
  trx: Knex.Transaction | Knex,
  d: { tenantId: string; table: string; id: string },
): Promise<HistorialDeEstados> {
  const { rows } = (await trx.raw(
    `SELECT st.changed_at AS en, st.from_status AS de, st.to_status AS a, st.reason AS motivo, st.actor,
            COALESCE(NULLIF(btrim(u.nombre), ''), NULLIF(btrim(u.username), '')) AS nombre
       FROM analytics.state_transitions st
       LEFT JOIN identity.users u ON u.id::text = st.actor
      WHERE st.tenant_id = ? AND st.entity_id = ? AND st.entity_table = ?
      ORDER BY st.changed_at, st.id`,
    [d.tenantId, d.id, d.table],
  )) as { rows: { en: Date | string; de: string | null; a: string; motivo: string | null; actor: string | null; nombre: string | null }[] };

  const cambios = rows.map((r) => ({
    en: r.en instanceof Date ? r.en.toISOString() : String(r.en),
    de: r.de,
    a: r.a,
    quien: r.nombre ?? (r.actor && !UUID.test(r.actor) ? r.actor : null),
    motivo: r.motivo,
  }));
  return { cambios, completo: cambios.some((c) => c.de === null) };
}
