/**
 * `[ICR.8E.33]` **En qué va un 13+13 cerrado** (Edgar, 2026-12-27: «se cierra parcial, y una vez Prevención termine, se
 * finaliza el inventario»). No es un estado nuevo del folio: se lee de la lista de Prevención, que es quien lo decide.
 *
 *  · `parcial`    — el ajuste inicial está hecho y Prevención sigue revisando;
 *  · `finalizado` — Prevención contó todo lo suyo (`se_conto_todo`) o no le tocó nada (`sin_productos`);
 *  · `vencido`    — se acabó el plazo con productos sin contar, siga abierta la lista o no. ⛔ No es «finalizado»: la de
 *                   INV-2026-00027 está `terminada` con 135 productos y ninguno contado. Manda `close_reason`, no `status`.
 */
import type { Knex } from 'knex';
import { LISTAS_SEGUIMIENTO } from '../seguimiento/seguimiento';

export interface EtapaDelCierre {
  etapa: 'parcial' | 'finalizado' | 'vencido';
  /** ¿Todavía se puede contar? Una lista vencida puede seguir abierta. */
  abierta: boolean;
  /** Productos en la lista de Prevención. */
  total: number;
  contados: number;
  /** Contados que no coinciden con Kepler y todavía no están en un documento de rectificación. */
  sin_rectificar: number;
  vence: string | null;
}

export function etapaDe(lista: { status: string; close_reason: string | null; vencio: boolean }): EtapaDelCierre['etapa'] {
  if (lista.status === 'terminada') return lista.close_reason === 'se_conto_todo' || lista.close_reason === 'sin_productos' ? 'finalizado' : 'vencido';
  return lista.vencio ? 'vencido' : 'parcial';
}

export async function leerEtapaDelCierre(trx: Knex.Transaction, countId: string): Promise<EtapaDelCierre | null> {
  const { rows: hay } = (await trx.raw(`SELECT to_regclass('commercial.inventory_count_followups') IS NOT NULL AS ok`)) as { rows: { ok: boolean }[] };
  if (!hay[0]?.ok) return null;
  const l = (await trx('commercial.inventory_count_followups').where({ count_id: countId })
    .first('status', 'close_reason', 'due_at', trx.raw('(clock_timestamp() >= due_at) AS vencio'))) as
    { status: string; close_reason: string | null; due_at: Date | string | null; vencio: boolean } | undefined;
  if (!l) return null;
  const n = (await trx('commercial.inventory_count_recounts').where({ count_id: countId }).whereIn('list', [...LISTAS_SEGUIMIENTO])
    .first(
      trx.raw('count(*)::int AS total'),
      trx.raw(`(count(*) FILTER (WHERE status = 'hecha'))::int AS contados`),
      trx.raw(`(count(*) FILTER (WHERE status = 'hecha' AND rectified_at IS NULL AND round(quantity - book_qty, 3) <> 0))::int AS sin_rectificar`),
    )) as unknown as { total: number; contados: number; sin_rectificar: number };
  return { etapa: etapaDe(l), abierta: l.status !== 'terminada', total: n.total, contados: n.contados, sin_rectificar: n.sin_rectificar, vence: l.due_at ? new Date(l.due_at).toISOString() : null };
}
