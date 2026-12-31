import type { Knex } from 'knex';
import type { ContraLoPedido } from '@megadulces/contracts';
import { contraLoPedido, nombreCorto } from './avance-de-la-orden';
import { leerPedido, type Fichas } from './lo-que-se-espera';
import type { Orden } from './ordenes-de-la-sucursal';
import { mismoSku } from './vale-de-la-oc';
import { leerLoQueEntro } from './ya-entro-con-otra';

/** `[PQ.112.23]` Lo que entró de cada orden, por producto y en unidad base; recién escrita por la Suite, lo que se cerró. */
export async function loQueLlego(trx: Knex, sucursal: string, ordenes: readonly Orden[]): Promise<Map<string, Map<string, number>>> {
  const m = new Map<string, Map<string, number>>();
  const suma = (folio: string, sku: string, base: number): void => {
    const de = m.get(folio) ?? new Map<string, number>();
    de.set(mismoSku(sku), (de.get(mismoSku(sku)) ?? 0) + base);
    m.set(folio, de);
  };
  for (const e of await leerLoQueEntro(trx, sucursal, ordenes.filter((o) => o.entrada_viva).map((o) => o.folio))) suma(e.oc, e.sku, e.base);
  for (const o of ordenes) if (!o.entrada_viva) for (const r of o.received ?? []) suma(o.folio, String(r.sku), Number(r.cantidad));
  return m;
}

/** Lo que entró de cada una contra lo que se pidió. La que en Kepler no dice qué pide no aparece: no hay contra qué comparar. */
export async function leerContraLoPedido(trx: Knex, tenantId: string, sucursal: string, ordenes: readonly Orden[], fichas: Fichas): Promise<Map<string, ContraLoPedido>> {
  const pedido = await leerPedido(trx, tenantId, sucursal, ordenes.map((o) => o.folio), fichas);
  const llego = await loQueLlego(trx, sucursal, ordenes);
  return new Map(ordenes.filter((o) => pedido.has(o.folio)).map((o) => [o.folio,
    contraLoPedido(new Map([...pedido.get(o.folio)!].map(([k, p]) => [k, p.base])), llego.get(o.folio) ?? new Map())]));
}

/** Llegó distinta si algo que sí se puede comparar no es lo pedido. */
export const llegoDistinta = (c: ContraLoPedido | null | undefined): boolean => !!c && c.de_menos + c.de_mas > 0;

/** «3 productos de menos y 1 de más». */
export function enQueFueDistinta(c: Pick<ContraLoPedido, 'de_menos' | 'de_mas'>): string {
  const n = (x: number): string => `${x} producto${x === 1 ? '' : 's'}`;
  return [c.de_menos ? `${n(c.de_menos)} de menos` : '', c.de_mas ? (c.de_menos ? `${c.de_mas} de más` : `${n(c.de_mas)} de más`) : ''].filter(Boolean).join(' y ');
}

/** Cómo se llama cada quien: «Juan Manuel E.». Quien no tiene nombre en la Suite queda con su usuario. */
export async function comoSeLlaman(trx: Knex, usuarios: ReadonlyArray<string | null | undefined>): Promise<(u: string) => string> {
  const quienes = [...new Set(usuarios.filter((u): u is string => !!u))];
  if (!quienes.length) return (u) => u;
  const { rows } = await trx.raw(`SELECT username, nombre FROM identity.users WHERE username = ANY (?::text[])`, [quienes]);
  const m = new Map((rows as Array<{ username: string; nombre: string | null }>).map((r) => [r.username, nombreCorto(r.nombre)]));
  return (u) => m.get(u) ?? u;
}
