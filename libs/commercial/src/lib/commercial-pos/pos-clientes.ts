import type { Knex } from 'knex';

/**
 * `[PDV.CLI]` — Los clientes registrados que la caja puede poner en un ticket (pedido de Edgar, 2026-12-14).
 *
 * ── De dónde salen ───────────────────────────────────────────────────────────────────────────
 * De Alta de clientes (`commercial.customer_onboarding_requests`), sólo los LIGADOS: los que ya tienen clave de Kepler.
 * Sin clave, Kepler no puede facturarle el ticket. Una misma clave dada de alta dos veces se lista una vez: gana la
 * liga más reciente. No se copia nada: se lee en cada consulta.
 *
 * ── Lo que ve la cajera ──────────────────────────────────────────────────────────────────────
 * Clave, nombre fiscal, nombre comercial y RFC. Nada de dirección, teléfono, crédito ni constancia (decisión de Edgar).
 *
 * ── En qué sucursal existe su ficha ──────────────────────────────────────────────────────────
 * El maestro de clientes NO está sincronizado entre bases, y la misma clave puede ser otra persona en otra base. Por
 * eso cada cliente dice en qué bases de Kepler (`kepler_ods.kdud`) su clave tiene el MISMO RFC (`sucursales`) y en
 * cuáles la clave es de otra persona (`otra_persona`). La caja avisa si en su sucursal no está. ⚠️ `btrim()` no quita
 * el retorno de carro: la clave se limpia con `replace` y el RFC se compara sólo con letras y números.
 */
export interface ClienteDeCaja {
  clave: string;
  nombre: string;
  nombre_comercial: string | null;
  rfc: string;
  sucursales: string[];
  otra_persona: string[];
}

export async function clientesDeCaja(trx: Knex | Knex.Transaction, tenantId: string): Promise<ClienteDeCaja[]> {
  const { rows } = await trx.raw(
    `/* pdv:clientes-de-caja */
     WITH r AS (
       SELECT DISTINCT ON (btrim(erp_customer_code))
              btrim(erp_customer_code) AS clave,
              btrim(fiscal_name) AS nombre,
              nullif(btrim(coalesce(trade_name, '')), '') AS nombre_comercial,
              upper(regexp_replace(coalesce(rfc, ''), '[^A-Za-z0-9]', '', 'g')) AS rfc
         FROM commercial.customer_onboarding_requests
        WHERE tenant_id = ? AND status = 'ligada' AND deleted_at IS NULL
          AND btrim(coalesce(erp_customer_code, '')) <> ''
        ORDER BY btrim(erp_customer_code), linked_at DESC NULLS LAST, updated_at DESC
     ), k AS (
       SELECT btrim(replace(d.c2, E'\\r', '')) AS clave, d.sucursal,
              upper(regexp_replace(coalesce(d.c10, ''), '[^A-Za-z0-9]', '', 'g')) AS rfc
         FROM kepler_ods.kdud d
        WHERE btrim(replace(d.c2, E'\\r', '')) IN (SELECT clave FROM r)
     )
     SELECT r.clave, r.nombre, r.nombre_comercial, r.rfc,
            coalesce(array_agg(DISTINCT k.sucursal) FILTER (WHERE k.rfc = r.rfc), '{}') AS sucursales,
            coalesce(array_agg(DISTINCT k.sucursal) FILTER (WHERE k.rfc <> r.rfc), '{}') AS otra_persona
       FROM r LEFT JOIN k ON k.clave = r.clave
      GROUP BY r.clave, r.nombre, r.nombre_comercial, r.rfc
      ORDER BY r.nombre, r.clave`,
    [tenantId],
  );
  return (rows as ClienteDeCaja[]).map((c) => ({
    clave: c.clave, nombre: c.nombre, nombre_comercial: c.nombre_comercial, rfc: c.rfc,
    sucursales: [...(c.sucursales ?? [])].sort(), otra_persona: [...(c.otra_persona ?? [])].sort(),
  }));
}
