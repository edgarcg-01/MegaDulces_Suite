import { createHash } from 'node:crypto';
import type { Knex } from 'knex';
import { celularDeMexico, textoHuellaCelular, type CelularDeCliente } from '@megadulces/contracts/pos/protocolo-caja';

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
 * ticket a Kepler (R4) y le toca a Comercial, no a la cajera (D2). AUT.4 R2 (2026-12-16) quitó `sucursales` y
 * `otra_persona`, que salían vacíos por las cajas con la versión anterior: medido antes, sólo superadmin pidió esta
 * lista y la caja no tenía ninguna venta real.
 */
export interface ClienteDeCaja {
  id: string;
  clave: string | null;
  nombre: string;
  nombre_comercial: string | null;
  rfc: string;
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
  return (rows as ClienteDeCaja[]).map((c) => ({
    id: c.id, clave: c.clave, nombre: c.nombre, nombre_comercial: c.nombre_comercial, rfc: c.rfc,
  }));
}

/**
 * F5 por celular: la huella de cada teléfono de la ficha de Alta de clientes (`kepler_sheet` teléfono 1, 2 y 3), ligada
 * al cliente de la caja que lo representa — el de su clave, si está ligado; el alta misma, si espera su clave. El número
 * no sale del servidor (la cajera no ve teléfonos, PDV.CLI): sólo su huella (ver `textoHuellaCelular`). Un teléfono que
 * no es de 10 dígitos de México no se manda. Un mismo celular en dos clientes da las dos: la cajera elige.
 */
export async function celularesDeCaja(
  trx: Knex | Knex.Transaction, tenantId: string, clientes: readonly ClienteDeCaja[],
): Promise<CelularDeCliente[]> {
  const { rows } = await trx.raw(
    `/* pdv:celulares-de-caja */
     SELECT id::text AS id, status,
            nullif(btrim(replace(coalesce(erp_customer_code, ''), E'\\r', '')), '') AS clave,
            kepler_sheet->>'telefono_1' AS t1, kepler_sheet->>'telefono_2' AS t2, kepler_sheet->>'telefono_3' AS t3
       FROM commercial.customer_onboarding_requests
      WHERE tenant_id = ? AND deleted_at IS NULL AND status IN ('ligada', 'lista_para_kepler')`,
    [tenantId],
  );
  const porClave = new Map(clientes.filter((c) => c.clave).map((c) => [c.clave as string, c.id]));
  const esperando = new Set(clientes.filter((c) => !c.clave).map((c) => c.id));
  const vistos = new Set<string>();
  const out: CelularDeCliente[] = [];
  for (const r of rows as Array<Record<string, string | null>>) {
    const id = r['status'] === 'ligada' ? (r['clave'] ? porClave.get(r['clave']) : undefined) : (esperando.has(String(r['id'])) ? String(r['id']) : undefined);
    if (!id) continue;
    for (const t of [r['t1'], r['t2'], r['t3']]) {
      const cel = celularDeMexico(t);
      if (!cel) continue;
      const huella = createHash('sha256').update(textoHuellaCelular(cel), 'utf8').digest('hex');
      if (vistos.has(huella + id)) continue;
      vistos.add(huella + id);
      out.push({ huella, id });
    }
  }
  return out;
}
