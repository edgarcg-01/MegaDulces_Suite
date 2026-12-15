import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { ExcepcionCaja, ExcepcionesCajaRespuesta, ExcepcionesCajera } from '@megadulces/contracts/pos/protocolo-caja';
import { environment } from '../../../../environments/environment';

/**
 * `[PDV.VAL]` V1 — Las excepciones de la caja de la Suite por cajera, del libro de la caja (sin Kepler). Las ve quien
 * supervisa los arqueos.
 */
@Injectable({ providedIn: 'root' })
export class ExcepcionesCajaService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/commercial/pos/exceptions`;

  listar(desde: string, hasta: string): Observable<ExcepcionesCajaRespuesta> {
    return this.http.get<ExcepcionesCajaRespuesta>(this.url, { params: new HttpParams().set('from', desde).set('to', hasta) });
  }
}

/** La llave de un renglón: la misma cajera en dos sucursales, o en práctica y en real, son renglones distintos. */
export function claveCajera(c: Pick<ExcepcionesCajera, 'warehouse_code' | 'actor' | 'practica'>): string {
  return `${c.warehouse_code}|${c.actor}|${c.practica ? 'p' : 'r'}`;
}

/** Los actos de una cajera, en el orden en que llegan (del más nuevo al más viejo). */
export function actosDe(c: ExcepcionesCajera, todos: readonly ExcepcionCaja[]): ExcepcionCaja[] {
  const k = claveCajera(c);
  return todos.filter((x) => claveCajera(x) === k);
}

/** Cuántas excepciones tiene la cajera: lo que se quitó (con supervisor o en 15 s), lo cancelado y la gaveta abierta a mano. */
export function totalExcepciones(c: ExcepcionesCajera): number {
  return c.renglones_quitados + c.correcciones_inmediatas + c.tickets_cancelados + c.gaveta_sin_orden;
}

/** Qué pasó, en una línea, con las palabras de la encargada. El importe va aparte, con su signo. */
export function textoDelActo(x: ExcepcionCaja): string {
  const folio = x.folio ? ` · ticket ${x.folio}` : '';
  if (x.kind === 'gaveta_abierta') return 'Abrió la gaveta a mano, sin cobrar ni retirar';
  if (x.kind === 'ticket_cancelado') return `Canceló el ticket${x.motivo ? ' · ' + x.motivo : ''}${folio}`;
  const que = x.accion === 'bajar' ? 'Bajó uno de' : 'Quitó';
  const como = x.correccion_inmediata ? 'corrección en 15 s, sin supervisor' : (x.motivo ?? 'con supervisor');
  return `${que} ${x.producto ?? 'un producto'} · ${como}${folio}`;
}
