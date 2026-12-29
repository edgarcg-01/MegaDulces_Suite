import type { Knex } from 'knex';
import type { CorteCaja, CortesCajera } from '@megadulces/contracts/pos/protocolo-caja';
import type { FiltroExcepciones } from './pos-excepciones';

/**
 * `[PDV.AUT]` AUT.2 R2 — Los cortes de la caja de la Suite por cajera, leídos SÓLO del acto `corte` de su libro
 * (`commercial.pos_events`), sin Kepler (decisión DI).
 *
 *  · **A quién se le atribuye:** a la cajera que abrió el turno (`payload.cajera`, DT3), aunque haya contado otra
 *    persona (`actor`, que viaja como `contado_por`).
 *  · **La diferencia** se calcula aquí, una vez: contado − esperado. Faltantes y sobrantes se suman por separado.
 *  · Un corte sin lo esperado se cuenta aparte (`cortes_sin_esperado`): no se puede decir que cuadró.
 *  · Práctica y real nunca se suman: `practica` es parte del grupo.
 *
 * Las fechas son de México sobre la hora del corte (`occurred_at`), inclusivas.
 */
const BASE = `
  SELECT e.warehouse_code, e.actor AS contado_por, e.occurred_at, e.received_at, e.event_id,
         upper(btrim(coalesce(nullif(e.payload->>'cajera', ''), e.actor))) AS cajera,
         coalesce((e.payload->>'practica')::boolean, false) AS practica,
         (e.payload->>'contado')::numeric AS contado,
         (e.payload->>'esperado')::numeric AS esperado,
         round((e.payload->>'contado')::numeric - (e.payload->>'esperado')::numeric, 2) AS diferencia,
         (e.payload->>'canal' = 'ruta') AS de_ruta, nullif(btrim(e.payload->>'ruta'), '') AS ruta,
         e.authorized_by AS recibio, (e.payload->>'autorizacion' = 'pin_sin_validar') AS sin_comprobar,
         (SELECT count(*) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.payload->'devoluciones') = 'array' THEN e.payload->'devoluciones' ELSE '[]'::jsonb END) d
           WHERE d->>'recibida' = 'false')::int AS sin_mercancia
    FROM commercial.pos_events e
   WHERE e.tenant_id = ? AND e.kind = 'corte'
     AND (e.occurred_at AT TIME ZONE 'America/Mexico_City')::date BETWEEN ?::date AND ?::date`;

function parametros(tenantId: string, f: FiltroExcepciones): { filtro: string; params: Knex.RawBinding[] } {
  return {
    filtro: f.warehouse_codes ? 'AND e.warehouse_code = ANY(?::text[])' : '',
    params: [tenantId, f.desde, f.hasta, ...(f.warehouse_codes ? [f.warehouse_codes] : [])],
  };
}

const r2 = (v: unknown) => Math.round(Number(v ?? 0) * 100) / 100;

export async function cortesPorCajera(
  trx: Knex | Knex.Transaction, tenantId: string, f: FiltroExcepciones,
): Promise<{ cajeras: CortesCajera[]; ultimo_recibido: string | null }> {
  if (f.warehouse_codes && f.warehouse_codes.length === 0) return { cajeras: [], ultimo_recibido: null };
  const { filtro, params } = parametros(tenantId, f);
  const { rows } = await trx.raw(
    `/* pdv:cortes-por-cajera */
     WITH c AS (${BASE} ${filtro})
     SELECT c.warehouse_code, c.cajera, c.practica,
            (SELECT nullif(btrim(u.nombre), '') FROM identity.users u
              WHERE u.tenant_id = ? AND upper(btrim(u.username)) = c.cajera AND u.deleted_at IS NULL
              ORDER BY u.created_at DESC LIMIT 1) AS nombre,
            count(*)::int AS cortes,
            count(*) FILTER (WHERE diferencia <> 0)::int AS con_diferencia,
            count(*) FILTER (WHERE diferencia IS NULL)::int AS sin_esperado,
            coalesce(sum(-diferencia) FILTER (WHERE diferencia < 0), 0) AS faltante,
            coalesce(sum(diferencia) FILTER (WHERE diferencia > 0), 0) AS sobrante,
            max(occurred_at) AS ultimo_corte,
            max(received_at) AS ultimo_recibido
       FROM c
      GROUP BY c.warehouse_code, c.cajera, c.practica
      ORDER BY c.practica, c.warehouse_code, coalesce(sum(-diferencia) FILTER (WHERE diferencia < 0), 0) DESC, c.cajera`,
    [...params, tenantId],
  );
  let ultimo: number | null = null;
  const cajeras: CortesCajera[] = rows.map((r: Record<string, unknown>) => {
    const rec = r['ultimo_recibido'] ? new Date(r['ultimo_recibido'] as string).getTime() : null;
    if (rec !== null && (ultimo === null || rec > ultimo)) ultimo = rec;
    return {
      warehouse_code: String(r['warehouse_code']),
      actor: String(r['cajera']),
      nombre: (r['nombre'] as string | null) ?? null,
      practica: r['practica'] === true,
      cortes: Number(r['cortes']),
      cortes_con_diferencia: Number(r['con_diferencia']),
      cortes_sin_esperado: Number(r['sin_esperado']),
      faltante: r2(r['faltante']),
      sobrante: r2(r['sobrante']),
      ultimo_corte: new Date(r['ultimo_corte'] as string).toISOString(),
    };
  });
  return { cajeras, ultimo_recibido: ultimo === null ? null : new Date(ultimo).toISOString() };
}

/** Cada corte, del más nuevo al más viejo. Se pide uno más que el tope para saber si hubo más. */
export async function cortesDeCaja(
  trx: Knex | Knex.Transaction, tenantId: string, f: FiltroExcepciones, tope: number,
): Promise<{ cortes: CorteCaja[]; completos: boolean }> {
  if (f.warehouse_codes && f.warehouse_codes.length === 0) return { cortes: [], completos: true };
  const { filtro, params } = parametros(tenantId, f);
  const { rows } = await trx.raw(
    `/* pdv:cortes-de-caja */ ${BASE} ${filtro} ORDER BY e.occurred_at DESC, e.event_id LIMIT ?`,
    [...params, tope + 1],
  );
  const cortes: CorteCaja[] = rows.slice(0, tope).map((r: Record<string, unknown>) => ({
    warehouse_code: String(r['warehouse_code']),
    actor: String(r['cajera']),
    contado_por: String(r['contado_por']),
    practica: r['practica'] === true,
    occurred_at: new Date(r['occurred_at'] as string).toISOString(),
    contado: r2(r['contado']),
    esperado: r['esperado'] == null ? null : r2(r['esperado']),
    diferencia: r['diferencia'] == null ? null : r2(r['diferencia']),
    ...(r['de_ruta'] === true ? { ruta: {
      nombre: (r['ruta'] as string | null) ?? null, recibio: (r['recibio'] as string | null) ?? null,
      sin_comprobar: r['sin_comprobar'] === true, devueltos_sin_mercancia: Number(r['sin_mercancia'] ?? 0),
    } } : {}),
  }));
  return { cortes, completos: rows.length <= tope };
}
