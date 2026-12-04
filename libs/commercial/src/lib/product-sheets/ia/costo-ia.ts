/**
 * `[NP.7.L.11d]` (deuda (e)) **Cuánto cuesta la IA por ficha**, para la DoD L4 del plan: «costo de IA por ficha
 * medido con las primeras 100 fichas y presentado a Edgar antes de abrir otra sucursal». Es una de las cuatro
 * condiciones para encender la IA (`FASE_NP7_ALTA_DESDE_FOTOS.md` §10 punto 5).
 *
 * Se calcula en vivo de lo que ya guarda el worker (derive-no-copy): cada lectura PAGADA trae `uso.costo_usd`
 * (las copiadas traen `uso: null` y no cuentan dos veces). El worker lo escribe en la nota de su latido, así que
 * se ve en la torre de salud sin abrir otra pantalla.
 *
 * Definiciones (se declaran, no se suponen):
 *  · **gastado** = la suma de `uso.costo_usd` de TODAS las llamadas pagadas del tenant, también las de fichas
 *    borradas o recapturadas: lo que se pagó se pagó.
 *  · **fichas analizadas** = fichas del levantamiento con propuesta de la IA (todas sus fotos leídas `ok`).
 *  · **por ficha** = gastado ÷ fichas analizadas. Sobrestima a propósito: lo gastado en fichas que no llegaron a
 *    propuesta (una foto ilegible, una con rostro) se reparte entre las que sí. `null` = NO MEDIDO (ninguna ficha
 *    analizada, o alguna llamada sin precio en la tabla).
 */
import type { Knex } from 'knex';

/** Las fichas con las que la DoD L4 pide presentar el costo. */
export const FICHAS_PARA_L4 = 100;

/** Bindings: tenant, tenant. */
export const COSTO_IA_SQL = `
WITH l AS (
  SELECT l.lectura
    FROM catalog.product_sheets s
   CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(s.ai_raw->'lecturas') = 'object' THEN s.ai_raw->'lecturas' ELSE '{}'::jsonb END)
         AS l(sha256, lectura)
   WHERE s.tenant_id = ? AND s.origin = 'levantamiento'
     AND jsonb_typeof(l.lectura->'uso') = 'object'
)
SELECT (SELECT count(*) FROM l)::int AS llamadas,
       (SELECT count(*) FROM l WHERE coalesce(jsonb_typeof(l.lectura #> '{uso,costo_usd}'), 'null') <> 'number')::int AS sin_precio,
       (SELECT coalesce(sum((l.lectura #>> '{uso,costo_usd}')::numeric), 0) FROM l
         WHERE jsonb_typeof(l.lectura #> '{uso,costo_usd}') = 'number')::float8 AS gastado_usd,
       (SELECT count(*) FROM catalog.product_sheets s
         WHERE s.tenant_id = ? AND s.origin = 'levantamiento' AND jsonb_typeof(s.ai_raw->'propuesta') = 'object')::int AS fichas_analizadas`;

export interface CostoIa {
  llamadas: number;
  sin_precio: number;
  gastado_usd: number;
  fichas_analizadas: number;
}

export async function leerCostoIa(trx: Knex.Transaction, tenant: string): Promise<CostoIa> {
  const { rows } = await trx.raw(COSTO_IA_SQL, [tenant, tenant]);
  const r = ((rows ?? [])[0] ?? {}) as Record<string, unknown>;
  return {
    llamadas: Number(r['llamadas'] ?? 0), sin_precio: Number(r['sin_precio'] ?? 0),
    gastado_usd: Number(r['gastado_usd'] ?? 0), fichas_analizadas: Number(r['fichas_analizadas'] ?? 0),
  };
}

/** Costo por ficha analizada, en USD, o `null` = NO MEDIDO (sin fichas analizadas o con llamadas sin precio). */
export function costoPorFicha(c: CostoIa): number | null {
  if (c.fichas_analizadas <= 0 || c.sin_precio > 0) return null;
  return Math.round((c.gastado_usd / c.fichas_analizadas) * 10_000) / 10_000;
}

const usd = (n: number): string => `${n.toFixed(n < 1 ? 4 : 2)} USD`;

/** El renglón que va en la nota del latido. */
export function textoCosto(c: CostoIa): string {
  if (c.llamadas === 0) return 'costo de IA: ninguna llamada pagada todavía';
  const porFicha = costoPorFicha(c);
  const gastado = c.sin_precio > 0 ? `${usd(c.gastado_usd)} + ${c.sin_precio} llamada(s) sin precio (NO MEDIDO)` : usd(c.gastado_usd);
  const por = porFicha == null ? 'por ficha NO MEDIDO' : `${usd(porFicha)} por ficha`;
  const l4 = c.fichas_analizadas >= FICHAS_PARA_L4
    ? `ya hay ${c.fichas_analizadas} fichas: presentar a Edgar (DoD L4)`
    : `faltan ${FICHAS_PARA_L4 - c.fichas_analizadas} para las ${FICHAS_PARA_L4} de la DoD L4`;
  return `costo de IA (precio de lista, sin impuestos): ${c.llamadas} llamadas, ${gastado}, ${c.fichas_analizadas} fichas analizadas, ${por} (${l4})`;
}
