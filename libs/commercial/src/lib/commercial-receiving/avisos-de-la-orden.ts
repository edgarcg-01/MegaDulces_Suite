import type { Knex } from 'knex';
import type { Orden } from './ordenes-de-la-sucursal';

/** `[PQ.112.23]` Los avisos a Compras que deja la recepción, en `commercial.receiving_order_events` (DR46). Sólo se agregan. */
export const EVENTOS = 'commercial.receiving_order_events';

export type ClaseDeEvento =
  | 'stopped' | 'same_goods' | 'separate_goods' | 'moved' | 'rest_later' | 'closed_unlabeled' | 'closed_missing' | 'arrived_different' | 'truck_without_order' | 'attended';

export interface EventoNuevo {
  tenantId: string;
  sucursal: string;
  ocFolio: string | null;
  clase: ClaseDeEvento;
  detalle?: Record<string, unknown>;
  responde?: string | null;
  /** Repetir la misma llave no agrega otro. */
  llave: string;
  quien: string;
}

/** `null` si esa llave ya estaba: el acto ya se había hecho. */
export async function anotarEvento(trx: Knex, e: EventoNuevo): Promise<string | null> {
  const [fila] = await trx(EVENTOS).insert({
    tenant_id: e.tenantId, sucursal: e.sucursal, oc_folio: e.ocFolio, kind: e.clase, detail: JSON.stringify(e.detalle ?? {}),
    replies_to: e.responde ?? null, request_key: e.llave.slice(0, 120), created_by: e.quien,
  }).onConflict(['tenant_id', 'request_key']).ignore().returning('id');
  return fila?.id ?? null;
}

/** «la OC 0001328», «las OC 0001169 y 0001279». */
export const lasOc = (folios: readonly string[]): string =>
  folios.length === 1 ? `la OC ${folios[0]}` : `las OC ${folios.slice(0, -1).join(', ')} y ${folios[folios.length - 1]}`;

/** Qué espera una orden detenida, dicho para Compras. */
export function queEspera(o: Pick<Orden, 'motivo' | 'con' | 'escaneado'>): string {
  switch (o.motivo) {
    case 'entro_con_otra':
      return o.escaneado
        ? `Lo que se recibió parece haber entrado ya con ${lasOc(o.con)}. Di si es la misma mercancía.`
        : `Su mercancía ya entró con ${lasOc(o.con)}. Falta cancelar esta orden en Kepler.`;
    case 'sin_vale': return 'Ya se recibió. Falta capturar su vale en Kepler.';
    case 'vale_sin_entrada': return 'Tiene su vale en Kepler y no tiene orden de entrada.';
    case 'entrada_cancelada': return 'Se canceló su orden de entrada en Kepler. Falta capturarla otra vez, o cancelar la compra.';
    default: return 'No avanza.';
  }
}

export const llaveDeDetenida = (sucursal: string, o: Pick<Orden, 'folio' | 'motivo'>): string => `stopped:${sucursal}:${o.folio}:${o.motivo}`;
export const llaveDeDistinta = (sucursal: string, folio: string): string => `different:${sucursal}:${folio}`;

/** Las órdenes de las que Compras ya tiene el aviso: por lo que la detiene HOY, o porque llegó distinta. */
export async function avisadasACompras(trx: Knex, sucursal: string, ordenes: readonly Orden[]): Promise<Set<string>> {
  const r = new Set<string>();
  const llaves = new Map<string, string>();
  for (const o of ordenes) {
    if (o.estado === 'detenida' && o.motivo) llaves.set(llaveDeDetenida(sucursal, o), o.folio);
    else if (o.estado === 'completada') llaves.set(llaveDeDistinta(sucursal, o.folio), o.folio);
    // La que espera a otra la resuelve el aviso de esa otra.
    else if (o.motivo === 'espera_a_otra' && o.con[0]) llaves.set(`stopped:${sucursal}:${o.con[0]}:entro_con_otra`, o.folio);
  }
  if (llaves.size) {
    const { rows } = await trx.raw(`SELECT request_key FROM ${EVENTOS} WHERE sucursal = ? AND request_key = ANY (?::text[])`, [sucursal, [...llaves.keys()]]);
    for (const x of rows as Array<{ request_key: string }>) r.add(llaves.get(x.request_key)!);
  }
  // Lo que no cuadró con su vale ya está en la bandeja de reclamos.
  const cierres = new Map(ordenes.filter((o) => o.cierre_id && o.estado === 'completada').map((o) => [o.cierre_id!, o.folio]));
  if (cierres.size) {
    const { rows } = await trx.raw(`SELECT DISTINCT entry_write_id AS id FROM commercial.receiving_claims WHERE entry_write_id = ANY (?::uuid[])`, [[...cierres.keys()]]);
    for (const x of rows as Array<{ id: string }>) r.add(cierres.get(x.id)!);
  }
  return r;
}
