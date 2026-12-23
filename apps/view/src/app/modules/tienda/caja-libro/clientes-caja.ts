/**
 * `[PDV.CLI]` Los clientes registrados en la caja (pedido de Edgar, 2026-12-14): la cajera busca por nombre, RFC o clave
 * y el ticket queda a nombre de ese cliente. Salen de Alta de clientes, de todas las sucursales; la cajera ve clave,
 * nombre y RFC, nada más. `[PDV.AUT]` AUT.4 (D1 y D2 de Edgar, 2026-12-16): la caja no depende de Kepler. Entran también
 * los que esperan su clave (`clave: null`), y la caja ya no frena ni avisa por el maestro de clientes de Kepler de su
 * sucursal: ese choque se revisa al copiar el ticket a Kepler, y le toca a Comercial.
 *
 * La lista se guarda en el equipo (la base offline de la app) para vender sin red, y dice de cuándo es.
 */
import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import { coincideBusqueda } from '@megadulces/ui-web';
import { environment } from '../../../../environments/environment';
import { OfflineDatabaseService } from '../../../core/services/offline-database.service';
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

const ID_RESPALDO = 'caja-clientes';
const ID_RESPALDO_CELULARES = 'caja-clientes-celulares';

@Injectable({ providedIn: 'root' })
export class ClientesCajaService {
  private readonly http = inject(HttpClient);
  private readonly offline = inject(OfflineDatabaseService);
  private readonly url = `${environment.apiUrl}/commercial/pos/customers`;

  readonly lista = signal<ClienteCaja[]>([]);
  /** F5 por celular: las huellas de los celulares de la lista (nunca el número). */
  readonly celulares = signal<CelularDeCliente[]>([]);
  /** Cuándo la generó el servidor. `null` = nunca se ha bajado en este equipo. */
  readonly generado = signal<string | null>(null);
  /** `red` = recién bajada; `equipo` = la copia guardada, porque no hubo red. */
  readonly origen = signal<'red' | 'equipo' | null>(null);
  /** `[PDV.MOS]` El servidor contestó que este usuario no tiene permiso: no es falta de red, y la pantalla lo dice. */
  readonly sinPermiso = signal(false);

  /** Baja la lista; sin red, usa la del equipo. Nunca falla: si no hay ninguna, la lista queda vacía y `generado` en null. */
  async cargar(): Promise<void> {
    try {
      const r = await firstValueFrom(this.http.get<{ clientes: ClienteCaja[]; generated_at: string }>(this.url).pipe(timeout(8000)));
      this.lista.set(r.clientes ?? []);
      this.generado.set(r.generated_at ?? null);
      this.origen.set('red');
      this.sinPermiso.set(false);
      await this.offline.catalogos.put({ id: ID_RESPALDO, tipo: 'caja-clientes', datos: r.clientes ?? [], version: r.generated_at, ultima_sincronizacion: new Date().toISOString() }).catch(() => undefined);
    } catch (e) {
      this.sinPermiso.set((e as { status?: number } | null)?.status === 403);
      const g = await this.offline.catalogos.get(ID_RESPALDO).catch(() => undefined);
      if (g && Array.isArray(g.datos)) {
        this.lista.set(g.datos as ClienteCaja[]);
        this.generado.set(g.version ?? null);
        this.origen.set('equipo');
      }
    }
    await this.cargarCelulares();
  }

  /**
   * Las huellas de los celulares, aparte de la lista: si no bajan (sin red, o un servidor que todavía no las da), la
   * lista sigue sirviendo por nombre, RFC o clave, y se usa la copia del equipo si hay.
   */
  private async cargarCelulares(): Promise<void> {
    try {
      const r = await firstValueFrom(this.http.get<{ celulares: CelularDeCliente[]; generated_at: string }>(`${this.url}/phone-prints`).pipe(timeout(8000)));
      this.celulares.set(r.celulares ?? []);
      await this.offline.catalogos.put({ id: ID_RESPALDO_CELULARES, tipo: 'caja-clientes', datos: r.celulares ?? [], version: r.generated_at, ultima_sincronizacion: new Date().toISOString() }).catch(() => undefined);
    } catch {
      const g = await this.offline.catalogos.get(ID_RESPALDO_CELULARES).catch(() => undefined);
      if (g && Array.isArray(g.datos)) this.celulares.set(g.datos as CelularDeCliente[]);
    }
  }
}
