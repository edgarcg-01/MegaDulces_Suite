/**
 * `[ICR.8E.33]` **Qué parte del dinero en diferencia revisa Prevención** (Edgar, 2026-12-27: «dos tercios, y lo demás se
 * hace el ajuste»). Es una regla de Dirección (ley 5): vive en `platform.business_definitions` y su respuesta manda. Sin
 * respuesta se usa lo que Edgar decidió ese día, y el cierre dice de dónde salió.
 */
import type { Knex } from 'knex';
import { resolverDefinicion, type RespuestaDefinicion } from '@megadulces/contracts';
import { todayMx } from '@megadulces/platform-core';

export const DEFINICION_PARTE_A_PREVENCION = 'inventario.prevencion.parte_del_dinero' as const;
/** Dos tercios (Edgar, 2026-12-27), mientras Dirección no conteste la pregunta. */
export const PARTE_A_PREVENCION = 2 / 3;

export interface ParteAPrevencion {
  /** De 0 a 1. */
  parte: number;
  /** `respuesta` = la contestó Dirección en el sistema; `decision` = la del 2026-12-27. */
  de: 'respuesta' | 'decision';
}

export interface CandidatoAPrevencion {
  item_id: string;
  /** La diferencia a costo, sin IVA. `null` = sin costo: no se sabe cuánto vale y no compite. */
  valor: number | null;
}

/**
 * **El corte:** lo más caro primero, hasta juntar la parte pedida del dinero. Devuelve los productos que van a
 * Prevención; el producto que cruza la raya entra (la parte es un piso, no un techo).
 */
export function elegirParaPrevencion(candidatos: readonly CandidatoAPrevencion[], parte: number): Set<string> {
  const conValor = candidatos.filter((c): c is { item_id: string; valor: number } => c.valor != null && c.valor > 0);
  conValor.sort((a, b) => b.valor - a.valor || (a.item_id < b.item_id ? -1 : 1));
  const meta = conValor.reduce((t, c) => t + c.valor, 0) * parte;
  const van = new Set<string>();
  let junto = 0;
  for (const c of conValor) {
    if (junto >= meta - 0.005) break;
    van.add(c.item_id);
    junto += c.valor;
  }
  return van;
}

/** La parte vigente hoy. */
export async function leerParteAPrevencion(trx: Knex.Transaction): Promise<ParteAPrevencion> {
  const decision: ParteAPrevencion = { parte: PARTE_A_PREVENCION, de: 'decision' };
  const { rows } = (await trx.raw(`SELECT to_regclass('platform.business_definitions') IS NOT NULL AS ok`)) as { rows: { ok: boolean }[] };
  if (!rows[0]?.ok) return decision;
  const def = (await trx('platform.business_definitions').where({ key: DEFINICION_PARTE_A_PREVENCION }).whereNull('deleted_at')
    .first('id', 'key', 'status')) as { id: string; key: string; status: 'pendiente' | 'respondida' | 'descartada' } | undefined;
  if (!def) return decision;
  const resp = (await trx('platform.business_definition_answers').where({ definition_id: def.id })
    .select('id', 'definition_id', 'value', trx.raw('valid_from::text AS valid_from'), 'note', 'answered_by', 'answered_at')) as (Omit<RespuestaDefinicion, 'answered_at'> & { answered_at: string | Date })[];
  const v = resolverDefinicion(def, resp.map((r) => ({ ...r, valid_from: String(r.valid_from).slice(0, 10), answered_at: new Date(r.answered_at).toISOString() })), todayMx());
  if (v.estado !== 'definida') return decision;
  const pct = Number(v.valor);
  return pct > 0 && pct <= 100 ? { parte: pct / 100, de: 'respuesta' } : decision;
}
