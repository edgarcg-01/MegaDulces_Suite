import type { Knex } from 'knex';

/**
 * `[PDV.CLI]` — Los clientes registrados que la caja puede poner en un ticket (pedido de Edgar, 2026-12-14).
 *
 * ── De dónde salen ───────────────────────────────────────────────────────────────────────────
 * Sólo de Alta de clientes (`commercial.customer_onboarding_requests`), la estructura de la Suite. `[PDV.AUT]` AUT.4
 * (DI, D1 y D2 de Edgar, 2026-12-16): la caja no depende de Kepler, así que esta lista ya no lee `kepler_ods` y entran
 * también los registrados que esperan su clave de Kepler (`lista_para_kepler`). No se copia nada: se lee en cada consulta.
 * - Ligados (con clave de Kepler): una vez por clave; gana el alta ligada más reciente.
 * - Esperando su clave: una vez por alta, con `clave = null`. No se juntan por RFC: el genérico de público en general
 *   (XAXX010101000) lo comparten varios clientes distintos.
 *
 * ── Lo que ve la cajera ──────────────────────────────────────────────────────────────────────
 * Clave (si ya la tiene), nombre fiscal, nombre comercial y RFC. Nada de dirección, teléfono, crédito ni constancia
 * (decisión de Edgar). `id` es el alta de la Suite: es lo que identifica al cliente en el ticket aunque aún no tenga clave.
 *
 * ── Lo que ya no se decide aquí ──────────────────────────────────────────────────────────────
 * Si en el Kepler de una sucursal la clave es de otra persona, o si su ficha no existe ahí, se revisa al copiar el
 * ticket a Kepler (R4) y le toca a Comercial, no a la cajera (D2). `sucursales` y `otra_persona` siguen saliendo VACÍOS
 * sólo para que una caja con la versión anterior en caché no truene al elegir un cliente; se quitan en AUT.4 R2.
 */
export interface ClienteDeCaja {
  id: string;
  clave: string | null;
  nombre: string;
  nombre_comercial: string | null;
  rfc: string;
  /** @deprecated AUT.4: siempre vacío; sólo por las cajas con la versión anterior en caché. */
  sucursales: string[];
  /** @deprecated AUT.4: siempre vacío; sólo por las cajas con la versión anterior en caché. */
  otra_persona: string[];
}

export async function clientesDeCaja(trx: Knex | Knex.Transaction, tenantId: string): Promise<ClienteDeCaja[]> {
  const { rows } = await trx.raw(
    `/* pdv:clientes-de-caja */
     WITH a AS (
       SELECT id::text AS id, status,
              nullif(btrim(replace(coalesce(erp_customer_code, ''), E'\\r', '')), '') AS clave,
              btrim(fiscal_name) AS nombre,
              nullif(btrim(coalesce(trade_name, '')), '') AS nombre_comercial,
              upper(regexp_replace(coalesce(rfc, ''), '[^A-Za-z0-9]', '', 'g')) AS rfc,
              linked_at, updated_at
         FROM commercial.customer_onboarding_requests
        WHERE tenant_id = ? AND deleted_at IS NULL AND status IN ('ligada', 'lista_para_kepler')
     ), ligados AS (
       SELECT DISTINCT ON (clave) id, clave, nombre, nombre_comercial, rfc
         FROM a WHERE status = 'ligada' AND clave IS NOT NULL
        ORDER BY clave, linked_at DESC NULLS LAST, updated_at DESC
     ), esperando AS (
       SELECT id, NULL::text AS clave, nombre, nombre_comercial, rfc
         FROM a WHERE status = 'lista_para_kepler'
     )
     SELECT * FROM ligados UNION ALL SELECT * FROM esperando
      ORDER BY nombre, clave NULLS LAST, id`,
    [tenantId],
  );
  return (rows as Array<Omit<ClienteDeCaja, 'sucursales' | 'otra_persona'>>).map((c) => ({
    id: c.id, clave: c.clave, nombre: c.nombre, nombre_comercial: c.nombre_comercial, rfc: c.rfc,
    sucursales: [], otra_persona: [],
  }));
}
