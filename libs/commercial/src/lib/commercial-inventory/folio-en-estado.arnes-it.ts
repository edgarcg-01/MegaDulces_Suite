/**
 * `[ICR.R3b]` **Un folio de prueba llega a su estado por el camino del mapa** (ley 3, D29).
 *
 * Desde R3b la base rechaza un folio que NACE conciliado o cancelado: en el mapa
 * (`analytics.state_machine_transitions`) un folio sólo nace abierto o contando. Las pruebas que necesitan un folio
 * ya cerrado lo insertan contando y lo avanzan por los mismos pasos que daría el servidor. La fila final es la misma
 * que antes: las columnas de cierre (`reconciled_*`) se escriben en el último paso.
 *
 * ⚠️ Un folio contando ocupa el lugar de «uno abierto por almacén y ritmo» mientras avanza: quien inserte varios en el
 * mismo almacén los separa por ritmo, como haría la operación.
 */
import type { Knex } from 'knex';

const CAMINO: Record<string, string[]> = {
  open: [],
  counting: [],
  review: ['review'],
  ready_to_reconcile: ['ready_to_reconcile'],
  reconciled: ['review', 'reconciled'],
  cancelled: ['cancelled'],
};

/** Inserta la fila y la lleva a `fila.status` por el mapa. Devuelve el id. */
export async function folioEnEstado(trx: Knex.Transaction, fila: Record<string, unknown>): Promise<string> {
  const destino = String(fila.status ?? 'counting');
  const pasos = CAMINO[destino];
  if (!pasos) throw new Error(`folioEnEstado: estado sin camino en el mapa: «${destino}»`);
  const alCierre: Record<string, unknown> = {};
  const alNacer: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fila)) (k.startsWith('reconciled_') ? alCierre : alNacer)[k] = v;
  const [c] = await trx('commercial.inventory_counts')
    .insert({ ...alNacer, status: destino === 'open' ? 'open' : 'counting' })
    .returning('id');
  const id = c.id as string;
  for (const [i, status] of pasos.entries())
    await trx('commercial.inventory_counts').where({ id }).update({ status, ...(i === pasos.length - 1 ? alCierre : {}) });
  if (!pasos.length && Object.keys(alCierre).length) await trx('commercial.inventory_counts').where({ id }).update(alCierre);
  return id;
}
