/**
 * `[PDV.CLI]` Los clientes registrados en la caja (pedido de Edgar, 2026-12-14): la cajera busca por nombre, RFC o clave
 * y el ticket queda a nombre de ese cliente. Salen de Alta de clientes, sólo los ligados a Kepler, de todas las
 * sucursales; la cajera ve clave, nombre y RFC, nada más.
 *
 * La lista se guarda en el equipo (la base offline de la app) para vender sin red, y dice de cuándo es.
 */
import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import { coincideBusqueda } from '@megadulces/ui-web';
import { environment } from '../../../../environments/environment';
import { OfflineDatabaseService } from '../../../core/services/offline-database.service';

/** Como lo contesta `GET commercial/pos/customers`. */
export interface ClienteCaja {
  clave: string;
  nombre: string;
  nombre_comercial: string | null;
  rfc: string;
  /** Bases de Kepler donde esa clave tiene el mismo RFC. */
  sucursales: string[];
  /** Bases de Kepler donde esa clave es de otra persona. */
  otra_persona: string[];
}

/** Lo que el ticket guarda del cliente. */
export interface ClienteTicket { clave: string; nombre: string; rfc: string }

export const MAX_RESULTADOS_CLIENTE = 8;

/** Los que casan con lo tecleado (cada palabra, en cualquier orden y campo), los primeros 8. Vacío = ninguno. */
export function buscarClientes(lista: readonly ClienteCaja[], q: string): { hits: ClienteCaja[]; total: number } {
  if (!q.trim()) return { hits: [], total: 0 };
  const todos = lista.filter((c) => coincideBusqueda(q, c.nombre, c.nombre_comercial, c.rfc, c.clave));
  return { hits: todos.slice(0, MAX_RESULTADOS_CLIENTE), total: todos.length };
}

/**
 * Si el cliente se puede poner en un ticket de esta sucursal. En Kepler cada sucursal tiene su propio maestro de
 * clientes: si ahí la clave es de otra persona, el ticket iría a nombre equivocado y se frena; si no está, se avisa.
 */
export function revisarClienteEnSucursal(c: ClienteCaja, suc: string): { tipo: 'frena' | 'avisa'; texto: string } | null {
  if (c.otra_persona.includes(suc)) {
    return { tipo: 'frena', texto: 'En el Kepler de esta sucursal la clave ' + c.clave + ' es de otra persona. Pide a Comercial que lo revise.' };
  }
  if (!c.sucursales.includes(suc)) {
    return { tipo: 'avisa', texto: 'Su ficha no está en el Kepler de esta sucursal: el ticket queda a su nombre, pero para facturarlo pide su alta aquí.' };
  }
  return null;
}

export const clienteDelTicket = (c: ClienteCaja): ClienteTicket => ({ clave: c.clave, nombre: c.nombre, rfc: c.rfc });

const ID_RESPALDO = 'caja-clientes';

@Injectable({ providedIn: 'root' })
export class ClientesCajaService {
  private readonly http = inject(HttpClient);
  private readonly offline = inject(OfflineDatabaseService);
  private readonly url = `${environment.apiUrl}/commercial/pos/customers`;

  readonly lista = signal<ClienteCaja[]>([]);
  /** Cuándo la generó el servidor. `null` = nunca se ha bajado en este equipo. */
  readonly generado = signal<string | null>(null);
  /** `red` = recién bajada; `equipo` = la copia guardada, porque no hubo red. */
  readonly origen = signal<'red' | 'equipo' | null>(null);

  /** Baja la lista; sin red, usa la del equipo. Nunca falla: si no hay ninguna, la lista queda vacía y `generado` en null. */
  async cargar(): Promise<void> {
    try {
      const r = await firstValueFrom(this.http.get<{ clientes: ClienteCaja[]; generated_at: string }>(this.url).pipe(timeout(8000)));
      this.lista.set(r.clientes ?? []);
      this.generado.set(r.generated_at ?? null);
      this.origen.set('red');
      await this.offline.catalogos.put({ id: ID_RESPALDO, tipo: 'caja-clientes', datos: r.clientes ?? [], version: r.generated_at, ultima_sincronizacion: new Date().toISOString() }).catch(() => undefined);
    } catch {
      const g = await this.offline.catalogos.get(ID_RESPALDO).catch(() => undefined);
      if (g && Array.isArray(g.datos)) {
        this.lista.set(g.datos as ClienteCaja[]);
        this.generado.set(g.version ?? null);
        this.origen.set('equipo');
      }
    }
  }
}
