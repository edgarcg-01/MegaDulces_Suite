/**
 * `[PDV.CLI]` Buscar al cliente en la caja y dejarlo en el ticket. La lista la baja cada app con su propio servicio
 * (`ClientesCajaService` en la caja de tienda); aquí está lo que no depende de la red ni de la pantalla.
 */
import { coincideBusqueda } from '../search/buscar-en-cliente';
import { celularDeMexico, textoHuellaCelular, type CelularDeCliente } from '@megadulces/contracts/pos/protocolo-caja';
import { sha256HexJs } from './huella';

/** Como lo contesta `GET commercial/pos/customers`. */
export interface ClienteCaja {
  /** El alta en la Suite. Puede faltar en una copia del equipo bajada antes de AUT.4. */
  id?: string | null;
  /** Clave de Kepler; `null` mientras Comercial se la da. */
  clave: string | null;
  nombre: string;
  nombre_comercial: string | null;
  rfc: string;
}

/** Lo que el ticket guarda del cliente: el alta de la Suite y, si ya la tiene, su clave de Kepler. Sin `undefined`: el libro no lo admite. */
export interface ClienteTicket { id: string | null; clave: string | null; nombre: string; rfc: string }

export const MAX_RESULTADOS_CLIENTE = 8;

/** Los que casan con lo tecleado (cada palabra, en cualquier orden y campo), los primeros 8. Vacío = ninguno. */
export function buscarClientes(lista: readonly ClienteCaja[], q: string): { hits: ClienteCaja[]; total: number } {
  if (!q.trim()) return { hits: [], total: 0 };
  const todos = lista.filter((c) => coincideBusqueda(q, c.nombre, c.nombre_comercial, c.rfc, c.clave));
  return { hits: todos.slice(0, MAX_RESULTADOS_CLIENTE), total: todos.length };
}

/**
 * F5 por celular: si lo tecleado es un celular de México (10 dígitos, con espacios, guiones o +52 si quiere), se busca por
 * su huella entre los celulares de los clientes; si no, como siempre (nombre, RFC o clave). El número no está en el equipo:
 * sólo su huella. `porCelular` = se buscó por celular (para decir «ningún cliente con ese celular»).
 */
export function buscarClientesCaja(
  lista: readonly ClienteCaja[], celulares: readonly CelularDeCliente[], q: string,
): { hits: ClienteCaja[]; total: number; porCelular: boolean } {
  const cel = /^[\d\s()+-]+$/.test(q.trim()) ? celularDeMexico(q) : null;
  if (!cel) return { ...buscarClientes(lista, q), porCelular: false };
  const huella = sha256HexJs(textoHuellaCelular(cel));
  const ids = new Set(celulares.filter((c) => c.huella === huella).map((c) => c.id));
  const todos = lista.filter((c) => !!c.id && ids.has(c.id));
  return { hits: todos.slice(0, MAX_RESULTADOS_CLIENTE), total: todos.length, porCelular: true };
}

export const clienteDelTicket = (c: ClienteCaja): ClienteTicket => ({ id: c.id ?? null, clave: c.clave ?? null, nombre: c.nombre, rfc: c.rfc });

/** Cómo se identifica al cliente en una fila: el RFC y la clave, o «clave pendiente» si aún no la tiene. */
export const identidadDeCliente = (c: { rfc: string; clave: string | null }): string => c.rfc + ' · ' + (c.clave ? 'clave ' + c.clave : 'clave pendiente');
